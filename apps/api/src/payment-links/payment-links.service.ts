import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { getTodayKolkata } from '../common/date.util.js';
import type {
  OrganizationPaymentSettings,
  PaymentLink,
  PaymentLinkPayerType,
  PaymentLinkProvider,
  PaymentLinkStatus,
  PaymentLinkTargetType,
  PublicPaymentLinkView,
} from '../common/types.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import { DormitoryService } from '../dormitory/dormitory.service.js';
import { LodgeService } from '../lodge/lodge.service.js';
import { RentService } from '../rent/rent.service.js';
import type {
  CreatePaymentLinkDto,
  ListPaymentLinksQueryDto,
  ReconcilePaymentLinkDto,
  UpdatePaymentSettingsDto,
} from './dto/payment-links.dto.js';
import {
  UPI_VPA_RE,
  buildUpiIntentUrl,
  getWebhookSecret,
  isProviderConfigured,
  parseProviderWebhookPayload,
  verifyCashfreeWebhookSignature,
  verifyRazorpayWebhookSignature,
} from './gateway.adapter.js';

interface PaymentLinkRow {
  id: string;
  organizationId: string;
  tokenPrefix: string;
  linkCode: string;
  provider: PaymentLinkProvider;
  providerLinkId: string | null;
  providerPaymentUrl: string | null;
  targetType: PaymentLinkTargetType;
  targetId: string;
  payerType: PaymentLinkPayerType;
  payerId: string;
  payerName: string;
  payerPhone: string | null;
  payerEmail: string | null;
  title: string;
  description: string | null;
  currency: string;
  amountPaise: string | number;
  upiId: string | null;
  upiPayeeName: string | null;
  upiIntentUrl: string | null;
  status: PaymentLinkStatus;
  referenceNumber: string | null;
  recordedPaymentId: string | null;
  expiresAt: Date | string;
  paidAt: Date | string | null;
  cancelledAt: Date | string | null;
  createdBy: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

export function hashPublicToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function advisoryLockKey(id: string): number {
  const hash = crypto.createHash('sha256').update(`paylink:${id}`).digest();
  // Signed 32-bit int for pg_try_advisory_lock
  return hash.readInt32BE(0);
}

@Injectable()
export class PaymentLinksService {
  private readonly logger = new Logger(PaymentLinksService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    private readonly rentService: RentService,
    private readonly lodgeService: LodgeService,
    private readonly dormitoryService: DormitoryService,
    private readonly featureFlags: FeatureFlagsService,
  ) {}

  private mapRow(row: PaymentLinkRow): PaymentLink {
    const expired =
      row.status === 'active' &&
      new Date(toIso(row.expiresAt) ?? 0).getTime() < Date.now();
    return {
      id: row.id,
      organizationId: row.organizationId,
      tokenPrefix: row.tokenPrefix,
      linkCode: row.linkCode,
      provider: row.provider,
      providerLinkId: row.providerLinkId,
      providerPaymentUrl: row.providerPaymentUrl,
      targetType: row.targetType,
      targetId: row.targetId,
      payerType: row.payerType,
      payerId: row.payerId,
      payerName: row.payerName,
      payerPhone: row.payerPhone,
      payerEmail: row.payerEmail,
      title: row.title,
      description: row.description,
      currency: row.currency,
      amountPaise: Number(row.amountPaise),
      upiId: row.upiId,
      upiPayeeName: row.upiPayeeName,
      upiIntentUrl: row.upiIntentUrl,
      status: expired ? 'expired' : row.status,
      referenceNumber: row.referenceNumber,
      recordedPaymentId: row.recordedPaymentId,
      expiresAt: toIso(row.expiresAt) ?? '',
      paidAt: toIso(row.paidAt),
      cancelledAt: toIso(row.cancelledAt),
      createdBy: row.createdBy,
      createdAt: toIso(row.createdAt) ?? '',
      updatedAt: toIso(row.updatedAt) ?? '',
    };
  }

