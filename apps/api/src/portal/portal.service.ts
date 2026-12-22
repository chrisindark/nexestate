import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type {
  MaintenanceTicket,
  PortalAccessToken,
  PortalSubjectType,
} from '../common/types.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import { MailService } from '../mail/mail.service.js';
import { MaintenanceService } from '../maintenance/maintenance.service.js';
import { buildWhatsAppUrl } from '../notifications/notification-templates.util.js';
import { hashPublicToken } from '../payment-links/payment-links.service.js';
import type {
  IssuePortalTokenDto,
  ListPortalTokensQueryDto,
  PortalCreateTicketDto,
} from './dto/portal.dto.js';

interface ResolvedTokenRow {
  id: string;
  organizationId: string;
  organizationName: string;
  defaultCurrency: string;
  timezone: string;
  locale: string;
  subjectType: PortalSubjectType;
  subjectId: string;
  subjectName: string;
  expiresAt: Date | string;
  revokedAt: Date | string | null;
}

interface TokenRow {
  id: string;
  organizationId: string;
  tokenPrefix: string;
  subjectType: PortalSubjectType;
  subjectId: string;
  subjectName: string;
  subjectEmail: string | null;
  subjectPhone: string | null;
  expiresAt: Date | string;
  lastAccessedAt: Date | string | null;
  revokedAt: Date | string | null;
  createdBy: string | null;
  createdAt: Date | string;
}

function toIso(val: Date | string | null): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

