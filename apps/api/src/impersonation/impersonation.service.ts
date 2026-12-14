import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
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
  support_ticket_id?: string | null;
  reason: string;
  expires_at: Date;
  revoked_at: Date | null;
  created_at: Date;
  approval_status?: string | null;
  ticket_exists?: string | null;
  ticket_consent?: boolean | null;
  ticket_status?: string | null;
}

export interface ImpersonationResult {
  id: string;
  subjectUserId: string;
  subjectEmail: string | null;
  supportTicketId: string | null;
  expiresAt: string;
  reason: string;
}

@Injectable()
export class ImpersonationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly platformAccess: PlatformAccessService,
    private readonly audit: AuditService,
  ) {}

  async create(
    admin: AuthenticatedUser,
    dto: { subjectUserId?: string; supportTicketId?: string; reason: string },
  ): Promise<ImpersonationResult> {
    const requestedTicketId = dto.supportTicketId?.trim() || undefined;
    const requestedSubjectUserId = dto.subjectUserId?.trim() || undefined;

    let linkedTicket:
      | {
          id: string;
          organization_id: string;
          user_id: string;
          status: string;
          consent_support_access: boolean;
        }
      | undefined;

    if (requestedTicketId) {
      const ticketRes = await this.db.userContextQuery<{
        id: string;
        organization_id: string;
        user_id: string;
        status: string;
        consent_support_access: boolean;
      }>(
        { platformAdmin: true },
        `SELECT id, organization_id, user_id, status, consent_support_access
         FROM public.support_tickets
         WHERE id = $1
         LIMIT 1;`,
        [requestedTicketId],
      );
      linkedTicket = ticketRes.rows[0];
      if (!linkedTicket) {
        throw new NotFoundException('Support ticket not found.');
      }
      if (!linkedTicket.consent_support_access) {
        throw new ForbiddenException(
          'Customer has not granted temporary support access consent for this ticket.',
        );
      }
      if (
        linkedTicket.status !== 'open' &&
        linkedTicket.status !== 'in_progress'
      ) {
        throw new BadRequestException(
          'Support access is only available while the ticket is open or in progress.',
        );
      }
    }

    const targetUserId = requestedSubjectUserId ?? linkedTicket?.user_id;
    if (!targetUserId) {
      throw new BadRequestException(
        'Provide either subjectUserId or supportTicketId.',
      );
    }

    if (linkedTicket) {
      // The impersonated user must currently belong to the ticket workspace
      // — including when they authored the ticket (membership can be
      // removed after the ticket was created).
      const membershipRes = await this.db.userContextQuery<{ id: string }>(
        { platformAdmin: true },
        `SELECT id
         FROM public.organization_members
         WHERE organization_id = $1 AND user_id = $2 AND status = 'active'
         LIMIT 1;`,
        [linkedTicket.organization_id, targetUserId],
      );
      if (membershipRes.rows.length === 0) {
        throw new BadRequestException(
          'Subject user does not belong to the support ticket workspace.',
        );
      }
    }

    if (targetUserId === admin.userId) {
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
      [targetUserId],
    );
    const approval = approvalRes.rows[0];
    if (!approval || approval.status !== 'approved') {
      throw new BadRequestException(
        'Only an approved customer account can be impersonated.',
      );
    }

    const subjectOrganizationId =
      linkedTicket?.organization_id ?? approval.preferred_organization_id;

    if (
      await this.platformAccess.isPlatformAdmin({
        userId: approval.user_id,
        organizationId: subjectOrganizationId ?? approval.user_id,
        email: approval.email,
        fullName: approval.full_name,
        role: null,
      })
    ) {
      throw new ForbiddenException(
        'Platform administrators cannot be impersonated.',
      );
    }

    // Session insert and its audit row commit atomically, serialized per
    // actor so concurrent creates cannot both pass the active-session
    // check. An audit failure rolls the session back (fail closed).
    const row = await this.db.userContextTransaction<ImpersonationRow>(
      { platformAdmin: true },
      async (client) => {
        await client.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [`impersonation:${admin.userId}`],
        );
        await client.query(
          `UPDATE public.impersonation_sessions
           SET revoked_at = CURRENT_TIMESTAMP
           WHERE actor_user_id = $1 AND revoked_at IS NULL AND expires_at <= CURRENT_TIMESTAMP;`,
          [admin.userId],
        );

        const activeRes = await client.query<{ id: string }>(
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
        const res = await client.query<ImpersonationRow>(
          `INSERT INTO public.impersonation_sessions (
             id, actor_user_id, subject_user_id, subject_email, subject_full_name,
             subject_organization_id, support_ticket_id, reason, expires_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             CURRENT_TIMESTAMP + ($9::int * INTERVAL '1 second'))
           RETURNING id, subject_user_id, subject_email, support_ticket_id, reason, expires_at;`,
          [
            id,
            admin.userId,
            approval.user_id,
            approval.email,
            approval.full_name,
            subjectOrganizationId,
            linkedTicket?.id ?? null,
            dto.reason.trim(),
            IMPERSONATION_TTL_SECONDS,
          ],
        );

        const inserted = res.rows[0];
        await this.audit.record({
          category: 'impersonation',
          action: 'impersonation.started',
          organizationId: subjectOrganizationId,
          user: admin,
          platformAdmin: true,
          client,
          resourceType: 'impersonation_session',
          resourceId: inserted.id,
          metadata: {
            subjectUserId: inserted.subject_user_id,
            subjectEmail: inserted.subject_email,
            supportTicketId: inserted.support_ticket_id ?? null,
            reason: inserted.reason,
          },
        });
        return inserted;
      },
    );

    return {
      id: row.id,
      subjectUserId: row.subject_user_id,
      subjectEmail: row.subject_email,
      supportTicketId: row.support_ticket_id ?? null,
      expiresAt: new Date(row.expires_at).toISOString(),
      reason: row.reason,
    };
  }

  /**
   * Resolve a header token only when it belongs to the verified admin, is still
   * active, and (when ticket-linked) the ticket still holds active consent.
   */
  async resolveActive(
    id: string,
    actorUserId: string,
  ): Promise<ImpersonationRow | null> {
    const res = await this.db.userContextQuery<ImpersonationRow>(
      { platformAdmin: true },
      `SELECT i.id, i.actor_user_id, i.subject_user_id, i.subject_email,
              i.subject_full_name, i.subject_organization_id, i.support_ticket_id,
              i.reason, i.expires_at, i.revoked_at, i.created_at,
              a.status AS approval_status,
              t.id AS ticket_exists,
              t.consent_support_access AS ticket_consent,
              t.status AS ticket_status
       FROM public.impersonation_sessions i
       LEFT JOIN public.account_approvals a ON a.user_id = i.subject_user_id
       LEFT JOIN public.support_tickets t ON t.id = i.support_ticket_id
       WHERE i.id = $1 AND i.actor_user_id = $2
         AND i.revoked_at IS NULL AND i.expires_at > CURRENT_TIMESTAMP
       LIMIT 1;`,
      [id, actorUserId],
    );
    const row = res.rows[0];
    if (!row || row.approval_status !== 'approved') return null;
    if (row.support_ticket_id) {
      if (
        !row.ticket_exists ||
        row.ticket_consent !== true ||
        (row.ticket_status !== 'open' && row.ticket_status !== 'in_progress')
      ) {
        return null;
      }
    }
    return row;
  }

  async activeForActor(
    actorUserId: string,
  ): Promise<ImpersonationResult | null> {
    const res = await this.db.userContextQuery<ImpersonationRow>(
      { platformAdmin: true },
      `SELECT i.id, i.subject_user_id, i.subject_email, i.support_ticket_id,
              i.reason, i.expires_at
       FROM public.impersonation_sessions i
       LEFT JOIN public.support_tickets t ON t.id = i.support_ticket_id
       WHERE i.actor_user_id = $1
         AND i.revoked_at IS NULL
         AND i.expires_at > CURRENT_TIMESTAMP
         AND (
           i.support_ticket_id IS NULL
           OR (
             t.id IS NOT NULL
             AND t.consent_support_access = TRUE
             AND t.status IN ('open', 'in_progress')
           )
         )
       ORDER BY i.created_at DESC LIMIT 1;`,
      [actorUserId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      subjectUserId: row.subject_user_id,
      subjectEmail: row.subject_email,
      supportTicketId: row.support_ticket_id ?? null,
      expiresAt: new Date(row.expires_at).toISOString(),
      reason: row.reason,
    };
  }

  async revoke(
    id: string,
    actor: string | AuthenticatedUser,
  ): Promise<boolean> {
    const actorUserId = typeof actor === 'string' ? actor : actor.userId;
    return this.db.userContextTransaction<boolean>(
      { platformAdmin: true },
      async (client) => {
        const res = await client.query<{
          id: string;
          subject_user_id: string;
          subject_organization_id: string | null;
          support_ticket_id: string | null;
        }>(
          `UPDATE public.impersonation_sessions
           SET revoked_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND actor_user_id = $2 AND revoked_at IS NULL
           RETURNING id, subject_user_id, subject_organization_id, support_ticket_id;`,
          [id, actorUserId],
        );
        const revoked = res.rows[0];
        if (!revoked) return false;

        await this.audit.record({
          category: 'impersonation',
          action: 'impersonation.revoked',
          organizationId: revoked.subject_organization_id,
          user: typeof actor === 'string' ? null : actor,
          actorUserId,
          platformAdmin: true,
          client,
          resourceType: 'impersonation_session',
          resourceId: revoked.id,
          metadata: {
            subjectUserId: revoked.subject_user_id,
            supportTicketId: revoked.support_ticket_id ?? null,
          },
        });
        return true;
      },
    );
  }
}
