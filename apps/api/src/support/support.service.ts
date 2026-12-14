import { randomUUID } from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getCorrelationId } from '../common/request-context.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { MailService } from '../mail/mail.service.js';
import type { CreateSupportTicketDto } from './dto/support.dto.js';
import type { SupportTicketStatus } from './support.constants.js';

export interface SupportTicketRecord {
  id: string;
  organizationId: string;
  userId: string;
  email: string | null;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  route: string | null;
  appVersion: string | null;
  correlationId: string | null;
  consentSupportAccess: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SupportTicketRow {
  id: string;
  organizationId: string;
  userId: string;
  email: string | null;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  route: string | null;
  appVersion: string | null;
  correlationId: string | null;
  consentSupportAccess: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

const SUPPORT_TICKET_COLUMNS = `
  id,
  organization_id AS "organizationId",
  user_id AS "userId",
  email,
  subject,
  message,
  status,
  route,
  app_version AS "appVersion",
  correlation_id AS "correlationId",
  consent_support_access AS "consentSupportAccess",
  created_at AS "createdAt",
  updated_at AS "updatedAt"`;

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * Normalizes an optional client route diagnostic into a short pathname without
 * query parameters or protocol/origin details.
 */
function sanitizeRoute(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const noQuery = trimmed.split('?')[0]?.split('#')[0] ?? '';
  if (!noQuery) return null;
  if (noQuery.startsWith('http://') || noQuery.startsWith('https://')) {
    try {
      return new URL(noQuery).pathname.slice(0, 255) || '/';
    } catch {
      return null;
    }
  }
  return noQuery.slice(0, 255);
}

function resolveAppVersion(): string {
  const release = process.env.SENTRY_RELEASE?.trim();
  if (release) return release.slice(0, 64);
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (sha) return sha.slice(0, 12);
  const pkg = process.env.npm_package_version?.trim();
  if (pkg) return pkg.slice(0, 64);
  return '0.1.0';
}

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly mail: MailService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  private mapRow(row: SupportTicketRow): SupportTicketRecord {
    return {
      ...row,
      createdAt: toIsoString(row.createdAt),
      updatedAt: toIsoString(row.updatedAt),
    };
  }

  async create(
    user: AuthenticatedUser,
    dto: CreateSupportTicketDto,
  ): Promise<SupportTicketRecord> {
    const id = randomUUID();
    const correlationId = getCorrelationId() ?? null;
    const appVersion = resolveAppVersion();
    const route = sanitizeRoute(dto.route);
    const consentSupportAccess = Boolean(dto.consentSupportAccess);

    // Organization and user identity come strictly from the verified auth
    // context, never from client-supplied request fields.
    const res = await this.db.tenantQuery<SupportTicketRow>(
      user.organizationId,
      `INSERT INTO public.support_tickets (
         id, organization_id, user_id, email, subject, message, status,
         route, app_version, correlation_id, consent_support_access
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8, $9, $10)
       RETURNING ${SUPPORT_TICKET_COLUMNS};`,
      [
        id,
        user.organizationId,
        user.userId,
        user.email ?? null,
        dto.subject,
        dto.message,
        route,
        appVersion,
        correlationId,
        consentSupportAccess,
      ],
    );

    const ticket = this.mapRow(res.rows[0]!);

    await this.audit.record({
      category: 'support',
      action: 'support.ticket.created',
      organizationId: ticket.organizationId,
      user,
      resourceType: 'support_ticket',
      resourceId: ticket.id,
      metadata: {
        subject: ticket.subject,
        consentSupportAccess: ticket.consentSupportAccess,
        route: ticket.route,
      },
    });

    const mailCfg = this.config.get('mail', { infer: true });
    const supportInbox = mailCfg?.replyToEmail ?? mailCfg?.fromEmail;
    if (supportInbox) {
      try {
        await this.mail.sendTransactional({
          to: supportInbox,
          replyTo: user.email ?? undefined,
          subject: `[Support] ${ticket.subject} (${ticket.id.slice(0, 8)})`,
          text: [
            `Ticket ID: ${ticket.id}`,
            `Organization ID: ${ticket.organizationId}`,
            `User ID: ${ticket.userId}`,
            `Customer Email: ${ticket.email ?? 'unavailable'}`,
            `Temporary Support Access Consent: ${ticket.consentSupportAccess ? 'Granted' : 'Not granted'}`,
            `Route: ${ticket.route ?? 'unknown'}`,
            `App Version: ${ticket.appVersion ?? 'unknown'}`,
            `Correlation ID: ${ticket.correlationId ?? 'none'}`,
            '',
            'Message:',
            ticket.message,
          ].join('\n'),
          tags: ['support-ticket'],
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Support ticket notification failed for ${ticket.id}: ${message}`,
        );
      }
    } else {
      this.logger.warn(
        `Support inbox email not configured (MAIL_REPLY_TO_EMAIL / MAIL_FROM_EMAIL); ticket ${ticket.id} saved without email notification.`,
      );
    }

    return ticket;
  }

  async listForOrganization(
    organizationId: string,
  ): Promise<SupportTicketRecord[]> {
    const res = await this.db.tenantQuery<SupportTicketRow>(
      organizationId,
      `SELECT ${SUPPORT_TICKET_COLUMNS}
       FROM public.support_tickets
       WHERE organization_id = $1
       ORDER BY created_at DESC
       LIMIT 100;`,
      [organizationId],
    );
    return res.rows.map((row) => this.mapRow(row));
  }

  async listAllForAdmin(
    status?: SupportTicketStatus,
  ): Promise<SupportTicketRecord[]> {
    const res = await this.db.userContextQuery<SupportTicketRow>(
      { platformAdmin: true },
      `SELECT ${SUPPORT_TICKET_COLUMNS}
       FROM public.support_tickets
       ${status ? 'WHERE status = $1' : ''}
       ORDER BY created_at DESC
       LIMIT 200;`,
      status ? [status] : [],
    );
    return res.rows.map((row) => this.mapRow(row));
  }

  async updateStatus(
    id: string,
    status: SupportTicketStatus,
    admin?: AuthenticatedUser,
  ): Promise<SupportTicketRecord> {
    const updated = await this.db.userContextTransaction<SupportTicketRow>(
      { platformAdmin: true },
      async (client) => {
        const res = await client.query<SupportTicketRow>(
          `UPDATE public.support_tickets
           SET status = $2, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING ${SUPPORT_TICKET_COLUMNS};`,
          [id, status],
        );
        const row = res.rows[0];
        if (!row) {
          throw new NotFoundException('Support ticket not found.');
        }

        if (status === 'resolved' || status === 'closed') {
          await client.query(
            `UPDATE public.impersonation_sessions
             SET revoked_at = CURRENT_TIMESTAMP
             WHERE support_ticket_id = $1 AND revoked_at IS NULL;`,
            [id],
          );
        }

        await this.audit.record({
          category: 'support',
          action: 'support.ticket.status_updated',
          organizationId: row.organizationId,
          user: admin ?? null,
          platformAdmin: true,
          client,
          resourceType: 'support_ticket',
          resourceId: row.id,
          metadata: { status: row.status },
        });

        return row;
      },
    );

    return this.mapRow(updated);
  }
}
