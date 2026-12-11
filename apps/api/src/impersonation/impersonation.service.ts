import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.service.js';
import { PlatformAccessService } from '../platform-access/platform-access.service.js';
import { IMPERSONATION_TTL_SECONDS } from './impersonation.constants.js';

export interface ImpersonationRow {
  id: string;
  actor_user_id: string;
  subject_user_id: string;
  subject_email: string | null;
  subject_full_name: string | null;
  subject_organization_id: string | null;
  reason: string;
  expires_at: Date;
  revoked_at: Date | null;
  created_at: Date;
  approval_status?: string | null;
}

export interface ImpersonationResult {
  id: string;
  subjectUserId: string;
  subjectEmail: string | null;
  expiresAt: string;
  reason: string;
}

@Injectable()
export class ImpersonationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly platformAccess: PlatformAccessService,
  ) {}

  async create(
    admin: AuthenticatedUser,
    dto: { subjectUserId: string; reason: string },
  ): Promise<ImpersonationResult> {
    if (dto.subjectUserId === admin.userId) {
      throw new BadRequestException('You cannot impersonate yourself.');
    }

    const approvalRes = await this.db.userContextQuery<{
      user_id: string;
      preferred_organization_id: string | null;
      email: string | null;
      full_name: string | null;
      status: string;
    }>(
      { platformAdmin: true },
      `SELECT user_id, preferred_organization_id, email, full_name, status
       FROM public.account_approvals WHERE user_id = $1 LIMIT 1;`,
      [dto.subjectUserId],
    );
    const approval = approvalRes.rows[0];
    if (!approval || approval.status !== 'approved') {
      throw new BadRequestException(
        'Only an approved customer account can be impersonated.',
      );
    }

    if (
      await this.platformAccess.isPlatformAdmin({
        userId: approval.user_id,
        organizationId: approval.preferred_organization_id ?? approval.user_id,
        email: approval.email,
        fullName: approval.full_name,
        role: null,
      })
    ) {
      throw new ForbiddenException(
        'Platform administrators cannot be impersonated.',
      );
    }

    await this.db.userContextQuery(
      { platformAdmin: true },
      `UPDATE public.impersonation_sessions
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE actor_user_id = $1 AND revoked_at IS NULL AND expires_at <= CURRENT_TIMESTAMP;`,
      [admin.userId],
    );

    const activeRes = await this.db.userContextQuery<{ id: string }>(
      { platformAdmin: true },
      `SELECT id FROM public.impersonation_sessions
       WHERE actor_user_id = $1 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
       LIMIT 1;`,
      [admin.userId],
    );
    if (activeRes.rows.length > 0) {
      throw new ConflictException(
        'End the current impersonation session before starting another.',
      );
    }

    const id = `imp-${randomUUID()}`;
    const res = await this.db.userContextQuery<ImpersonationRow>(
      { platformAdmin: true },
      `INSERT INTO public.impersonation_sessions (
         id, actor_user_id, subject_user_id, subject_email, subject_full_name,
         subject_organization_id, reason, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7,
         CURRENT_TIMESTAMP + ($8::int * INTERVAL '1 second'))
       RETURNING id, subject_user_id, subject_email, reason, expires_at;`,
      [
        id,
        admin.userId,
        approval.user_id,
        approval.email,
        approval.full_name,
        approval.preferred_organization_id,
        dto.reason.trim(),
        IMPERSONATION_TTL_SECONDS,
      ],
    );

    const row = res.rows[0];
    return {
      id: row.id,
      subjectUserId: row.subject_user_id,
      subjectEmail: row.subject_email,
      expiresAt: new Date(row.expires_at).toISOString(),
      reason: row.reason,
    };
  }

  /** Resolve a header token only when it belongs to the verified admin and is still active. */
  async resolveActive(
    id: string,
    actorUserId: string,
  ): Promise<ImpersonationRow | null> {
    const res = await this.db.userContextQuery<ImpersonationRow>(
      { platformAdmin: true },
      `SELECT i.id, i.actor_user_id, i.subject_user_id, i.subject_email,
              i.subject_full_name, i.subject_organization_id, i.reason,
              i.expires_at, i.revoked_at, i.created_at,
              a.status AS approval_status
       FROM public.impersonation_sessions i
       LEFT JOIN public.account_approvals a ON a.user_id = i.subject_user_id
       WHERE i.id = $1 AND i.actor_user_id = $2
         AND i.revoked_at IS NULL AND i.expires_at > CURRENT_TIMESTAMP
       LIMIT 1;`,
      [id, actorUserId],
    );
    const row = res.rows[0];
    if (!row || row.approval_status !== 'approved') return null;
    return row;
  }

  async activeForActor(
    actorUserId: string,
  ): Promise<ImpersonationResult | null> {
    const res = await this.db.userContextQuery<ImpersonationRow>(
      { platformAdmin: true },
      `SELECT id, subject_user_id, subject_email, reason, expires_at
       FROM public.impersonation_sessions
       WHERE actor_user_id = $1 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
       ORDER BY created_at DESC LIMIT 1;`,
      [actorUserId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      subjectUserId: row.subject_user_id,
      subjectEmail: row.subject_email,
      expiresAt: new Date(row.expires_at).toISOString(),
      reason: row.reason,
    };
  }

  async revoke(id: string, actorUserId: string): Promise<boolean> {
    const res = await this.db.userContextQuery<{ id: string }>(
      { platformAdmin: true },
      `UPDATE public.impersonation_sessions
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND actor_user_id = $2 AND revoked_at IS NULL
       RETURNING id;`,
      [id, actorUserId],
    );
    return res.rows.length > 0;
  }
}
