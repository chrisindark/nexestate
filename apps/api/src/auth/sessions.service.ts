import { createHash, randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { getRequestContext } from '../common/request-context.js';
import { buildSupabaseAdminHeaders } from '../common/supabase-admin.util.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';

export interface ActiveSessionInfo {
  id?: string;
  sessionId: string | null;
  sessionLabel?: string | null;
  userId: string;
  email: string | null;
  userAgent: string | null;
  ip: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  lastSeenAt?: string | null;
  current: boolean;
}

export interface ActiveSessionsResponse {
  currentSession: ActiveSessionInfo;
  sessions: ActiveSessionInfo[];
  otherSessionsListable: boolean;
  limitation: string;
}

export interface RevokeOtherSessionsResponse {
  revoked: boolean;
  scope: 'others';
  revokedCount?: number;
}

export interface RevokeSessionResponse {
  revoked: boolean;
  sessionId: string;
}

interface UserSessionRow {
  id: string;
  userId: string;
  sessionIdHash: string;
  sessionIdPrefix: string;
  sessionLabel: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  issuedAt: Date | string | null;
  expiresAt: Date | string | null;
  lastSeenAt: Date | string;
  revokedAt: Date | string | null;
}

const REQUEST_TIMEOUT_MS = 8000;
const LIMITATION_NOTE =
  'Lists every device session that has accessed the Nexestate API. Signing out a single device immediately blocks its API access here; "Sign out all other devices" also revokes refresh tokens in Supabase Auth.';

export function hashSessionId(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex');
}

export function parseDeviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Browser / API client';
  const ua = userAgent;
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl\//i.test(ua)) return 'cURL CLI';

  let os = '';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} on ${os}` : browser;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function isUndefinedTableError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === '42P01'
  );
}

/**
 * Active session inspection & per-device revocation (P1.7).
 *
 * Supabase GoTrue Admin API (@supabase/auth-js@2.119.2) does not expose a
 * per-user session list endpoint (`GET /admin/users/:id/sessions`), so
 * Nexestate tracks SHA-256 hashes of verified JWT `session_id` claims in
 * `public.user_sessions` (RLS-scoped by `current_user_id()`).
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);
  private warnedMissingTable = false;

  constructor(
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    @Optional() private readonly db?: DatabaseService,
  ) {}

  private logMissingTableOnce(): void {
    if (this.warnedMissingTable) return;
    this.warnedMissingTable = true;
    this.logger.warn(
      'public.user_sessions table not found; apply migration 047_user_sessions.sql to enable per-device session tracking.',
    );
  }

  /**
   * Upserts the caller's current verified session metadata (throttling
   * `last_seen_at` writes to once per 60s) and rejects immediately if the
   * session was revoked server-side.
   */
  async trackAndAssertActive(user: AuthenticatedUser): Promise<void> {
    if (!this.db || user.impersonation || !user.sessionId) {
      return;
    }

    const ctx = getRequestContext();
    const hash = hashSessionId(user.sessionId);
    const prefix = user.sessionId.slice(0, 8);
    const ua = ctx?.userAgent ? ctx.userAgent.slice(0, 512) : null;
    const ip = ctx?.ip ? ctx.ip.slice(0, 64) : null;
    const label = parseDeviceLabel(ua);

    try {
      const res = await this.db.userContextQuery<{ isRevoked: boolean }>(
        { userId: user.userId },
        `INSERT INTO public.user_sessions (
           id, user_id, session_id_hash, session_id_prefix, session_label,
           user_agent, ip_address, issued_at, expires_at, last_seen_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id, session_id_hash) DO UPDATE SET
           session_label = COALESCE(EXCLUDED.session_label, public.user_sessions.session_label),
           user_agent = COALESCE(EXCLUDED.user_agent, public.user_sessions.user_agent),
           ip_address = COALESCE(EXCLUDED.ip_address, public.user_sessions.ip_address),
           expires_at = COALESCE(EXCLUDED.expires_at, public.user_sessions.expires_at),
           last_seen_at = CASE
             WHEN public.user_sessions.revoked_at IS NULL
                  AND public.user_sessions.last_seen_at < CURRENT_TIMESTAMP - interval '60 seconds'
               THEN CURRENT_TIMESTAMP
             ELSE public.user_sessions.last_seen_at
           END
         RETURNING (revoked_at IS NOT NULL) AS "isRevoked";`,
        [
          randomUUID(),
          user.userId,
          hash,
          prefix,
          label,
          ua,
          ip,
          user.issuedAt ?? null,
          user.expiresAt ?? null,
        ],
      );
      if (res.rows[0]?.isRevoked === true) {
        throw new UnauthorizedException(
          'This session has been signed out. Please sign in again.',
        );
      }
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      if (isUndefinedTableError(error)) {
        this.logMissingTableOnce();
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Could not track session for user ${user.userId}: ${message}`,
      );
    }
  }

  async getSessions(user: AuthenticatedUser): Promise<ActiveSessionsResponse> {
    const ctx = getRequestContext();
    const fallbackCurrent: ActiveSessionInfo = {
      sessionId: user.sessionId ?? null,
      sessionLabel: parseDeviceLabel(ctx?.userAgent ?? null),
      userId: user.userId,
      email: user.email,
      userAgent: ctx?.userAgent ?? null,
      ip: ctx?.ip ?? null,
      issuedAt: user.issuedAt ?? null,
      expiresAt: user.expiresAt ?? null,
      lastSeenAt: new Date().toISOString(),
      current: true,
    };

    if (!this.db) {
      return {
        currentSession: fallbackCurrent,
        sessions: [fallbackCurrent],
        otherSessionsListable: false,
        limitation:
          'Session registry database is not attached in this runtime. You can view your current session details and sign out all other devices at once.',
      };
    }

    await this.trackAndAssertActive(user);
    const currentHash = user.sessionId ? hashSessionId(user.sessionId) : null;

    try {
      const res = await this.db.userContextQuery<UserSessionRow>(
        { userId: user.userId },
        `SELECT
           id,
           user_id AS "userId",
           session_id_hash AS "sessionIdHash",
           session_id_prefix AS "sessionIdPrefix",
           session_label AS "sessionLabel",
           user_agent AS "userAgent",
           ip_address AS "ipAddress",
           issued_at AS "issuedAt",
           expires_at AS "expiresAt",
           last_seen_at AS "lastSeenAt",
           revoked_at AS "revokedAt"
         FROM public.user_sessions
         WHERE user_id = $1
           AND revoked_at IS NULL
           AND last_seen_at > CURRENT_TIMESTAMP - interval '90 days'
         ORDER BY last_seen_at DESC
         LIMIT 50;`,
        [user.userId],
      );

      const sessions: ActiveSessionInfo[] = res.rows.map((row) => ({
        id: row.id,
        sessionId: row.sessionIdPrefix,
        sessionLabel: row.sessionLabel ?? parseDeviceLabel(row.userAgent),
        userId: row.userId,
        email: user.email,
        userAgent: row.userAgent,
        ip: row.ipAddress,
        issuedAt: toIso(row.issuedAt),
        expiresAt: toIso(row.expiresAt),
        lastSeenAt: toIso(row.lastSeenAt),
        current: Boolean(currentHash && row.sessionIdHash === currentHash),
      }));

      const currentSession = sessions.find((s) => s.current) ?? fallbackCurrent;
      if (!sessions.some((s) => s.current)) {
        sessions.unshift(currentSession);
      }

      return {
        currentSession,
        sessions,
        otherSessionsListable: true,
        limitation: LIMITATION_NOTE,
      };
    } catch (error) {
      if (isUndefinedTableError(error)) {
        this.logMissingTableOnce();
        return {
          currentSession: fallbackCurrent,
          sessions: [fallbackCurrent],
          otherSessionsListable: false,
          limitation:
            'Apply migration 047_user_sessions.sql to list individual device sessions.',
        };
      }
      throw error;
    }
  }

  async revokeSession(
    user: AuthenticatedUser,
    sessionRecordId: string,
  ): Promise<RevokeSessionResponse> {
    if (user.impersonation) {
      throw new ForbiddenException(
        'Cannot revoke sessions while impersonating another user.',
      );
    }
    if (!this.db) {
      throw new ServiceUnavailableException(
        'Session registry is unavailable on this server.',
      );
    }

    const res = await this.db.userContextQuery<{
      id: string;
      sessionIdHash: string;
      sessionIdPrefix: string;
    }>(
      { userId: user.userId },
      `SELECT id, session_id_hash AS "sessionIdHash", session_id_prefix AS "sessionIdPrefix"
       FROM public.user_sessions
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       LIMIT 1;`,
      [sessionRecordId, user.userId],
    );
    const target = res.rows[0];
    if (!target) {
      throw new NotFoundException('Active session not found.');
    }

    const currentHash = user.sessionId ? hashSessionId(user.sessionId) : null;
    if (currentHash && target.sessionIdHash === currentHash) {
      throw new BadRequestException(
        'Use "Sign out of this device" to end your current session.',
      );
    }

    await this.db.userContextQuery(
      { userId: user.userId },
      `UPDATE public.user_sessions
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND user_id = $2;`,
      [sessionRecordId, user.userId],
    );

    await this.audit.record({
      category: 'auth',
      action: 'auth.session.revoked',
      organizationId: user.organizationId,
      user,
      resourceType: 'user_session',
      resourceId: sessionRecordId,
      metadata: { sessionPrefix: target.sessionIdPrefix },
    });

    return { revoked: true, sessionId: sessionRecordId };
  }

  async revokeOtherSessions(
    user: AuthenticatedUser,
    accessToken: string | undefined,
  ): Promise<RevokeOtherSessionsResponse> {
    if (user.impersonation) {
      throw new ForbiddenException(
        'Cannot revoke sessions while impersonating another user.',
      );
    }

    if (!accessToken) {
      throw new UnauthorizedException(
        'Authorization Bearer token is required.',
      );
    }

    const auth = this.config.get('auth', { infer: true });
    if (!auth.supabaseUrl || !auth.secretKey) {
      throw new ServiceUnavailableException(
        'Supabase session revocation is not configured (SUPABASE_URL and SUPABASE_SECRET_KEY required).',
      );
    }

    const headers = {
      ...buildSupabaseAdminHeaders(auth.secretKey),
      Authorization: `Bearer ${accessToken}`,
    };

    try {
      const response = await fetch(
        `${auth.supabaseUrl}/auth/v1/logout?scope=others`,
        {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        this.logger.warn(
          `Supabase logout?scope=others failed for user ${user.userId}: HTTP ${response.status} ${detail.slice(0, 200)}`,
        );
        throw new BadGatewayException(
          'Could not revoke other sessions with authentication provider.',
        );
      }

      let revokedCount = 0;
      const currentHash = user.sessionId ? hashSessionId(user.sessionId) : '';
      // Without a current session hash we cannot spare the caller's own
      // row; Supabase scope=others already revoked other refresh tokens,
      // so skip DB marking rather than revoking the current session too.
      if (this.db && currentHash) {
        try {
          const dbRes = await this.db.userContextQuery<{ id: string }>(
            { userId: user.userId },
            `UPDATE public.user_sessions
             SET revoked_at = CURRENT_TIMESTAMP
             WHERE user_id = $1
               AND revoked_at IS NULL
               AND session_id_hash != $2
             RETURNING id;`,
            [user.userId, currentHash],
          );
          revokedCount = dbRes.rowCount ?? 0;
        } catch (err) {
          if (isUndefinedTableError(err)) {
            this.logMissingTableOnce();
          } else {
            this.logger.warn(
              `Could not mark revoked sessions in DB for user ${user.userId}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      }

      this.logger.log(`Revoked other sessions for user ${user.userId}`);
      await this.audit.record({
        category: 'auth',
        action: 'auth.sessions.revoked_others',
        organizationId: user.organizationId,
        user,
        resourceType: 'user_session',
        resourceId: user.sessionId ?? user.userId,
        metadata: { scope: 'others', trackedRevokedCount: revokedCount },
      });
      return { revoked: true, scope: 'others', revokedCount };
    } catch (error) {
      if (
        error instanceof BadGatewayException ||
        error instanceof ServiceUnavailableException ||
        error instanceof ForbiddenException ||
        error instanceof UnauthorizedException
      ) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Supabase logout?scope=others threw for user ${user.userId}: ${message}`,
      );
      throw new BadGatewayException(
        'Could not reach authentication provider to revoke other sessions.',
      );
    }
  }
}
