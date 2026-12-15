import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { getRequestContext } from '../common/request-context.js';
import { buildSupabaseAdminHeaders } from '../common/supabase-admin.util.js';
import { AppConfigService } from '../config/configuration.js';

export interface ActiveSessionInfo {
  sessionId: string | null;
  userId: string;
  email: string | null;
  userAgent: string | null;
  ip: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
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
}

const REQUEST_TIMEOUT_MS = 8000;

/**
 * Active session inspection & revocation (P1.7).
 *
 * Limitation verified against @supabase/auth-js@2.119.2: GoTrue Admin API
 * does not expose a per-user session list endpoint (`GET /admin/users/:id/sessions`).
 * Therefore `getSessions` returns the verified current session context
 * (`session_id`, `iat`, `exp`, `userAgent`, `ip`) while `revokeOtherSessions`
 * calls Supabase Auth `POST /auth/v1/logout?scope=others` using
 * `buildSupabaseAdminHeaders` + the caller's verified Bearer JWT.
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  getSessions(user: AuthenticatedUser): ActiveSessionsResponse {
    const ctx = getRequestContext();
    const currentSession: ActiveSessionInfo = {
      sessionId: user.sessionId ?? null,
      userId: user.userId,
      email: user.email,
      userAgent: ctx?.userAgent ?? null,
      ip: ctx?.ip ?? null,
      issuedAt: user.issuedAt ?? null,
      expiresAt: user.expiresAt ?? null,
      current: true,
    };

    return {
      currentSession,
      sessions: [currentSession],
      otherSessionsListable: false,
      limitation:
        'Supabase Auth does not list sessions from other devices via the Admin API. You can view your current session details and sign out all other devices at once.',
    };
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

      this.logger.log(`Revoked other sessions for user ${user.userId}`);
      await this.audit.record({
        category: 'auth',
        action: 'auth.sessions.revoked_others',
        organizationId: user.organizationId,
        user,
        resourceType: 'user_session',
        resourceId: user.sessionId ?? user.userId,
        metadata: { scope: 'others' },
      });
      return { revoked: true, scope: 'others' };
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