  private readonly selectSql = `
    SELECT
      id,
      organization_id AS "organizationId",
      token_prefix AS "tokenPrefix",
      link_code AS "linkCode",
      provider,
      provider_link_id AS "providerLinkId",
      provider_payment_url AS "providerPaymentUrl",
      target_type AS "targetType",
      target_id AS "targetId",
      payer_type AS "payerType",
      payer_id AS "payerId",
      payer_name AS "payerName",
      payer_phone AS "payerPhone",
      payer_email AS "payerEmail",
      title,
      description,
      currency,
      amount_paise AS "amountPaise",
      upi_id AS "upiId",
      upi_payee_name AS "upiPayeeName",
      upi_intent_url AS "upiIntentUrl",
      status,
      reference_number AS "referenceNumber",
      recorded_payment_id AS "recordedPaymentId",
      expires_at AS "expiresAt",
      paid_at AS "paidAt",
      cancelled_at AS "cancelledAt",
      created_by AS "createdBy",
      created_at AS "createdAt",
      updated_at AS "updatedAt"
    FROM public.payment_links
  `;

  async getSettings(orgId: string): Promise<OrganizationPaymentSettings> {
    const res = await this.db.tenantQuery<{
      upiId: string | null;
      upiPayeeName: string | null;
      defaultProvider: PaymentLinkProvider;
      defaultExpiryHours: number;
    }>(
      orgId,
      `SELECT
         upi_id AS "upiId",
         upi_payee_name AS "upiPayeeName",
         default_provider AS "defaultProvider",
         default_expiry_hours AS "defaultExpiryHours"
       FROM public.organization_payment_settings
       WHERE organization_id = $1
       LIMIT 1;`,
      [orgId],
    );
    const row = res.rows[0];
    return {
      organizationId: orgId,
      upiId: row?.upiId ?? null,
      upiPayeeName: row?.upiPayeeName ?? null,
      defaultProvider: row?.defaultProvider ?? 'upi_manual',
      defaultExpiryHours: Number(row?.defaultExpiryHours ?? 168),
      razorpayConfigured: isProviderConfigured('razorpay'),
      cashfreeConfigured: isProviderConfigured('cashfree'),
    };
  }

  async updateSettings(
    orgId: string,
    dto: UpdatePaymentSettingsDto,
    actorId?: string,
  ): Promise<OrganizationPaymentSettings> {
    const upiId =
      dto.upiId !== undefined ? dto.upiId?.trim() || null : undefined;
    if (upiId && !UPI_VPA_RE.test(upiId)) {
      throw new BadRequestException(
        'UPI ID must be a valid VPA handle such as merchant@okaxis.',
      );
    }

    const current = await this.getSettings(orgId);
    const nextUpiId = upiId !== undefined ? upiId : current.upiId;
    const nextPayee =
      dto.upiPayeeName !== undefined
        ? dto.upiPayeeName?.trim() || null
        : current.upiPayeeName;
    const nextProvider = dto.defaultProvider ?? current.defaultProvider;
    const nextExpiry = dto.defaultExpiryHours ?? current.defaultExpiryHours;

    await this.db.tenantQuery(
      orgId,
      `INSERT INTO public.organization_payment_settings (
         organization_id, upi_id, upi_payee_name, default_provider,
         default_expiry_hours, updated_by, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,CURRENT_TIMESTAMP)
       ON CONFLICT (organization_id) DO UPDATE SET
         upi_id = EXCLUDED.upi_id,
         upi_payee_name = EXCLUDED.upi_payee_name,
         default_provider = EXCLUDED.default_provider,
         default_expiry_hours = EXCLUDED.default_expiry_hours,
         updated_by = EXCLUDED.updated_by,
         updated_at = CURRENT_TIMESTAMP;`,
      [orgId, nextUpiId, nextPayee, nextProvider, nextExpiry, actorId ?? null],
    );
    return this.getSettings(orgId);
  }