@Injectable()
export class PortalService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly maintenance: MaintenanceService,
    private readonly featureFlags: FeatureFlagsService,
  ) {}

  private mapToken(row: TokenRow): PortalAccessToken {
    return {
      id: row.id,
      organizationId: row.organizationId,
      tokenPrefix: row.tokenPrefix,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      subjectName: row.subjectName,
      subjectEmail: row.subjectEmail,
      subjectPhone: row.subjectPhone,
      expiresAt: toIso(row.expiresAt) ?? '',
      lastAccessedAt: toIso(row.lastAccessedAt),
      revokedAt: toIso(row.revokedAt),
      createdBy: row.createdBy,
      createdAt: toIso(row.createdAt) ?? '',
    };
  }

  private async resolveAndValidateToken(
    rawToken: string,
  ): Promise<ResolvedTokenRow> {
    const tokenHash = hashPublicToken(rawToken);
    const res = await this.db.userContextQuery<ResolvedTokenRow>(
      {},
      `SELECT
         id,
         organization_id AS "organizationId",
         organization_name AS "organizationName",
         default_currency AS "defaultCurrency",
         timezone,
         locale,
         subject_type AS "subjectType",
         subject_id AS "subjectId",
         subject_name AS "subjectName",
         expires_at AS "expiresAt",
         revoked_at AS "revokedAt"
       FROM public.resolve_portal_token($1);`,
      [tokenHash],
    );
    const row = res.rows[0];
    if (!row) {
      throw new UnauthorizedException('Invalid portal access link.');
    }
    if (row.revokedAt) {
      throw new UnauthorizedException('This portal link has been revoked.');
    }
    if (new Date(toIso(row.expiresAt) ?? 0).getTime() < Date.now()) {
      throw new UnauthorizedException('This portal link has expired.');
    }
    const enabled = await this.featureFlags.isEnabled(
      row.organizationId,
      'self_service_portal',
    );
    if (!enabled) {
      throw new ForbiddenException(
        'Self-service portal is currently disabled for this workspace.',
      );
    }
    return row;
  }

  async listTokens(
    orgId: string,
    query: ListPortalTokensQueryDto,
  ): Promise<PortalAccessToken[]> {
    const conds = ['organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;
    if (query.subjectType) {
      conds.push(`subject_type = $${idx++}`);
      params.push(query.subjectType);
    }
    if (query.subjectId) {
      conds.push(`subject_id = $${idx++}`);
      params.push(query.subjectId);
    }
    const res = await this.db.tenantQuery<TokenRow>(
      orgId,
      `SELECT
         id,
         organization_id AS "organizationId",
         token_prefix AS "tokenPrefix",
         subject_type AS "subjectType",
         subject_id AS "subjectId",
         subject_name AS "subjectName",
         subject_email AS "subjectEmail",
         subject_phone AS "subjectPhone",
         expires_at AS "expiresAt",
         last_accessed_at AS "lastAccessedAt",
         revoked_at AS "revokedAt",
         created_by AS "createdBy",
         created_at AS "createdAt"
       FROM public.portal_access_tokens
       WHERE ${conds.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT 100;`,
      params,
    );
    return res.rows.map((r) => this.mapToken(r));
  }

  async issueToken(
    orgId: string,
    dto: IssuePortalTokenDto,
    actorId?: string,
  ): Promise<{
    token: PortalAccessToken;
    portalUrl: string;
    whatsappUrl: string | null;
    emailDelivered: boolean;
  }> {
    let subjectName: string;
    let subjectEmail: string | null = null;
    let subjectPhone: string | null = null;

    if (dto.subjectType === 'tenant') {
      const res = await this.db.tenantQuery<{
        name: string;
        email: string | null;
        phone: string | null;
      }>(
        orgId,
        `SELECT name, email, phone FROM public.tenants WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, dto.subjectId],
      );
      if (!res.rows[0]) {
        throw new NotFoundException(`Tenant '${dto.subjectId}' not found.`);
      }
      subjectName = res.rows[0].name;
      subjectEmail = res.rows[0].email;
      subjectPhone = res.rows[0].phone;
    } else if (dto.subjectType === 'lodge_guest') {
      const res = await this.db.tenantQuery<{
        name: string;
        email: string | null;
        phone: string | null;
      }>(
        orgId,
        `SELECT name, email, phone FROM public.lodge_guests WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, dto.subjectId],
      );
      if (!res.rows[0]) {
        throw new NotFoundException(
          `Lodge guest '${dto.subjectId}' not found.`,
        );
      }
      subjectName = res.rows[0].name;
      subjectEmail = res.rows[0].email;
      subjectPhone = res.rows[0].phone;
    } else {
      const res = await this.db.tenantQuery<{
        name: string;
        email: string | null;
        phone: string | null;
      }>(
        orgId,
        `SELECT name, email, phone FROM public.dorm_residents WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, dto.subjectId],
      );
      if (!res.rows[0]) {
        throw new NotFoundException(
          `Dorm resident '${dto.subjectId}' not found.`,
        );
      }
      subjectName = res.rows[0].name;
      subjectEmail = res.rows[0].email;
      subjectPhone = res.rows[0].phone;
    }

    const id = `ptok-${crypto.randomUUID().slice(0, 12)}`;
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashPublicToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const expiryDays = dto.expiryDays ?? 30;
    const expiresAt = new Date(
      Date.now() + expiryDays * 86_400_000,
    ).toISOString();

    await this.db.tenantQuery(
      orgId,
      `INSERT INTO public.portal_access_tokens (
         id, organization_id, token_hash, token_prefix,
         subject_type, subject_id, subject_name, subject_email, subject_phone,
         expires_at, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11);`,
      [
        id,
        orgId,
        tokenHash,
        tokenPrefix,
        dto.subjectType,
        dto.subjectId,
        subjectName,
        subjectEmail,
        subjectPhone,
        expiresAt,
        actorId ?? null,
      ],
    );

    const appUrl = this.config
      .get('app.appUrl', { infer: true })
      .replace(/\/$/, '');
    const portalUrl = `${appUrl}/portal/${rawToken}`;
    const orgRes = await this.db.tenantQuery<{ name: string }>(
      orgId,
      `SELECT name FROM public.organizations WHERE id = $1 LIMIT 1;`,
      [orgId],
    );
    const orgName = orgRes.rows[0]?.name ?? 'Nexestate';

    const message = `Hello ${subjectName}, access your ${orgName} self-service portal (dues, receipts & maintenance requests) here: ${portalUrl} (valid for ${expiryDays} days).`;
    const whatsappUrl = buildWhatsAppUrl(subjectPhone, message);

    let emailDelivered = false;
    if (dto.sendEmail && subjectEmail) {
      const mailRes = await this.mail.sendTransactional({
        to: subjectEmail,
        subject: `Your ${orgName} self-service portal link`,
        text: message,
        html: `<p>Hello ${subjectName},</p><p>Access your <strong>${orgName}</strong> self-service portal to view your stay/lease summary, dues, receipts, and raise maintenance requests:</p><p><a href="${portalUrl}">${portalUrl}</a></p><p>This link expires in ${expiryDays} days.</p>`,
        tags: ['portal_magic_link'],
      });
      emailDelivered = mailRes.delivered;
    }

    await this.audit.record({
      category: 'auth',
      action: 'portal.token_issued',
      organizationId: orgId,
      actorUserId: actorId ?? null,
      resourceType: 'portal_access_token',
      resourceId: id,
      metadata: {
        subjectType: dto.subjectType,
        subjectId: dto.subjectId,
        expiryDays,
        emailDelivered,
      },
    });

    const rowRes = await this.db.tenantQuery<TokenRow>(
      orgId,
      `SELECT
         id,
         organization_id AS "organizationId",
         token_prefix AS "tokenPrefix",
         subject_type AS "subjectType",
         subject_id AS "subjectId",
         subject_name AS "subjectName",
         subject_email AS "subjectEmail",
         subject_phone AS "subjectPhone",
         expires_at AS "expiresAt",
         last_accessed_at AS "lastAccessedAt",
         revoked_at AS "revokedAt",
         created_by AS "createdBy",
         created_at AS "createdAt"
       FROM public.portal_access_tokens WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
      [orgId, id],
    );

    return {
      token: this.mapToken(rowRes.rows[0]),
      portalUrl,
      whatsappUrl,
      emailDelivered,
    };
  }

  async revokeToken(
    orgId: string,
    id: string,
    actorId?: string,
  ): Promise<{ revoked: boolean }> {
    const res = await this.db.tenantQuery(
      orgId,
      `UPDATE public.portal_access_tokens
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2 AND revoked_at IS NULL;`,
      [orgId, id],
    );
    if ((res.rowCount ?? 0) === 0) {
      throw new NotFoundException(
        `Active portal access token '${id}' not found.`,
      );
    }
    await this.audit.record({
      category: 'auth',
      action: 'portal.token_revoked',
      organizationId: orgId,
      actorUserId: actorId ?? null,
      resourceType: 'portal_access_token',
      resourceId: id,
    });
    return { revoked: true };
  }

  async getPublicPortalSummary(rawToken: string) {
    const ctx = await this.resolveAndValidateToken(rawToken);
    const orgId = ctx.organizationId;

    await this.db.tenantQuery(
      orgId,
      `UPDATE public.portal_access_tokens
       SET last_accessed_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, ctx.id],
    );

    let agreements: Array<Record<string, unknown>> = [];
    let charges: Array<Record<string, unknown>> = [];
    let payments: Array<Record<string, unknown>> = [];

    if (ctx.subjectType === 'tenant') {
      const [leaseRes, chRes, payRes] = await Promise.all([
        this.db.tenantQuery(
          orgId,
          `SELECT id, lease_number AS "reference", start_date AS "startDate",
                  end_date AS "endDate", monthly_rent_paise AS "ratePaise", status
           FROM public.leases
           WHERE organization_id = $1 AND tenant_id = $2
           ORDER BY created_at DESC LIMIT 10;`,
          [orgId, ctx.subjectId],
        ),
        this.db.tenantQuery(
          orgId,
          `SELECT id, charge_number AS "number", charge_type AS "type",
                  period_start AS "periodStart", period_end AS "periodEnd",
                  due_date AS "dueDate", net_amount_paise AS "amountPaise",
                  paid_amount_paise AS "paidPaise", status
           FROM public.rent_charges
           WHERE organization_id = $1 AND tenant_id = $2 AND status != 'void'
           ORDER BY due_date DESC LIMIT 25;`,
          [orgId, ctx.subjectId],
        ),
        this.db.tenantQuery(
          orgId,
          `SELECT id, receipt_number AS "receiptNumber", payment_date AS "paymentDate",
                  amount_paise AS "amountPaise", payment_method AS "paymentMethod",
                  reference_number AS "referenceNumber", status
           FROM public.rent_payments
           WHERE organization_id = $1 AND tenant_id = $2 AND status = 'posted'
           ORDER BY payment_date DESC LIMIT 25;`,
          [orgId, ctx.subjectId],
        ),
      ]);
      agreements = leaseRes.rows;
      charges = chRes.rows.map((r) => ({
        ...r,
        amountPaise: Number(r.amountPaise),
        paidPaise: Number(r.paidPaise),
      }));
      payments = payRes.rows.map((r) => ({
        ...r,
        amountPaise: Number(r.amountPaise),
      }));
    } else if (ctx.subjectType === 'lodge_guest') {
      const [rsvRes, chRes, payRes, totalPaidRes] = await Promise.all([
        this.db.tenantQuery(
          orgId,
          `SELECT id, reservation_number AS "reference", check_in_date AS "startDate",
                  check_out_date AS "endDate", nightly_rate_paise AS "ratePaise", status
           FROM public.lodge_reservations
           WHERE organization_id = $1 AND guest_id = $2
           ORDER BY created_at DESC LIMIT 10;`,
          [orgId, ctx.subjectId],
        ),
        this.db.tenantQuery(
          orgId,
          `SELECT id, description AS "number", charge_type AS "type",
                  charge_date AS "periodStart", charge_date AS "periodEnd",
                  charge_date AS "dueDate", total_paise AS "amountPaise",
                  0 AS "paidPaise", status
           FROM public.lodge_charges
           WHERE organization_id = $1 AND guest_id = $2 AND status = 'posted'
           ORDER BY charge_date ASC, created_at ASC LIMIT 200;`,
          [orgId, ctx.subjectId],
        ),
        this.db.tenantQuery(
          orgId,
          `SELECT id, receipt_number AS "receiptNumber", payment_date AS "paymentDate",
                  amount_paise AS "amountPaise", payment_method AS "paymentMethod",
                  reference_number AS "referenceNumber", status
           FROM public.lodge_payments
           WHERE organization_id = $1 AND guest_id = $2 AND status = 'posted'
           ORDER BY payment_date DESC LIMIT 25;`,
          [orgId, ctx.subjectId],
        ),
        this.db.tenantQuery(
          orgId,
          `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS "total"
           FROM public.lodge_payments
           WHERE organization_id = $1 AND guest_id = $2 AND status = 'posted';`,
          [orgId, ctx.subjectId],
        ),
      ]);
      agreements = rsvRes.rows;
      // Lodge payments are folio-level (not allocated per charge); apply
      // them FIFO across charges so each line shows its settled portion.
      let remainingPaise = Number(totalPaidRes.rows[0]?.total ?? 0);
      const allocatedAsc = chRes.rows.map((r) => {
        const amountPaise = Number(r.amountPaise);
        const paidPaise = Math.max(0, Math.min(remainingPaise, amountPaise));
        remainingPaise -= paidPaise;
        return { ...r, amountPaise, paidPaise };
      });
      charges = allocatedAsc.slice(-25).reverse();
      payments = payRes.rows.map((r) => ({
        ...r,
        amountPaise: Number(r.amountPaise),
      }));
    } else {
      const [allocRes, chRes, payRes] = await Promise.all([
        this.db.tenantQuery(
          orgId,
          `SELECT id, allocation_number AS "reference", start_date AS "startDate",
                  end_date AS "endDate", fee_amount_paise AS "ratePaise", status
           FROM public.dorm_allocations
           WHERE organization_id = $1 AND resident_id = $2
           ORDER BY created_at DESC LIMIT 10;`,
          [orgId, ctx.subjectId],
        ),
        this.db.tenantQuery(
          orgId,
          `SELECT id, charge_number AS "number", charge_type AS "type",
                  period_start AS "periodStart", period_end AS "periodEnd",
                  due_date AS "dueDate", net_amount_paise AS "amountPaise",
                  paid_amount_paise AS "paidPaise", status
           FROM public.dorm_fee_charges
           WHERE organization_id = $1 AND resident_id = $2 AND status != 'void'
           ORDER BY due_date DESC LIMIT 25;`,
          [orgId, ctx.subjectId],
        ),
        this.db.tenantQuery(
          orgId,
          `SELECT id, receipt_number AS "receiptNumber", payment_date AS "paymentDate",
                  amount_paise AS "amountPaise", payment_method AS "paymentMethod",
                  reference_number AS "referenceNumber", status
           FROM public.dorm_payments
           WHERE organization_id = $1 AND resident_id = $2 AND status = 'posted'
           ORDER BY payment_date DESC LIMIT 25;`,
          [orgId, ctx.subjectId],
        ),
      ]);
      agreements = allocRes.rows;
      charges = chRes.rows.map((r) => ({
        ...r,
        amountPaise: Number(r.amountPaise),
        paidPaise: Number(r.paidPaise),
      }));
      payments = payRes.rows.map((r) => ({
        ...r,
        amountPaise: Number(r.amountPaise),
      }));
    }

    const [linksRes, ticketsRes] = await Promise.all([
      this.db.tenantQuery(
        orgId,
        `SELECT link_code AS "linkCode", title, amount_paise AS "amountPaise",
                currency, upi_id AS "upiId", upi_payee_name AS "upiPayeeName",
                upi_intent_url AS "upiIntentUrl", provider_payment_url AS "providerPaymentUrl",
                status, expires_at AS "expiresAt"
         FROM public.payment_links
         WHERE organization_id = $1
           AND payer_type = $2
           AND payer_id = $3
           AND status = 'active'
           AND expires_at > CURRENT_TIMESTAMP
         ORDER BY created_at DESC LIMIT 10;`,
        [orgId, ctx.subjectType, ctx.subjectId],
      ),
      this.db.tenantQuery(
        orgId,
        `SELECT id, ticket_number AS "ticketNumber", title, category, priority,
                status, resolution_notes AS "resolutionNotes",
                created_at AS "createdAt", resolved_at AS "resolvedAt"
         FROM public.maintenance_tickets
         WHERE organization_id = $1
           AND reported_by_type = $2
           AND reported_by_id = $3
         ORDER BY created_at DESC LIMIT 20;`,
        [orgId, ctx.subjectType, ctx.subjectId],
      ),
    ]);

    return {
      organizationName: ctx.organizationName,
      defaultCurrency: ctx.defaultCurrency,
      timezone: ctx.timezone,
      locale: ctx.locale,
      subjectType: ctx.subjectType,
      subjectName: ctx.subjectName,
      expiresAt: toIso(ctx.expiresAt),
      agreements,
      charges,
      payments,
      activePaymentLinks: linksRes.rows.map((l) => ({
        ...l,
        amountPaise: Number(l.amountPaise),
        expiresAt: toIso(l.expiresAt as Date | string),
      })),
      tickets: ticketsRes.rows.map((t) => ({
        ...t,
        createdAt: toIso(t.createdAt as Date | string),
        resolvedAt: toIso((t.resolvedAt as Date | string | null) ?? null),
      })),
    };
  }

  async createTicketFromPortal(
    rawToken: string,
    dto: PortalCreateTicketDto,
  ): Promise<MaintenanceTicket> {
    const ctx = await this.resolveAndValidateToken(rawToken);
    return this.maintenance.createTicket(
      ctx.organizationId,
      {
        title: dto.title,
        description: dto.description,
        category: dto.category,
        priority: dto.priority,
      },
      `portal:${ctx.id}`,
      {
        type: ctx.subjectType,
        id: ctx.subjectId,
        name: ctx.subjectName,
      },
    );
  }
}