  async listLinks(
    orgId: string,
    query: ListPaymentLinksQueryDto,
  ): Promise<PaymentLink[]> {
    const conds = ['organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;
    if (query.status) {
      conds.push(`status = $${idx++}`);
      params.push(query.status);
    }
    if (query.targetType) {
      conds.push(`target_type = $${idx++}`);
      params.push(query.targetType);
    }
    if (query.targetId) {
      conds.push(`target_id = $${idx++}`);
      params.push(query.targetId);
    }
    const res = await this.db.tenantQuery<PaymentLinkRow>(
      orgId,
      `${this.selectSql} WHERE ${conds.join(' AND ')} ORDER BY created_at DESC LIMIT 200;`,
      params,
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  async getLinkById(orgId: string, id: string): Promise<PaymentLink> {
    const res = await this.db.tenantQuery<PaymentLinkRow>(
      orgId,
      `${this.selectSql} WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
      [orgId, id],
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Payment link '${id}' not found.`);
    }
    return this.mapRow(res.rows[0]);
  }

  private async resolveTargetInfo(
    orgId: string,
    targetType: PaymentLinkTargetType,
    targetId: string,
  ): Promise<{
    payerType: PaymentLinkPayerType;
    payerId: string;
    payerName: string;
    payerPhone: string | null;
    payerEmail: string | null;
    openDuePaise: number;
    defaultTitle: string;
    currency: string;
    leaseId?: string | null;
    allocationId?: string | null;
  }> {
    const orgRes = await this.db.tenantQuery<{
      name: string;
      default_currency: string;
    }>(
      orgId,
      `SELECT name, default_currency FROM public.organizations WHERE id = $1 LIMIT 1;`,
      [orgId],
    );
    const currency = orgRes.rows[0]?.default_currency ?? 'INR';

    if (targetType === 'rent_charge') {
      const res = await this.db.tenantQuery<{
        id: string;
        lease_id: string;
        tenant_id: string;
        charge_number: string;
        net_amount_paise: string | number;
        paid_amount_paise: string | number;
        status: string;
        tenant_name: string;
        phone: string | null;
        email: string | null;
      }>(
        orgId,
        `SELECT c.id, c.lease_id, c.tenant_id, c.charge_number,
                c.net_amount_paise, c.paid_amount_paise, c.status,
                t.name AS tenant_name, t.phone, t.email
         FROM public.rent_charges c
         JOIN public.tenants t ON t.id = c.tenant_id
         WHERE c.organization_id = $1 AND c.id = $2
         LIMIT 1;`,
        [orgId, targetId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(`Rent charge '${targetId}' not found.`);
      }
      if (row.status === 'void' || row.status === 'waived') {
        throw new ConflictException(
          `Cannot create a payment link for a ${row.status} charge.`,
        );
      }
      const due = Math.max(
        0,
        Number(row.net_amount_paise) - Number(row.paid_amount_paise),
      );
      return {
        payerType: 'tenant',
        payerId: row.tenant_id,
        payerName: row.tenant_name,
        payerPhone: row.phone,
        payerEmail: row.email,
        openDuePaise: due,
        defaultTitle: `Rent Charge ${row.charge_number}`,
        currency,
        leaseId: row.lease_id,
      };
    }

    if (targetType === 'lodge_reservation') {
      const res = await this.db.tenantQuery<{
        id: string;
        guest_id: string;
        reservation_number: string;
        status: string;
        guest_name: string;
        phone: string | null;
        email: string | null;
        total_charges: string | number;
        total_payments: string | number;
      }>(
        orgId,
        `SELECT r.id, r.guest_id, r.reservation_number, r.status,
                g.name AS guest_name, g.phone, g.email,
                COALESCE((SELECT SUM(total_paise) FROM public.lodge_charges lc
                          WHERE lc.reservation_id = r.id AND lc.status = 'posted'), 0) AS total_charges,
                COALESCE((SELECT SUM(amount_paise) FROM public.lodge_payments lp
                          WHERE lp.reservation_id = r.id AND lp.status = 'posted'), 0) AS total_payments
         FROM public.lodge_reservations r
         JOIN public.lodge_guests g ON g.id = r.guest_id
         WHERE r.organization_id = $1 AND r.id = $2
         LIMIT 1;`,
        [orgId, targetId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(
          `Lodge reservation '${targetId}' not found.`,
        );
      }
      if (row.status === 'cancelled' || row.status === 'no_show') {
        throw new ConflictException(
          `Cannot create a payment link for a ${row.status} reservation.`,
        );
      }
      const due = Math.max(
        0,
        Number(row.total_charges) - Number(row.total_payments),
      );
      return {
        payerType: 'lodge_guest',
        payerId: row.guest_id,
        payerName: row.guest_name,
        payerPhone: row.phone,
        payerEmail: row.email,
        openDuePaise: due,
        defaultTitle: `Lodge Folio ${row.reservation_number}`,
        currency,
      };
    }

    const res = await this.db.tenantQuery<{
      id: string;
      allocation_id: string;
      resident_id: string;
      charge_number: string;
      net_amount_paise: string | number;
      paid_amount_paise: string | number;
      status: string;
      resident_name: string;
      phone: string | null;
      email: string | null;
    }>(
      orgId,
      `SELECT c.id, c.allocation_id, c.resident_id, c.charge_number,
              c.net_amount_paise, c.paid_amount_paise, c.status,
              dr.name AS resident_name, dr.phone, dr.email
       FROM public.dorm_fee_charges c
       JOIN public.dorm_residents dr ON dr.id = c.resident_id
       WHERE c.organization_id = $1 AND c.id = $2
       LIMIT 1;`,
      [orgId, targetId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`Dorm fee charge '${targetId}' not found.`);
    }
    if (row.status === 'void' || row.status === 'waived') {
      throw new ConflictException(
        `Cannot create a payment link for a ${row.status} charge.`,
      );
    }
    const due = Math.max(
      0,
      Number(row.net_amount_paise) - Number(row.paid_amount_paise),
    );
    return {
      payerType: 'dorm_resident',
      payerId: row.resident_id,
      payerName: row.resident_name,
      payerPhone: row.phone,
      payerEmail: row.email,
      openDuePaise: due,
      defaultTitle: `Dorm Fee ${row.charge_number}`,
      currency,
      allocationId: row.allocation_id,
    };
  }

  async createLink(
    orgId: string,
    dto: CreatePaymentLinkDto,
    actorId?: string,
  ): Promise<{ link: PaymentLink; rawToken: string; publicUrl: string }> {
    const settings = await this.getSettings(orgId);
    const provider = dto.provider ?? settings.defaultProvider;

    if (provider !== 'upi_manual') {
      // Gateway create-link API calls are not wired yet (adapter seam only):
      // accepting these providers would mint dead links whose webhooks can
      // never match a provider_link_id. Manual UPI intent + reconcile is
      // the supported path until gateway creation is implemented.
      throw new ServiceUnavailableException(
        `Payment gateway '${provider}' link creation is not yet available. Use 'upi_manual' or configure it in a later release.`,
      );
    }

    const target = await this.resolveTargetInfo(
      orgId,
      dto.targetType,
      dto.targetId,
    );
    const amountPaise = dto.amountPaise ?? target.openDuePaise;
    if (!amountPaise || amountPaise <= 0) {
      throw new BadRequestException(
        'Amount must be positive (target has no remaining balance due).',
      );
    }

    const id = `plink-${crypto.randomUUID().slice(0, 12)}`;
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashPublicToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const linkCode = `PL-${getTodayKolkata().replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const expiryHours = dto.expiryHours ?? settings.defaultExpiryHours;
    const expiresAt = new Date(
      Date.now() + expiryHours * 3_600_000,
    ).toISOString();
    const title = dto.title?.trim() || target.defaultTitle;

    const orgRow = await this.db.tenantQuery<{ name: string }>(
      orgId,
      `SELECT name FROM public.organizations WHERE id = $1 LIMIT 1;`,
      [orgId],
    );
    const payeeName =
      settings.upiPayeeName || orgRow.rows[0]?.name || 'Nexestate';
    const upiIntentUrl =
      settings.upiId && target.currency === 'INR'
        ? buildUpiIntentUrl({
            upiId: settings.upiId,
            payeeName,
            amountPaise,
            currency: target.currency,
            note: title,
            transactionRef: linkCode,
          })
        : null;

    await this.db.tenantQuery(
      orgId,
      `INSERT INTO public.payment_links (
         id, organization_id, token_hash, token_prefix, link_code,
         provider, target_type, target_id,
         payer_type, payer_id, payer_name, payer_phone, payer_email,
         title, description, currency, amount_paise,
         upi_id, upi_payee_name, upi_intent_url,
         status, expires_at, created_by
       ) VALUES (
         $1,$2,$3,$4,$5,
         $6,$7,$8,
         $9,$10,$11,$12,$13,
         $14,$15,$16,$17,
         $18,$19,$20,
         'active',$21,$22
       );`,
      [
        id,
        orgId,
        tokenHash,
        tokenPrefix,
        linkCode,
        provider,
        dto.targetType,
        dto.targetId,
        target.payerType,
        target.payerId,
        target.payerName,
        target.payerPhone,
        target.payerEmail,
        title,
        dto.description?.trim() || null,
        target.currency,
        amountPaise,
        settings.upiId,
        payeeName,
        upiIntentUrl,
        expiresAt,
        actorId ?? null,
      ],
    );

    await this.audit.record({
      category: 'billing',
      action: 'payment_link.created',
      organizationId: orgId,
      actorUserId: actorId ?? null,
      resourceType: 'payment_link',
      resourceId: id,
      metadata: {
        linkCode,
        provider,
        targetType: dto.targetType,
        targetId: dto.targetId,
        amountPaise,
      },
    });

    const appUrl = this.config
      .get('app.appUrl', { infer: true })
      .replace(/\/$/, '');
    const link = await this.getLinkById(orgId, id);
    return {
      link,
      rawToken,
      publicUrl: `${appUrl}/pay/${rawToken}`,
    };
  }

  async getPublicLink(rawToken: string): Promise<PublicPaymentLinkView> {
    const tokenHash = hashPublicToken(rawToken);
    const res = await this.db.userContextQuery<{
      organizationId: string;
      linkCode: string;
      organizationName: string;
      provider: PaymentLinkProvider;
      providerPaymentUrl: string | null;
      targetType: PaymentLinkTargetType;
      payerName: string;
      title: string;
      description: string | null;
      currency: string;
      amountPaise: string | number;
      upiId: string | null;
      upiPayeeName: string | null;
      upiIntentUrl: string | null;
      status: PaymentLinkStatus;
      referenceNumber: string | null;
      expiresAt: Date | string;
      paidAt: Date | string | null;
    }>(
      {},
      `SELECT
         organization_id AS "organizationId",
         link_code AS "linkCode",
         organization_name AS "organizationName",
         provider,
         provider_payment_url AS "providerPaymentUrl",
         target_type AS "targetType",
         payer_name AS "payerName",
         title,
         description,
         currency,
         amount_paise AS "amountPaise",
         upi_id AS "upiId",
         upi_payee_name AS "upiPayeeName",
         upi_intent_url AS "upiIntentUrl",
         status,
         reference_number AS "referenceNumber",
         expires_at AS "expiresAt",
         paid_at AS "paidAt"
       FROM public.lookup_public_payment_link($1);`,
      [tokenHash],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Payment link not found.');
    }
    const flagEnabled = await this.featureFlags.isEnabled(
      row.organizationId,
      'payment_links',
    );
    if (!flagEnabled) {
      throw new ForbiddenException(
        'Online payments are currently disabled for this workspace.',
      );
    }
    const expiresIso = toIso(row.expiresAt) ?? '';
    const isExpired =
      row.status === 'active' && new Date(expiresIso).getTime() < Date.now();
    return {
      linkCode: row.linkCode,
      organizationName: row.organizationName,
      provider: row.provider,
      providerPaymentUrl: row.providerPaymentUrl,
      targetType: row.targetType,
      payerName: row.payerName,
      title: row.title,
      description: row.description,
      currency: row.currency,
      amountPaise: Number(row.amountPaise),
      upiId: row.upiId,
      upiPayeeName: row.upiPayeeName,
      upiIntentUrl: row.upiIntentUrl,
      qrSvg: null,
      status: isExpired ? 'expired' : row.status,
      referenceNumber: row.referenceNumber,
      expiresAt: expiresIso,
      paidAt: toIso(row.paidAt),
    };
  }

  async reconcileLink(
    orgId: string,
    id: string,
    dto: ReconcilePaymentLinkDto,
    actorId?: string,
  ): Promise<PaymentLink> {
    const lockedResult = await this.db.withSessionAdvisoryLock(
      advisoryLockKey(id),
      async () => {
        const current = await this.getLinkById(orgId, id);
        if (current.status === 'paid') {
          throw new ConflictException('Payment link has already been paid.');
        }
        if (current.status === 'cancelled') {
          throw new ConflictException('Cannot reconcile a cancelled link.');
        }

        const ref = dto.referenceNumber?.trim() || current.linkCode;
        const method = dto.paymentMethod ?? 'UPI';
        const paymentDate = dto.paymentDate ?? getTodayKolkata();
        const notes =
          dto.notes?.trim() || `Settled via payment link ${current.linkCode}`;
        let recordedPaymentId: string | null = null;

        // Claim-first: flip to paid under the advisory lock BEFORE recording
        // the payment, so a crash/retry can never double-record. Reverted
        // below if recording fails.
        const claimRes = await this.db.tenantQuery<{ id: string }>(
          orgId,
          `UPDATE public.payment_links
           SET status = 'paid',
               reference_number = $1,
               paid_at = CURRENT_TIMESTAMP,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND id = $3 AND status = 'active'
           RETURNING id;`,
          [ref, orgId, id],
        );
        if (!claimRes.rows[0]) {
          throw new ConflictException('Payment link has already been paid.');
        }

        try {
          if (current.targetType === 'rent_charge') {
            const chRes = await this.db.tenantQuery<{
              lease_id: string;
              tenant_id: string;
            }>(
              orgId,
              `SELECT lease_id, tenant_id FROM public.rent_charges
             WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
              [orgId, current.targetId],
            );
            const ch = chRes.rows[0];
            if (!ch) {
              throw new NotFoundException(
                'Linked rent charge no longer exists.',
              );
            }
            const payment = await this.rentService.recordPayment(
              orgId,
              {
                tenantId: ch.tenant_id,
                leaseId: ch.lease_id,
                amountPaise: current.amountPaise,
                paymentMethod: method,
                paymentDate,
                referenceNumber: ref,
                notes,
                allocations: [
                  {
                    chargeId: current.targetId,
                    amountPaise: current.amountPaise,
                  },
                ],
              },
              actorId,
            );
            recordedPaymentId = payment.id;
          } else if (current.targetType === 'lodge_reservation') {
            await this.lodgeService.recordPayment(
              orgId,
              current.targetId,
              {
                amountPaise: current.amountPaise,
                paymentMethod: method,
                paymentDate,
                referenceNumber: ref,
                financeAccountId: dto.financeAccountId,
                notes,
              },
              actorId,
            );
            const latestPay = await this.db.tenantQuery<{ id: string }>(
              orgId,
              `SELECT id FROM public.lodge_payments
             WHERE organization_id = $1 AND reservation_id = $2
               AND reference_number = $3
             ORDER BY created_at DESC LIMIT 1;`,
              [orgId, current.targetId, ref],
            );
            recordedPaymentId = latestPay.rows[0]?.id ?? null;
          } else {
            const dRes = await this.db.tenantQuery<{ allocation_id: string }>(
              orgId,
              `SELECT allocation_id FROM public.dorm_fee_charges
             WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
              [orgId, current.targetId],
            );
            const allocId = dRes.rows[0]?.allocation_id;
            if (!allocId) {
              throw new NotFoundException(
                'Linked dormitory charge no longer exists.',
              );
            }
            await this.dormitoryService.recordPayment(
              orgId,
              allocId,
              {
                amountPaise: current.amountPaise,
                paymentMethod: method,
                paymentDate,
                referenceNumber: ref,
                financeAccountId: dto.financeAccountId,
                notes,
              },
              actorId,
            );
            const latestPay = await this.db.tenantQuery<{ id: string }>(
              orgId,
              `SELECT id FROM public.dorm_payments
             WHERE organization_id = $1 AND allocation_id = $2
               AND reference_number = $3
             ORDER BY created_at DESC LIMIT 1;`,
              [orgId, allocId, ref],
            );
            recordedPaymentId = latestPay.rows[0]?.id ?? null;
          }
        } catch (error) {
          // Recording failed after the claim: release the link so it can be
          // reconciled again instead of double-recording on retry.
          await this.db
            .tenantQuery(
              orgId,
              `UPDATE public.payment_links
               SET status = 'active',
                   reference_number = NULL,
                   paid_at = NULL,
                   updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = $2
                 AND recorded_payment_id IS NULL;`,
              [orgId, id],
            )
            .catch(() => undefined);
          throw error;
        }

        await this.db.tenantQuery(
          orgId,
          `UPDATE public.payment_links
           SET recorded_payment_id = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND id = $3;`,
          [recordedPaymentId, orgId, id],
        );

        await this.audit.record({
          category: 'billing',
          action: 'payment_link.reconciled',
          organizationId: orgId,
          actorUserId: actorId ?? null,
          resourceType: 'payment_link',
          resourceId: id,
          metadata: {
            linkCode: current.linkCode,
            recordedPaymentId,
            referenceNumber: ref,
            amountPaise: current.amountPaise,
          },
        });

        return this.getLinkById(orgId, id);
      },
    );

    if (lockedResult === null) {
      throw new ConflictException(
        'This payment link is currently being reconciled. Please retry.',
      );
    }
    return lockedResult;
  }

  async cancelLink(
    orgId: string,
    id: string,
    actorId?: string,
  ): Promise<PaymentLink> {
    const res = await this.db.tenantQuery(
      orgId,
      `UPDATE public.payment_links
       SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2 AND status = 'active';`,
      [orgId, id],
    );
    if ((res.rowCount ?? 0) === 0) {
      const existing = await this.getLinkById(orgId, id);
      throw new ConflictException(
        `Only active payment links can be cancelled (current status: ${existing.status}).`,
      );
    }
    await this.audit.record({
      category: 'billing',
      action: 'payment_link.cancelled',
      organizationId: orgId,
      actorUserId: actorId ?? null,
      resourceType: 'payment_link',
      resourceId: id,
    });
    return this.getLinkById(orgId, id);
  }

  async handleWebhook(
    provider: 'razorpay' | 'cashfree',
    rawBody: Buffer | undefined,
    headers: Record<string, string | string[] | undefined>,
    body: Record<string, unknown>,
  ): Promise<{ status: string; eventId?: string; linkId?: string }> {
    const secret = getWebhookSecret(provider);
    if (!secret) {
      throw new ServiceUnavailableException(
        `Webhook secret for '${provider}' is not configured.`,
      );
    }
    if (!rawBody || rawBody.length === 0) {
      throw new BadRequestException('Raw webhook body is required.');
    }

    const headerStr = (name: string): string | undefined => {
      const v = headers[name];
      return Array.isArray(v) ? v[0] : v;
    };

    const valid =
      provider === 'razorpay'
        ? verifyRazorpayWebhookSignature(
            rawBody,
            headerStr('x-razorpay-signature'),
            secret,
          )
        : verifyCashfreeWebhookSignature(
            rawBody,
            headerStr('x-webhook-timestamp'),
            headerStr('x-webhook-signature'),
            secret,
          );
    if (!valid) {
      throw new UnauthorizedException('Invalid webhook signature.');
    }

    const normalized = parseProviderWebhookPayload(
      provider,
      body,
      headerStr('x-razorpay-event-id') ?? headerStr('x-webhook-id'),
    );
    if (!normalized) {
      return { status: 'ignored' };
    }

    if (!normalized.providerLinkId) {
      return { status: 'ignored', eventId: normalized.eventId };
    }

    const lookup = await this.db.userContextQuery<{
      id: string;
      organization_id: string;
      status: PaymentLinkStatus;
    }>(
      {},
      `SELECT id, organization_id, status
       FROM public.lookup_payment_link_by_provider_ref($1, $2);`,
      [provider, normalized.providerLinkId],
    );
    const linkRow = lookup.rows[0];
    if (!linkRow) {
      this.logger.warn(
        `Ignored ${provider} webhook ${normalized.eventId}: unknown provider link ${normalized.providerLinkId}`,
      );
      return { status: 'ignored', eventId: normalized.eventId };
    }

    const payloadSha = crypto
      .createHash('sha256')
      .update(rawBody)
      .digest('hex');
    let eventRowId = `pwe-${crypto.randomUUID().slice(0, 12)}`;

    try {
      await this.db.tenantQuery(
        linkRow.organization_id,
        `INSERT INTO public.payment_webhook_events (
           id, provider, event_id, event_type, organization_id,
           payment_link_id, payload_sha256, status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'received');`,
        [
          eventRowId,
          provider,
          normalized.eventId,
          normalized.eventType,
          linkRow.organization_id,
          linkRow.id,
          payloadSha,
        ],
      );
    } catch (err: unknown) {
      if ((err as { code?: string })?.code !== '23505') {
        throw err;
      }
      // Duplicate delivery: only a previously FAILED processing attempt may
      // be retried (provider redelivery); anything else is a true duplicate.
      const existingRes = await this.db.tenantQuery<{
        id: string;
        status: string;
      }>(
        linkRow.organization_id,
        `SELECT id, status FROM public.payment_webhook_events
         WHERE provider = $1 AND event_id = $2 LIMIT 1;`,
        [provider, normalized.eventId],
      );
      const existing = existingRes.rows[0];
      if (!existing || existing.status !== 'failed') {
        return {
          status: 'duplicate',
          eventId: normalized.eventId,
          linkId: linkRow.id,
        };
      }
      eventRowId = existing.id;
      await this.db.tenantQuery(
        linkRow.organization_id,
        `UPDATE public.payment_webhook_events
         SET status = 'received', error_message = NULL, processed_at = NULL
         WHERE id = $1;`,
        [eventRowId],
      );
    }

    if (normalized.isPaidEvent && linkRow.status === 'active') {
      // Verify the gateway-reported paid amount against the link amount
      // before recording settlement; mismatches fail the event for review
      // instead of silently recording the full link amount.
      if (normalized.amountPaise !== null) {
        const amtRes = await this.db.tenantQuery<{
          amountPaise: string | number;
        }>(
          linkRow.organization_id,
          `SELECT amount_paise AS "amountPaise" FROM public.payment_links
           WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
          [linkRow.organization_id, linkRow.id],
        );
        const expectedPaise = Number(amtRes.rows[0]?.amountPaise ?? 0);
        if (expectedPaise > 0 && normalized.amountPaise !== expectedPaise) {
          const msg = `Paid amount ${normalized.amountPaise} paise does not match payment link amount ${expectedPaise} paise.`;
          await this.db.tenantQuery(
            linkRow.organization_id,
            `UPDATE public.payment_webhook_events
             SET status = 'failed', error_message = $1, processed_at = CURRENT_TIMESTAMP
             WHERE id = $2;`,
            [msg.slice(0, 500), eventRowId],
          );
          this.logger.warn(
            `Amount mismatch on ${provider} webhook ${normalized.eventId}: ${msg}`,
          );
          return {
            status: 'failed',
            eventId: normalized.eventId,
            linkId: linkRow.id,
          };
        }
      }
      try {
        await this.reconcileLink(
          linkRow.organization_id,
          linkRow.id,
          {
            paymentMethod: 'UPI',
            referenceNumber: normalized.referenceNumber ?? normalized.eventId,
            notes: `Auto-reconciled via ${provider} webhook (${normalized.eventId})`,
          },
          `webhook:${provider}`,
        );
        await this.db.tenantQuery(
          linkRow.organization_id,
          `UPDATE public.payment_webhook_events
           SET status = 'processed', processed_at = CURRENT_TIMESTAMP
           WHERE id = $1;`,
          [eventRowId],
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        await this.db.tenantQuery(
          linkRow.organization_id,
          `UPDATE public.payment_webhook_events
           SET status = 'failed', error_message = $1, processed_at = CURRENT_TIMESTAMP
           WHERE id = $2;`,
          [msg.slice(0, 500), eventRowId],
        );
        throw err;
      }
    } else {
      await this.db.tenantQuery(
        linkRow.organization_id,
        `UPDATE public.payment_webhook_events
         SET status = 'ignored', processed_at = CURRENT_TIMESTAMP
         WHERE id = $1;`,
        [eventRowId],
      );
    }

    return {
      status: normalized.isPaidEvent ? 'processed' : 'ignored',
      eventId: normalized.eventId,
      linkId: linkRow.id,
    };
  }
}
