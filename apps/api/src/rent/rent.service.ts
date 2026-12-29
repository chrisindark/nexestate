import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type pg from 'pg';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import {
  addDaysYmd,
  daysInMonth,
  formatYmd,
  getTodayKolkata,
  parseYmd,
  toYmdString,
} from '../common/date.util.js';
import { executePaginatedQuery } from '../common/pagination.util.js';
import {
  computeNetChargePaise,
  daysOverdue,
  deriveChargeStatus,
  deriveLeaseRentPeriods,
  isChargeOverdue,
  type BillingFrequency,
  type BillingTiming,
} from '../common/rent-calculator.util.js';
import { computeTaxBreakdown } from '../common/tax.util.js';
import type {
  BulkVoidChargesResult,
  PaginatedResult,
  RentAdjustment,
  RentCharge,
  RentChargeStatus,
  RentChargeType,
  RentPayment,
  RentPaymentAllocation,
  RentPaymentMethod,
  RentSummary,
} from '../common/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { AllocatePaymentDto } from './dto/allocate-payment.dto.js';
import { BulkVoidChargesDto } from './dto/bulk-void-charges.dto.js';
import { CreateAdjustmentDto } from './dto/create-adjustment.dto.js';
import { CreateChargeDto } from './dto/create-charge.dto.js';
import { GenerateChargesDto } from './dto/generate-charges.dto.js';
import {
  PaymentAllocationItemDto,
  RecordPaymentDto,
} from './dto/record-payment.dto.js';
import { ReversePaymentDto } from './dto/reverse-payment.dto.js';
import { VoidChargeDto } from './dto/void-charge.dto.js';

@Injectable()
export class RentService {
  constructor(
    private readonly db: DatabaseService,
    private readonly funnel: FunnelService,
    private readonly audit: AuditService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private cachedSummary<T>(
    orgId: string,
    key: string,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.RENT,
        key: `summary:${key}`,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  private asOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private asOptionalTimestamp(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    return typeof value === 'string' ? value : null;
  }

  private mapChargeRow(
    row: Record<string, unknown>,
    todayKolkata: string,
  ): RentCharge {
    const netAmountPaise = Number(row.netAmountPaise ?? 0);
    const paidAmountPaise = Number(row.paidAmountPaise ?? 0);
    const dueDate = toYmdString(row.dueDate as string | Date) ?? '';
    const gracePeriodDays = Number(row.gracePeriodDays ?? 0);
    const status = row.status as RentChargeStatus;
    const balancePaise = Math.max(0, netAmountPaise - paidAmountPaise);
    const overdue = isChargeOverdue(
      dueDate,
      gracePeriodDays,
      status,
      todayKolkata,
    );
    const overdueDays = daysOverdue(
      dueDate,
      gracePeriodDays,
      status,
      todayKolkata,
    );

    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      leaseId: String(row.leaseId),
      leaseNumber: this.asOptionalString(row.leaseNumber),
      tenantId: String(row.tenantId),
      tenantName: this.asOptionalString(row.tenantName),
      chargeNumber: String(row.chargeNumber),
      chargeType: row.chargeType as RentChargeType,
      periodStart: toYmdString(row.periodStart as string | Date) ?? '',
      periodEnd: toYmdString(row.periodEnd as string | Date) ?? '',
      dueDate,
      baseAmountPaise: Number(row.baseAmountPaise ?? 0),
      adjustmentPaise: Number(row.adjustmentPaise ?? 0),
      netAmountPaise,
      sacCode: (row.sacCode as string | null) ?? null,
      gstRateBps: Number(row.gstRateBps ?? 0),
      taxInclusive: Boolean(row.taxInclusive),
      taxablePaise: Number(row.taxablePaise ?? netAmountPaise),
      cgstPaise: Number(row.cgstPaise ?? 0),
      sgstPaise: Number(row.sgstPaise ?? 0),
      igstPaise: Number(row.igstPaise ?? 0),
      taxPaise: Number(row.taxPaise ?? 0),
      tdsRateBps: Number(row.tdsRateBps ?? 0),
      tdsPaise: Number(row.tdsPaise ?? 0),
      paidAmountPaise,
      balancePaise,
      status,
      isOverdue: overdue,
      daysOverdue: overdueDays,
      notes: (row.notes as string | null) ?? null,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapPaymentRow(row: Record<string, unknown>): RentPayment {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      tenantId: String(row.tenantId),
      tenantName: this.asOptionalString(row.tenantName),
      leaseId: (row.leaseId as string | null) ?? null,
      leaseNumber: (row.leaseNumber as string | null) ?? null,
      receiptNumber: String(row.receiptNumber),
      paymentDate: toYmdString(row.paymentDate as string | Date) ?? '',
      amountPaise: Number(row.amountPaise ?? 0),
      tdsDeductedPaise: Number(row.tdsDeductedPaise ?? 0),
      allocatedPaise: Number(row.allocatedPaise ?? 0),
      unallocatedPaise: Number(row.unallocatedPaise ?? 0),
      paymentMethod: row.paymentMethod as RentPaymentMethod,
      referenceNumber: (row.referenceNumber as string | null) ?? null,
      status: row.status as RentPayment['status'],
      reversedAt: this.asOptionalTimestamp(row.reversedAt),
      reversalReason: (row.reversalReason as string | null) ?? null,
      reversedBy: (row.reversedBy as string | null) ?? null,
      recordedBy: (row.recordedBy as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      allocations: Array.isArray(row.allocations)
        ? (row.allocations as Record<string, unknown>[]).map(
            (a): RentPaymentAllocation => ({
              id: String(a.id),
              paymentId: String(row.id),
              chargeId: String(a.chargeId),
              chargeNumber: this.asOptionalString(a.chargeNumber),
              periodStart:
                toYmdString(a.periodStart as string | Date | null) ?? undefined,
              periodEnd:
                toYmdString(a.periodEnd as string | Date | null) ?? undefined,
              amountPaise: Number(a.amountPaise),
              status: a.status as 'active' | 'reversed',
              createdAt: String(a.createdAt),
            }),
          )
        : [],
      createdAt: String(row.createdAt),
    };
  }

  private makeChargeNumber(periodStart: string, seq: number): string {
    const ym = periodStart.slice(0, 7).replace('-', '');
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `CHG-${ym}-${String(seq).padStart(4, '0')}-${suffix}`;
  }

  private makeReceiptNumber(paymentDate: string, seq: number): string {
    const ym = paymentDate.slice(0, 7).replace('-', '');
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `RCPT-${ym}-${String(seq).padStart(4, '0')}-${suffix}`;
  }

  private buildChargesWhere(
    orgId: string,
    today: string,
    filters?: {
      leaseId?: string;
      tenantId?: string;
      status?: RentChargeStatus;
      overdueOnly?: boolean;
      upcomingOnly?: boolean;
      includeVoid?: boolean;
      allowedPropertyIds?: string[];
    },
  ): { whereSql: string; params: unknown[] } {
    const where: string[] = ['rc.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.leaseId) {
      where.push(`rc.lease_id = $${idx++}`);
      params.push(filters.leaseId);
    }
    if (filters?.tenantId) {
      where.push(`rc.tenant_id = $${idx++}`);
      params.push(filters.tenantId);
    }
    if (filters?.status) {
      where.push(`rc.status = $${idx++}`);
      params.push(filters.status);
    } else if (filters?.includeVoid === false) {
      where.push(`rc.status != 'void'`);
    }
    if (filters?.overdueOnly) {
      const todayParam = `$${idx++}`;
      params.push(today);
      where.push(
        `rc.status IN ('pending', 'partially_paid') AND (rc.due_date + GREATEST(0, l.grace_period_days)) < ${todayParam}::date`,
      );
    } else if (filters?.upcomingOnly) {
      const horizon = addDaysYmd(today, 7);
      const todayParam = `$${idx++}`;
      const horizonParam = `$${idx++}`;
      params.push(today, horizon);
      where.push(
        `rc.status IN ('pending', 'partially_paid') AND (rc.due_date + GREATEST(0, l.grace_period_days)) >= ${todayParam}::date AND rc.due_date >= ${todayParam}::date AND rc.due_date <= ${horizonParam}::date`,
      );
    }
    if (filters?.allowedPropertyIds) {
      where.push(
        `EXISTS (
           SELECT 1
           FROM lease_spaces ls
           JOIN spaces sp ON sp.id = ls.space_id
           JOIN floors f ON f.id = sp.floor_id
           JOIN buildings b ON b.id = f.building_id
           WHERE ls.organization_id = rc.organization_id
             AND ls.lease_id = rc.lease_id
             AND b.property_id = ANY($${idx++}::text[])
         )`,
      );
      params.push(filters.allowedPropertyIds);
    }

    return { whereSql: where.join(' AND '), params };
  }

  async getCharges(
    orgId: string,
    filters?: {
      leaseId?: string;
      tenantId?: string;
      status?: RentChargeStatus;
      overdueOnly?: boolean;
      upcomingOnly?: boolean;
      includeVoid?: boolean;
      allowedPropertyIds?: string[];
    },
  ): Promise<RentCharge[]> {
    if (
      filters?.allowedPropertyIds &&
      filters.allowedPropertyIds.length === 0
    ) {
      return [];
    }
    const today = getTodayKolkata();
    const { whereSql, params } = this.buildChargesWhere(orgId, today, filters);

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        rc.id,
        rc.organization_id AS "organizationId",
        rc.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        l.grace_period_days AS "gracePeriodDays",
        rc.tenant_id AS "tenantId",
        t.name AS "tenantName",
        rc.charge_number AS "chargeNumber",
        rc.charge_type AS "chargeType",
        rc.period_start AS "periodStart",
        rc.period_end AS "periodEnd",
        rc.due_date AS "dueDate",
        rc.base_amount_paise AS "baseAmountPaise",
        rc.adjustment_paise AS "adjustmentPaise",
        rc.net_amount_paise AS "netAmountPaise",
        rc.sac_code AS "sacCode",
        rc.gst_rate_bps AS "gstRateBps",
        rc.tax_inclusive AS "taxInclusive",
        rc.taxable_paise AS "taxablePaise",
        rc.cgst_paise AS "cgstPaise",
        rc.sgst_paise AS "sgstPaise",
        rc.igst_paise AS "igstPaise",
        rc.tax_paise AS "taxPaise",
        rc.tds_rate_bps AS "tdsRateBps",
        rc.tds_paise AS "tdsPaise",
        rc.paid_amount_paise AS "paidAmountPaise",
        rc.status,
        rc.notes,
        rc.created_at AS "createdAt",
        rc.updated_at AS "updatedAt"
      FROM rent_charges rc
      JOIN leases l ON l.id = rc.lease_id
      JOIN tenants t ON t.id = rc.tenant_id
      WHERE ${whereSql}
      ORDER BY rc.due_date DESC, rc.period_start DESC, rc.created_at DESC;`,
      params,
    );

    return res.rows.map((r) => this.mapChargeRow(r, today));
  }

  async getChargesPaginated(
    orgId: string,
    filters: {
      leaseId?: string;
      tenantId?: string;
      status?: RentChargeStatus;
      overdueOnly?: boolean;
      upcomingOnly?: boolean;
      includeVoid?: boolean;
      allowedPropertyIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<RentCharge>> {
    const today = getTodayKolkata();
    const { whereSql, params } = this.buildChargesWhere(orgId, today, filters);

    return executePaginatedQuery<Record<string, unknown>, RentCharge>({
      db: this.db,
      orgId,
      page: filters.page,
      limit: filters.limit,
      params,
      allowedScopeIds: filters.allowedPropertyIds,
      countSql: `SELECT COUNT(*)::int AS total
       FROM rent_charges rc
       JOIN leases l ON l.id = rc.lease_id
       WHERE ${whereSql};`,
      buildItemsSql: (limitParam, offsetParam) => `SELECT
        rc.id,
        rc.organization_id AS "organizationId",
        rc.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        l.grace_period_days AS "gracePeriodDays",
        rc.tenant_id AS "tenantId",
        t.name AS "tenantName",
        rc.charge_number AS "chargeNumber",
        rc.charge_type AS "chargeType",
        rc.period_start AS "periodStart",
        rc.period_end AS "periodEnd",
        rc.due_date AS "dueDate",
        rc.base_amount_paise AS "baseAmountPaise",
        rc.adjustment_paise AS "adjustmentPaise",
        rc.net_amount_paise AS "netAmountPaise",
        rc.sac_code AS "sacCode",
        rc.gst_rate_bps AS "gstRateBps",
        rc.tax_inclusive AS "taxInclusive",
        rc.taxable_paise AS "taxablePaise",
        rc.cgst_paise AS "cgstPaise",
        rc.sgst_paise AS "sgstPaise",
        rc.igst_paise AS "igstPaise",
        rc.tax_paise AS "taxPaise",
        rc.tds_rate_bps AS "tdsRateBps",
        rc.tds_paise AS "tdsPaise",
        rc.paid_amount_paise AS "paidAmountPaise",
        rc.status,
        rc.notes,
        rc.created_at AS "createdAt",
        rc.updated_at AS "updatedAt"
      FROM rent_charges rc
      JOIN leases l ON l.id = rc.lease_id
      JOIN tenants t ON t.id = rc.tenant_id
      WHERE ${whereSql}
      ORDER BY rc.due_date DESC, rc.period_start DESC, rc.created_at DESC
      LIMIT ${limitParam} OFFSET ${offsetParam};`,
      mapRow: (r) => this.mapChargeRow(r, today),
    });
  }

  async getChargeById(orgId: string, id: string): Promise<RentCharge> {
    const today = getTodayKolkata();
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        rc.id,
        rc.organization_id AS "organizationId",
        rc.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        l.grace_period_days AS "gracePeriodDays",
        rc.tenant_id AS "tenantId",
        t.name AS "tenantName",
        rc.charge_number AS "chargeNumber",
        rc.charge_type AS "chargeType",
        rc.period_start AS "periodStart",
        rc.period_end AS "periodEnd",
        rc.due_date AS "dueDate",
        rc.base_amount_paise AS "baseAmountPaise",
        rc.adjustment_paise AS "adjustmentPaise",
        rc.net_amount_paise AS "netAmountPaise",
        rc.sac_code AS "sacCode",
        rc.gst_rate_bps AS "gstRateBps",
        rc.tax_inclusive AS "taxInclusive",
        rc.taxable_paise AS "taxablePaise",
        rc.cgst_paise AS "cgstPaise",
        rc.sgst_paise AS "sgstPaise",
        rc.igst_paise AS "igstPaise",
        rc.tax_paise AS "taxPaise",
        rc.tds_rate_bps AS "tdsRateBps",
        rc.tds_paise AS "tdsPaise",
        rc.paid_amount_paise AS "paidAmountPaise",
        rc.status,
        rc.notes,
        rc.created_at AS "createdAt",
        rc.updated_at AS "updatedAt"
      FROM rent_charges rc
      JOIN leases l ON l.id = rc.lease_id
      JOIN tenants t ON t.id = rc.tenant_id
      WHERE rc.organization_id = $1 AND rc.id = $2;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Rent charge with ID '${id}' not found`);
    }

    const charge = this.mapChargeRow(res.rows[0], today);
    const adjRes = await this.db.tenantQuery(
      orgId,
      `SELECT
        id,
        charge_id AS "chargeId",
        adjustment_type AS "adjustmentType",
        amount_paise AS "amountPaise",
        reason,
        created_by AS "createdBy",
        created_at AS "createdAt"
      FROM rent_adjustments
      WHERE organization_id = $1 AND charge_id = $2
      ORDER BY created_at DESC;`,
      [orgId, id],
    );

    charge.adjustments = adjRes.rows.map((a): RentAdjustment => ({
      id: String(a.id),
      chargeId: String(a.chargeId),
      adjustmentType: a.adjustmentType as RentAdjustment['adjustmentType'],
      amountPaise: Number(a.amountPaise),
      reason: String(a.reason),
      createdBy: (a.createdBy as string | null) ?? null,
      createdAt: String(a.createdAt),
    }));

    return charge;
  }

  async generateRentCharges(
    orgId: string,
    dto: GenerateChargesDto,
  ): Promise<{ createdCount: number; charges: RentCharge[] }> {
    const today = getTodayKolkata();
    const todayParts = parseYmd(today);
    const defaultUpToDate = formatYmd(
      todayParts.year,
      todayParts.month,
      daysInMonth(todayParts.year, todayParts.month),
    );
    const upToDate = dto.upToDate ?? defaultUpToDate;
    const createdIds: string[] = [];

    await this.db.tenantTransaction(orgId, async (client) => {
      const orgTaxRes = await client.query<{
        tax_registration_number: string | null;
        tax_state_name: string | null;
      }>(
        `SELECT tax_registration_number, tax_state_name
         FROM public.organizations WHERE id = $1 LIMIT 1;`,
        [orgId],
      );
      const supplierTaxId = orgTaxRes.rows[0]?.tax_registration_number ?? null;
      const supplierState = orgTaxRes.rows[0]?.tax_state_name ?? null;

      const leaseQuery = dto.leaseId
        ? `SELECT l.id, l.tenant_id, l.start_date, l.end_date, l.monthly_rent_paise, l.billing_frequency, l.due_day, l.billing_timing,
                  l.sac_code, l.gst_rate_bps, l.tax_inclusive, l.tds_rate_bps,
                  t.tax_id AS tenant_tax_id, t.tax_state_name AS tenant_tax_state
           FROM leases l
           JOIN tenants t ON t.id = l.tenant_id
           WHERE l.organization_id = $1 AND l.id = $2 AND l.status = 'active';`
        : `SELECT l.id, l.tenant_id, l.start_date, l.end_date, l.monthly_rent_paise, l.billing_frequency, l.due_day, l.billing_timing,
                  l.sac_code, l.gst_rate_bps, l.tax_inclusive, l.tds_rate_bps,
                  t.tax_id AS tenant_tax_id, t.tax_state_name AS tenant_tax_state
           FROM leases l
           JOIN tenants t ON t.id = l.tenant_id
           WHERE l.organization_id = $1 AND l.status = 'active';`;

      const leaseRes = await client.query(
        leaseQuery,
        dto.leaseId ? [orgId, dto.leaseId] : [orgId],
      );

      if (dto.leaseId && leaseRes.rows.length === 0) {
        throw new NotFoundException(
          `Active lease with ID '${dto.leaseId}' not found`,
        );
      }

      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM rent_charges WHERE organization_id = $1;`,
        [orgId],
      );
      let seq = (countRes.rows[0]?.cnt ?? 0) + 1;

      for (const lease of leaseRes.rows) {
        const startDate = toYmdString(lease.start_date as string | Date) ?? '';
        const endDate = toYmdString(lease.end_date as string | Date | null);
        const monthlyRentPaise = Number(lease.monthly_rent_paise);
        const billingFrequency = lease.billing_frequency as BillingFrequency;
        const dueDay = Number(lease.due_day);
        const billingTiming =
          (lease.billing_timing as BillingTiming) ?? 'prepaid';

        const termHistoryRes = await client.query<{
          effective_from: string | Date;
          effective_to: string | Date | null;
          monthly_rent_paise: string | number;
          billing_frequency: BillingFrequency;
          due_day: number;
          billing_timing: BillingTiming;
        }>(
          `SELECT effective_from, effective_to, monthly_rent_paise, billing_frequency, due_day, billing_timing
           FROM lease_term_history
           WHERE organization_id = $1 AND lease_id = $2
           ORDER BY effective_from ASC, created_at ASC;`,
          [orgId, lease.id],
        );

        const termHistory = termHistoryRes.rows.map((h) => ({
          effectiveFrom: toYmdString(h.effective_from) ?? startDate,
          effectiveTo: toYmdString(h.effective_to),
          monthlyRentPaise: Number(h.monthly_rent_paise),
          billingFrequency: h.billing_frequency,
          dueDay: Number(h.due_day),
          billingTiming: h.billing_timing ?? 'prepaid',
        }));

        const periods = deriveLeaseRentPeriods({
          startDate,
          endDate,
          monthlyRentPaise,
          billingFrequency,
          dueDay,
          billingTiming,
          upToDate,
          termHistory,
        });

        for (const p of periods) {
          const existingRes = await client.query(
            `SELECT id FROM rent_charges
             WHERE organization_id = $1
               AND lease_id = $2
               AND period_start = $3
               AND period_end = $4
               AND charge_type IN ('rent', 'prorated_rent')
               AND status != 'void'
             LIMIT 1;`,
            [orgId, lease.id, p.periodStart, p.periodEnd],
          );

          if (existingRes.rows.length > 0) {
            continue;
          }

          const chargeId = `chg-${crypto.randomUUID().slice(0, 12)}`;
          const chargeNumber = this.makeChargeNumber(p.periodStart, seq++);
          const sacCode = (lease.sac_code as string | null) ?? null;
          const gstRateBps = Number(lease.gst_rate_bps ?? 0);
          const taxInclusive = Boolean(lease.tax_inclusive);
          const tdsRateBps = Number(lease.tds_rate_bps ?? 0);
          const tax = computeTaxBreakdown({
            amountPaise: p.baseAmountPaise,
            gstRateBps,
            taxInclusive,
            tdsRateBps,
            supplierState,
            supplierTaxId,
            recipientState: (lease.tenant_tax_state as string | null) ?? null,
            recipientTaxId: (lease.tenant_tax_id as string | null) ?? null,
          });
          const initialStatus: RentChargeStatus =
            tax.totalPaise === 0 ? 'paid' : 'pending';

          await client.query(
            `INSERT INTO rent_charges (
              id, organization_id, lease_id, tenant_id, charge_number, charge_type,
              period_start, period_end, due_date,
              base_amount_paise, adjustment_paise, net_amount_paise,
              sac_code, gst_rate_bps, tax_inclusive,
              taxable_paise, cgst_paise, sgst_paise, igst_paise, tax_paise,
              tds_rate_bps, tds_paise,
              paid_amount_paise, status
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, 0, $22);`,
            [
              chargeId,
              orgId,
              lease.id,
              lease.tenant_id,
              chargeNumber,
              p.chargeType,
              p.periodStart,
              p.periodEnd,
              p.dueDate,
              p.baseAmountPaise,
              tax.totalPaise,
              sacCode,
              gstRateBps,
              taxInclusive,
              tax.taxablePaise,
              tax.cgstPaise,
              tax.sgstPaise,
              tax.igstPaise,
              tax.taxPaise,
              tdsRateBps,
              tax.tdsPaise,
              initialStatus,
            ],
          );
          createdIds.push(chargeId);
        }
      }
    });

    if (createdIds.length === 0) {
      return { createdCount: 0, charges: [] };
    }

    const allCharges = await this.getCharges(
      orgId,
      dto.leaseId ? { leaseId: dto.leaseId } : undefined,
    );
    const createdSet = new Set(createdIds);
    return {
      createdCount: createdIds.length,
      charges: allCharges.filter((c) => createdSet.has(c.id)),
    };
  }

  async createManualCharge(
    orgId: string,
    dto: CreateChargeDto,
    actorId?: string,
  ): Promise<RentCharge> {
    if (dto.periodEnd < dto.periodStart) {
      throw new BadRequestException(
        'periodEnd cannot be earlier than periodStart.',
      );
    }

    const chargeId = `chg-${crypto.randomUUID().slice(0, 12)}`;

    await this.db.tenantTransaction(orgId, async (client) => {
      const orgTaxRes = await client.query<{
        tax_registration_number: string | null;
        tax_state_name: string | null;
      }>(
        `SELECT tax_registration_number, tax_state_name
         FROM public.organizations WHERE id = $1 LIMIT 1;`,
        [orgId],
      );

      const leaseRes = await client.query<{
        id: string;
        tenant_id: string;
        status: string;
        sac_code: string | null;
        gst_rate_bps: number | null;
        tax_inclusive: boolean | null;
        tds_rate_bps: number | null;
        tenant_tax_id: string | null;
        tenant_tax_state: string | null;
      }>(
        `SELECT l.id, l.tenant_id, l.status,
                l.sac_code, l.gst_rate_bps, l.tax_inclusive, l.tds_rate_bps,
                t.tax_id AS tenant_tax_id, t.tax_state_name AS tenant_tax_state
         FROM leases l
         JOIN tenants t ON t.id = l.tenant_id
         WHERE l.organization_id = $1 AND l.id = $2;`,
        [orgId, dto.leaseId],
      );
      if (leaseRes.rows.length === 0) {
        throw new NotFoundException(`Lease with ID '${dto.leaseId}' not found`);
      }
      if (leaseRes.rows[0].status === 'void') {
        throw new ConflictException('Cannot add a charge to a voided lease.');
      }

      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM rent_charges WHERE organization_id = $1;`,
        [orgId],
      );
      const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
      const chargeNumber = this.makeChargeNumber(dto.periodStart, seq);
      const leaseRow = leaseRes.rows[0];
      const inheritLeaseTax =
        dto.chargeType === 'rent' || dto.chargeType === 'prorated_rent';
      const sacCode =
        dto.sacCode !== undefined
          ? dto.sacCode?.trim().toUpperCase() || null
          : inheritLeaseTax
            ? leaseRow.sac_code
            : null;
      const gstRateBps =
        dto.gstRateBps ??
        (inheritLeaseTax ? Number(leaseRow.gst_rate_bps ?? 0) : 0);
      const taxInclusive =
        dto.taxInclusive ??
        (inheritLeaseTax ? Boolean(leaseRow.tax_inclusive) : false);
      const tdsRateBps =
        dto.tdsRateBps ??
        (inheritLeaseTax ? Number(leaseRow.tds_rate_bps ?? 0) : 0);
      const tax = computeTaxBreakdown({
        amountPaise: dto.baseAmountPaise,
        gstRateBps,
        taxInclusive,
        tdsRateBps,
        supplierState: orgTaxRes.rows[0]?.tax_state_name ?? null,
        supplierTaxId: orgTaxRes.rows[0]?.tax_registration_number ?? null,
        recipientState: leaseRow.tenant_tax_state ?? null,
        recipientTaxId: leaseRow.tenant_tax_id ?? null,
      });

      await client.query(
        `INSERT INTO rent_charges (
          id, organization_id, lease_id, tenant_id, charge_number, charge_type,
          period_start, period_end, due_date,
          base_amount_paise, adjustment_paise, net_amount_paise,
          sac_code, gst_rate_bps, tax_inclusive,
          taxable_paise, cgst_paise, sgst_paise, igst_paise, tax_paise,
          tds_rate_bps, tds_paise,
          paid_amount_paise, status, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, 0, 'pending', $22);`,
        [
          chargeId,
          orgId,
          dto.leaseId,
          leaseRow.tenant_id,
          chargeNumber,
          dto.chargeType,
          dto.periodStart,
          dto.periodEnd,
          dto.dueDate,
          dto.baseAmountPaise,
          tax.totalPaise,
          sacCode,
          gstRateBps,
          taxInclusive,
          tax.taxablePaise,
          tax.cgstPaise,
          tax.sgstPaise,
          tax.igstPaise,
          tax.taxPaise,
          tdsRateBps,
          tax.tdsPaise,
          dto.notes?.trim() || null,
        ],
      );

      await this.audit.record({
        client,
        category: 'tenancy',
        action: 'rent.charge_created',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'rent_charge',
        resourceId: chargeId,
        metadata: {
          leaseId: dto.leaseId,
          tenantId: leaseRes.rows[0].tenant_id,
          chargeNumber,
          chargeType: dto.chargeType,
          baseAmountPaise: dto.baseAmountPaise,
          dueDate: dto.dueDate,
        },
      });
    });

    return this.getChargeById(orgId, chargeId);
  }

  async addAdjustment(
    orgId: string,
    chargeId: string,
    dto: CreateAdjustmentDto,
    actorId?: string,
  ): Promise<RentCharge> {
    if (dto.amountPaise === 0) {
      throw new BadRequestException('Adjustment amountPaise cannot be 0.');
    }
    if (
      (dto.adjustmentType === 'waiver' || dto.adjustmentType === 'discount') &&
      dto.amountPaise > 0
    ) {
      throw new BadRequestException(
        `${dto.adjustmentType} amountPaise must be negative.`,
      );
    }
    if (dto.adjustmentType === 'late_fee' && dto.amountPaise < 0) {
      throw new BadRequestException(
        'late_fee adjustment amountPaise must be positive.',
      );
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      const chargeRes = await client.query(
        `SELECT rc.id, rc.base_amount_paise, rc.adjustment_paise, rc.paid_amount_paise, rc.status,
                rc.gst_rate_bps, rc.tax_inclusive, rc.tds_rate_bps,
                t.tax_id AS tenant_tax_id, t.tax_state_name AS tenant_tax_state
         FROM rent_charges rc
         LEFT JOIN tenants t ON t.id = rc.tenant_id
         WHERE rc.organization_id = $1 AND rc.id = $2
         FOR UPDATE OF rc;`,
        [orgId, chargeId],
      );

      if (chargeRes.rows.length === 0) {
        throw new NotFoundException(
          `Rent charge with ID '${chargeId}' not found`,
        );
      }

      const row = chargeRes.rows[0];
      const currentStatus = row.status as RentChargeStatus;
      if (currentStatus === 'void') {
        throw new ConflictException('Cannot adjust a void rent charge.');
      }

      const baseAmount = Number(row.base_amount_paise);
      const currentAdjustment = Number(row.adjustment_paise);
      const paidAmount = Number(row.paid_amount_paise);
      const gstRateBps = Number(row.gst_rate_bps ?? 0);
      const taxInclusive = Boolean(row.tax_inclusive);
      const tdsRateBps = Number(row.tds_rate_bps ?? 0);

      const nextAdjustment = currentAdjustment + dto.amountPaise;
      if (baseAmount + nextAdjustment < 0) {
        throw new BadRequestException(
          'Adjustment would reduce net charge amount below ₹0.00.',
        );
      }

      const adjustedBase = computeNetChargePaise(baseAmount, nextAdjustment);
      let nextNet = adjustedBase;
      let nextTaxable = adjustedBase;
      let nextCgst = 0;
      let nextSgst = 0;
      let nextIgst = 0;
      let nextTax = 0;
      let nextTds = 0;

      if (gstRateBps > 0 || tdsRateBps > 0) {
        const orgTaxRes = await client.query<{
          tax_registration_number: string | null;
          tax_state_name: string | null;
        }>(
          `SELECT tax_registration_number, tax_state_name
           FROM public.organizations WHERE id = $1 LIMIT 1;`,
          [orgId],
        );
        const tax = computeTaxBreakdown({
          amountPaise: adjustedBase,
          gstRateBps,
          taxInclusive,
          tdsRateBps,
          supplierState: orgTaxRes.rows[0]?.tax_state_name ?? null,
          supplierTaxId: orgTaxRes.rows[0]?.tax_registration_number ?? null,
          recipientState: (row.tenant_tax_state as string | null) ?? null,
          recipientTaxId: (row.tenant_tax_id as string | null) ?? null,
        });
        nextNet = tax.totalPaise;
        nextTaxable = tax.taxablePaise;
        nextCgst = tax.cgstPaise;
        nextSgst = tax.sgstPaise;
        nextIgst = tax.igstPaise;
        nextTax = tax.taxPaise;
        nextTds = tax.tdsPaise;
      }

      if (nextNet < paidAmount) {
        throw new ConflictException(
          `Adjustment would make net amount (${nextNet} paise) lower than already paid amount (${paidAmount} paise). Reverse excess payment first.`,
        );
      }

      const nextStatus: RentChargeStatus =
        nextNet === 0 && paidAmount === 0
          ? 'waived'
          : deriveChargeStatus(nextNet, paidAmount, currentStatus);

      await client.query(
        `INSERT INTO rent_adjustments (
          id, organization_id, charge_id, adjustment_type, amount_paise, reason, created_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7);`,
        [
          `adj-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          chargeId,
          dto.adjustmentType,
          dto.amountPaise,
          dto.reason.trim(),
          actorId ?? null,
        ],
      );

      await client.query(
        `UPDATE rent_charges
         SET
           adjustment_paise = $1,
           net_amount_paise = $2,
           taxable_paise = $3,
           cgst_paise = $4,
           sgst_paise = $5,
           igst_paise = $6,
           tax_paise = $7,
           tds_paise = $8,
           status = $9,
           updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $10 AND id = $11;`,
        [
          nextAdjustment,
          nextNet,
          nextTaxable,
          nextCgst,
          nextSgst,
          nextIgst,
          nextTax,
          nextTds,
          nextStatus,
          orgId,
          chargeId,
        ],
      );

      await this.audit.record({
        client,
        category: 'tenancy',
        action: 'rent.charge_adjusted',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'rent_charge',
        resourceId: chargeId,
        metadata: {
          adjustmentType: dto.adjustmentType,
          amountPaise: dto.amountPaise,
          reason: dto.reason.trim(),
          nextAdjustmentPaise: nextAdjustment,
          nextNetPaise: nextNet,
          nextStatus,
        },
      });
    });

    return this.getChargeById(orgId, chargeId);
  }

  async voidCharge(
    orgId: string,
    chargeId: string,
    dto: VoidChargeDto,
    actorId?: string,
  ): Promise<RentCharge> {
    const reason = dto.reason.trim();

    await this.db.tenantTransaction(orgId, async (client) => {
      const chargeRes = await client.query<{
        id: string;
        status: string;
        paid_amount_paise: string | number;
        notes: string | null;
      }>(
        `SELECT id, status, paid_amount_paise, notes
         FROM rent_charges
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, chargeId],
      );

      if (chargeRes.rows.length === 0) {
        throw new NotFoundException(
          `Rent charge with ID '${chargeId}' not found`,
        );
      }

      const row = chargeRes.rows[0];
      if (row.status === 'void') {
        throw new ConflictException('Rent charge is already void.');
      }
      if (Number(row.paid_amount_paise) > 0) {
        throw new ConflictException(
          'Cannot void a rent charge that has payments applied. Reverse the payment receipt(s) first.',
        );
      }

      const allocRes = await client.query(
        `SELECT 1 FROM rent_payment_allocations
         WHERE organization_id = $1 AND charge_id = $2 AND status = 'active'
         LIMIT 1;`,
        [orgId, chargeId],
      );
      if (allocRes.rows.length > 0) {
        throw new ConflictException(
          'Cannot void a rent charge that still has active payment allocations.',
        );
      }

      const voidNote = `[Voided: ${reason}]`;
      const nextNotes = row.notes?.trim()
        ? `${row.notes.trim()}\n${voidNote}`
        : voidNote;

      await client.query(
        `UPDATE rent_charges
         SET status = 'void', notes = $1, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
        [nextNotes, orgId, chargeId],
      );

      await this.audit.record({
        client,
        category: 'tenancy',
        action: 'rent.charge_voided',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'rent_charge',
        resourceId: chargeId,
        metadata: { reason, previousStatus: row.status },
      });
    });

    return this.getChargeById(orgId, chargeId);
  }

  async bulkVoidCharges(
    orgId: string,
    dto: BulkVoidChargesDto,
    actorId?: string,
  ): Promise<BulkVoidChargesResult> {
    const uniqueIds = Array.from(new Set(dto.chargeIds));
    const reason = dto.reason.trim();
    const voidNote = `[Voided: ${reason}]`;

    await this.db.tenantTransaction(orgId, async (client) => {
      const chargeRes = await client.query<{
        id: string;
        charge_number: string;
        status: string;
        paid_amount_paise: string | number;
      }>(
        `SELECT id, charge_number, status, paid_amount_paise
         FROM rent_charges
         WHERE organization_id = $1 AND id = ANY($2::varchar[])
         ORDER BY id ASC
         FOR UPDATE;`,
        [orgId, uniqueIds],
      );

      if (chargeRes.rows.length !== uniqueIds.length) {
        throw new NotFoundException(
          'One or more selected rent charges were not found.',
        );
      }

      for (const row of chargeRes.rows) {
        if (row.status === 'void') {
          throw new ConflictException(
            `Rent charge '${row.charge_number}' is already void.`,
          );
        }
        if (Number(row.paid_amount_paise) > 0) {
          throw new ConflictException(
            `Cannot void '${row.charge_number}' because it has payments applied. Reverse the payment receipt(s) first.`,
          );
        }
      }

      const allocRes = await client.query<{ charge_id: string }>(
        `SELECT DISTINCT charge_id
         FROM rent_payment_allocations
         WHERE organization_id = $1
           AND charge_id = ANY($2::varchar[])
           AND status = 'active'
         LIMIT 1;`,
        [orgId, uniqueIds],
      );
      if (allocRes.rows.length > 0) {
        throw new ConflictException(
          'Cannot void charges that still have active payment allocations.',
        );
      }

      await client.query(
        `UPDATE rent_charges
         SET
           status = 'void',
           notes = CASE
             WHEN notes IS NULL OR BTRIM(notes) = '' THEN $1
             ELSE BTRIM(notes) || E'\n' || $1
           END,
           updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = ANY($3::varchar[]);`,
        [voidNote, orgId, uniqueIds],
      );

      await this.audit.record({
        client,
        category: 'tenancy',
        action: 'rent.charges_bulk_voided',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'rent_charge',
        metadata: {
          chargeIds: uniqueIds,
          voidedCount: uniqueIds.length,
          reason,
        },
      });
    });

    const today = getTodayKolkata();
    const updatedRes = await this.db.tenantQuery(
      orgId,
      `SELECT
        rc.id,
        rc.organization_id AS "organizationId",
        rc.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        l.grace_period_days AS "gracePeriodDays",
        rc.tenant_id AS "tenantId",
        t.name AS "tenantName",
        rc.charge_number AS "chargeNumber",
        rc.charge_type AS "chargeType",
        rc.period_start AS "periodStart",
        rc.period_end AS "periodEnd",
        rc.due_date AS "dueDate",
        rc.base_amount_paise AS "baseAmountPaise",
        rc.adjustment_paise AS "adjustmentPaise",
        rc.net_amount_paise AS "netAmountPaise",
        rc.sac_code AS "sacCode",
        rc.gst_rate_bps AS "gstRateBps",
        rc.tax_inclusive AS "taxInclusive",
        rc.taxable_paise AS "taxablePaise",
        rc.cgst_paise AS "cgstPaise",
        rc.sgst_paise AS "sgstPaise",
        rc.igst_paise AS "igstPaise",
        rc.tax_paise AS "taxPaise",
        rc.tds_rate_bps AS "tdsRateBps",
        rc.tds_paise AS "tdsPaise",
        rc.paid_amount_paise AS "paidAmountPaise",
        rc.status,
        rc.notes,
        rc.created_at AS "createdAt",
        rc.updated_at AS "updatedAt"
      FROM rent_charges rc
      JOIN leases l ON l.id = rc.lease_id
      JOIN tenants t ON t.id = rc.tenant_id
      WHERE rc.organization_id = $1 AND rc.id = ANY($2::varchar[])
      ORDER BY rc.due_date ASC, rc.period_start ASC, rc.created_at ASC;`,
      [orgId, uniqueIds],
    );

    return {
      voidedCount: uniqueIds.length,
      charges: updatedRes.rows.map((r) => this.mapChargeRow(r, today)),
    };
  }

  private async applyAllocationsInTx(
    client: pg.PoolClient,
    orgId: string,
    paymentId: string,
    tenantId: string,
    leaseId: string | null,
    availableAmountPaise: number,
    explicitAllocations?: PaymentAllocationItemDto[],
    autoAllocate?: boolean,
  ): Promise<{ newlyAllocatedPaise: number }> {
    let newlyAllocatedPaise = 0;

    if (explicitAllocations && explicitAllocations.length > 0) {
      let requestedTotal = 0;
      for (const item of explicitAllocations) {
        requestedTotal += item.amountPaise;
      }
      if (requestedTotal > availableAmountPaise) {
        throw new BadRequestException(
          `Total allocation (${requestedTotal} paise) exceeds available payment amount (${availableAmountPaise} paise).`,
        );
      }

      for (const item of explicitAllocations) {
        const chRes = await client.query(
          `SELECT id, tenant_id, net_amount_paise, paid_amount_paise, status
           FROM rent_charges
           WHERE organization_id = $1 AND id = $2
           FOR UPDATE;`,
          [orgId, item.chargeId],
        );
        if (chRes.rows.length === 0) {
          throw new NotFoundException(
            `Rent charge '${item.chargeId}' not found.`,
          );
        }
        const ch = chRes.rows[0];
        if (ch.tenant_id !== tenantId) {
          throw new BadRequestException(
            `Charge '${item.chargeId}' does not belong to tenant '${tenantId}'.`,
          );
        }
        if (
          ch.status === 'void' ||
          ch.status === 'waived' ||
          ch.status === 'paid'
        ) {
          throw new ConflictException(
            `Charge '${item.chargeId}' is already ${ch.status}.`,
          );
        }

        const net = Number(ch.net_amount_paise);
        const paid = Number(ch.paid_amount_paise);
        const remaining = net - paid;
        if (item.amountPaise > remaining) {
          throw new BadRequestException(
            `Allocation (${item.amountPaise} paise) exceeds remaining balance (${remaining} paise) on charge '${item.chargeId}'.`,
          );
        }

        const nextPaid = paid + item.amountPaise;
        const nextStatus = deriveChargeStatus(
          net,
          nextPaid,
          ch.status as RentChargeStatus,
        );

        await client.query(
          `INSERT INTO rent_payment_allocations (
            id, organization_id, payment_id, charge_id, amount_paise, status
          )
          VALUES ($1, $2, $3, $4, $5, 'active');`,
          [
            `pal-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            paymentId,
            item.chargeId,
            item.amountPaise,
          ],
        );

        await client.query(
          `UPDATE rent_charges
           SET paid_amount_paise = $1, status = $2, updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4;`,
          [nextPaid, nextStatus, orgId, item.chargeId],
        );

        newlyAllocatedPaise += item.amountPaise;
      }

      return { newlyAllocatedPaise };
    }

    if (autoAllocate) {
      const openWhere = leaseId
        ? `organization_id = $1 AND tenant_id = $2 AND lease_id = $3 AND status IN ('pending', 'partially_paid')`
        : `organization_id = $1 AND tenant_id = $2 AND status IN ('pending', 'partially_paid')`;
      const openParams = leaseId
        ? [orgId, tenantId, leaseId]
        : [orgId, tenantId];

      const openCharges = await client.query(
        `SELECT id, net_amount_paise, paid_amount_paise, status
         FROM rent_charges
         WHERE ${openWhere}
         ORDER BY due_date ASC, period_start ASC, created_at ASC
         FOR UPDATE;`,
        openParams,
      );

      let remainingPayment = availableAmountPaise;
      for (const ch of openCharges.rows) {
        if (remainingPayment <= 0) break;
        const net = Number(ch.net_amount_paise);
        const paid = Number(ch.paid_amount_paise);
        const balance = net - paid;
        if (balance <= 0) continue;

        const allocAmount = Math.min(remainingPayment, balance);
        const nextPaid = paid + allocAmount;
        const nextStatus = deriveChargeStatus(
          net,
          nextPaid,
          ch.status as RentChargeStatus,
        );

        await client.query(
          `INSERT INTO rent_payment_allocations (
            id, organization_id, payment_id, charge_id, amount_paise, status
          )
          VALUES ($1, $2, $3, $4, $5, 'active');`,
          [
            `pal-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            paymentId,
            ch.id,
            allocAmount,
          ],
        );

        await client.query(
          `UPDATE rent_charges
           SET paid_amount_paise = $1, status = $2, updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4;`,
          [nextPaid, nextStatus, orgId, ch.id],
        );

        newlyAllocatedPaise += allocAmount;
        remainingPayment -= allocAmount;
      }
    }

    return { newlyAllocatedPaise };
  }

  private buildPaymentsWhere(
    orgId: string,
    filters?: {
      leaseId?: string;
      tenantId?: string;
      status?: 'posted' | 'reversed';
      allowedPropertyIds?: string[];
    },
  ): { whereSql: string; params: unknown[] } {
    const where: string[] = ['rp.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.leaseId) {
      where.push(`rp.lease_id = $${idx++}`);
      params.push(filters.leaseId);
    }
    if (filters?.tenantId) {
      where.push(`rp.tenant_id = $${idx++}`);
      params.push(filters.tenantId);
    }
    if (filters?.status) {
      where.push(`rp.status = $${idx++}`);
      params.push(filters.status);
    }
    if (filters?.allowedPropertyIds) {
      where.push(
        `EXISTS (
           SELECT 1
           FROM lease_spaces ls
           JOIN spaces sp ON sp.id = ls.space_id
           JOIN floors f ON f.id = sp.floor_id
           JOIN buildings b ON b.id = f.building_id
           WHERE ls.organization_id = rp.organization_id
             AND ls.lease_id = rp.lease_id
             AND b.property_id = ANY($${idx++}::text[])
         )`,
      );
      params.push(filters.allowedPropertyIds);
    }

    return { whereSql: where.join(' AND '), params };
  }

  async getPayments(
    orgId: string,
    filters?: {
      leaseId?: string;
      tenantId?: string;
      status?: 'posted' | 'reversed';
      allowedPropertyIds?: string[];
    },
  ): Promise<RentPayment[]> {
    if (
      filters?.allowedPropertyIds &&
      filters.allowedPropertyIds.length === 0
    ) {
      return [];
    }
    const { whereSql, params } = this.buildPaymentsWhere(orgId, filters);

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        rp.id,
        rp.organization_id AS "organizationId",
        rp.tenant_id AS "tenantId",
        t.name AS "tenantName",
        rp.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        rp.receipt_number AS "receiptNumber",
        rp.payment_date AS "paymentDate",
        rp.amount_paise AS "amountPaise",
        rp.tds_deducted_paise AS "tdsDeductedPaise",
        rp.allocated_paise AS "allocatedPaise",
        rp.unallocated_paise AS "unallocatedPaise",
        rp.payment_method AS "paymentMethod",
        rp.reference_number AS "referenceNumber",
        rp.status,
        rp.reversed_at AS "reversedAt",
        rp.reversal_reason AS "reversalReason",
        rp.reversed_by AS "reversedBy",
        rp.recorded_by AS "recordedBy",
        rp.notes,
        rp.created_at AS "createdAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', rpa.id,
              'chargeId', rpa.charge_id,
              'chargeNumber', rc.charge_number,
              'periodStart', rc.period_start,
              'periodEnd', rc.period_end,
              'amountPaise', rpa.amount_paise,
              'status', rpa.status,
              'createdAt', rpa.created_at
            )
          ) FILTER (WHERE rpa.id IS NOT NULL),
          '[]'::json
        ) AS allocations
      FROM rent_payments rp
      JOIN tenants t ON t.id = rp.tenant_id
      LEFT JOIN leases l ON l.id = rp.lease_id
      LEFT JOIN rent_payment_allocations rpa ON rpa.payment_id = rp.id
      LEFT JOIN rent_charges rc ON rc.id = rpa.charge_id
      WHERE ${whereSql}
      GROUP BY rp.id, t.id, l.id
      ORDER BY rp.payment_date DESC, rp.created_at DESC;`,
      params,
    );

    return res.rows.map((r) => this.mapPaymentRow(r));
  }

  async getPaymentsPaginated(
    orgId: string,
    filters: {
      leaseId?: string;
      tenantId?: string;
      status?: 'posted' | 'reversed';
      allowedPropertyIds?: string[];
      page: number;
      limit: number;
    },
  ): Promise<PaginatedResult<RentPayment>> {
    const { whereSql, params } = this.buildPaymentsWhere(orgId, filters);

    return executePaginatedQuery<Record<string, unknown>, RentPayment>({
      db: this.db,
      orgId,
      page: filters.page,
      limit: filters.limit,
      params,
      allowedScopeIds: filters.allowedPropertyIds,
      countSql: `SELECT COUNT(*)::int AS total
       FROM rent_payments rp
       WHERE ${whereSql};`,
      buildItemsSql: (limitParam, offsetParam) => `SELECT
        rp.id,
        rp.organization_id AS "organizationId",
        rp.tenant_id AS "tenantId",
        t.name AS "tenantName",
        rp.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        rp.receipt_number AS "receiptNumber",
        rp.payment_date AS "paymentDate",
        rp.amount_paise AS "amountPaise",
        rp.tds_deducted_paise AS "tdsDeductedPaise",
        rp.allocated_paise AS "allocatedPaise",
        rp.unallocated_paise AS "unallocatedPaise",
        rp.payment_method AS "paymentMethod",
        rp.reference_number AS "referenceNumber",
        rp.status,
        rp.reversed_at AS "reversedAt",
        rp.reversal_reason AS "reversalReason",
        rp.reversed_by AS "reversedBy",
        rp.recorded_by AS "recordedBy",
        rp.notes,
        rp.created_at AS "createdAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', rpa.id,
              'chargeId', rpa.charge_id,
              'chargeNumber', rc.charge_number,
              'periodStart', rc.period_start,
              'periodEnd', rc.period_end,
              'amountPaise', rpa.amount_paise,
              'status', rpa.status,
              'createdAt', rpa.created_at
            )
          ) FILTER (WHERE rpa.id IS NOT NULL),
          '[]'::json
        ) AS allocations
      FROM rent_payments rp
      JOIN tenants t ON t.id = rp.tenant_id
      LEFT JOIN leases l ON l.id = rp.lease_id
      LEFT JOIN rent_payment_allocations rpa ON rpa.payment_id = rp.id
      LEFT JOIN rent_charges rc ON rc.id = rpa.charge_id
      WHERE ${whereSql}
      GROUP BY rp.id, t.id, l.id
      ORDER BY rp.payment_date DESC, rp.created_at DESC
      LIMIT ${limitParam} OFFSET ${offsetParam};`,
      mapRow: (r) => this.mapPaymentRow(r),
    });
  }

  async getPaymentById(orgId: string, id: string): Promise<RentPayment> {
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        rp.id,
        rp.organization_id AS "organizationId",
        rp.tenant_id AS "tenantId",
        t.name AS "tenantName",
        rp.lease_id AS "leaseId",
        l.lease_number AS "leaseNumber",
        rp.receipt_number AS "receiptNumber",
        rp.payment_date AS "paymentDate",
        rp.amount_paise AS "amountPaise",
        rp.tds_deducted_paise AS "tdsDeductedPaise",
        rp.allocated_paise AS "allocatedPaise",
        rp.unallocated_paise AS "unallocatedPaise",
        rp.payment_method AS "paymentMethod",
        rp.reference_number AS "referenceNumber",
        rp.status,
        rp.reversed_at AS "reversedAt",
        rp.reversal_reason AS "reversalReason",
        rp.reversed_by AS "reversedBy",
        rp.recorded_by AS "recordedBy",
        rp.notes,
        rp.created_at AS "createdAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', rpa.id,
              'chargeId', rpa.charge_id,
              'chargeNumber', rc.charge_number,
              'periodStart', rc.period_start,
              'periodEnd', rc.period_end,
              'amountPaise', rpa.amount_paise,
              'status', rpa.status,
              'createdAt', rpa.created_at
            )
          ) FILTER (WHERE rpa.id IS NOT NULL),
          '[]'::json
        ) AS allocations
      FROM rent_payments rp
      JOIN tenants t ON t.id = rp.tenant_id
      LEFT JOIN leases l ON l.id = rp.lease_id
      LEFT JOIN rent_payment_allocations rpa ON rpa.payment_id = rp.id
      LEFT JOIN rent_charges rc ON rc.id = rpa.charge_id
      WHERE rp.organization_id = $1 AND rp.id = $2
      GROUP BY rp.id, t.id, l.id;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Rent payment with ID '${id}' not found`);
    }
    return this.mapPaymentRow(res.rows[0]);
  }

  async recordPayment(
    orgId: string,
    dto: RecordPaymentDto,
    actorId?: string,
  ): Promise<RentPayment> {
    const paymentId = `pay-${crypto.randomUUID().slice(0, 12)}`;
    const paymentDate = dto.paymentDate ?? getTodayKolkata();

    await this.db.tenantTransaction(orgId, async (client) => {
      const tenantCheck = await client.query(
        `SELECT id FROM tenants WHERE organization_id = $1 AND id = $2;`,
        [orgId, dto.tenantId],
      );
      if (tenantCheck.rows.length === 0) {
        throw new NotFoundException(
          `Tenant with ID '${dto.tenantId}' not found`,
        );
      }

      if (dto.leaseId) {
        const leaseCheck = await client.query<{
          id: string;
          tenant_id: string;
          status: string;
        }>(
          `SELECT id, tenant_id, status FROM leases WHERE organization_id = $1 AND id = $2;`,
          [orgId, dto.leaseId],
        );
        if (leaseCheck.rows.length === 0) {
          throw new NotFoundException(
            `Lease with ID '${dto.leaseId}' not found`,
          );
        }
        if (leaseCheck.rows[0].status === 'void') {
          throw new ConflictException(
            'Cannot record a payment against a voided lease.',
          );
        }
        if (leaseCheck.rows[0].tenant_id !== dto.tenantId) {
          throw new BadRequestException(
            'Selected lease does not belong to the specified tenant.',
          );
        }
      }

      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM rent_payments WHERE organization_id = $1;`,
        [orgId],
      );
      const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
      const receiptNumber = this.makeReceiptNumber(paymentDate, seq);
      const tdsDeductedPaise = Math.max(0, dto.tdsDeductedPaise ?? 0);
      const totalSettlementCredit = dto.amountPaise + tdsDeductedPaise;

      // Insert receipt row first with unallocated_paise = totalSettlementCredit so FK for allocations exists
      await client.query(
        `INSERT INTO rent_payments (
          id, organization_id, tenant_id, lease_id, receipt_number, payment_date,
          amount_paise, tds_deducted_paise, allocated_paise, unallocated_paise,
          payment_method, reference_number, status, recorded_by, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11, 'posted', $12, $13);`,
        [
          paymentId,
          orgId,
          dto.tenantId,
          dto.leaseId ?? null,
          receiptNumber,
          paymentDate,
          dto.amountPaise,
          tdsDeductedPaise,
          totalSettlementCredit,
          dto.paymentMethod,
          dto.referenceNumber?.trim() || null,
          actorId ?? null,
          dto.notes?.trim() || null,
        ],
      );

      const { newlyAllocatedPaise } = await this.applyAllocationsInTx(
        client,
        orgId,
        paymentId,
        dto.tenantId,
        dto.leaseId ?? null,
        totalSettlementCredit,
        dto.allocations,
        dto.autoAllocate,
      );

      if (newlyAllocatedPaise > 0) {
        const unallocated = totalSettlementCredit - newlyAllocatedPaise;
        await client.query(
          `UPDATE rent_payments
           SET allocated_paise = $1, unallocated_paise = $2
           WHERE organization_id = $3 AND id = $4;`,
          [newlyAllocatedPaise, unallocated, orgId, paymentId],
        );
      }

      await this.audit.record({
        client,
        category: 'tenancy',
        action: 'rent.payment_recorded',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'rent_payment',
        resourceId: paymentId,
        metadata: {
          receiptNumber,
          tenantId: dto.tenantId,
          leaseId: dto.leaseId ?? null,
          amountPaise: dto.amountPaise,
          tdsDeductedPaise,
          allocatedPaise: newlyAllocatedPaise,
          paymentMethod: dto.paymentMethod,
          paymentDate,
        },
      });
    });

    await this.funnel.recordMilestone(orgId, 'first_rent_payment_recorded', {
      actorUserId: actorId ?? undefined,
      metadata: { paymentId, amountPaise: dto.amountPaise },
    });

    return this.getPaymentById(orgId, paymentId);
  }

  async allocatePayment(
    orgId: string,
    paymentId: string,
    dto: AllocatePaymentDto,
    actorId?: string,
  ): Promise<RentPayment> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const pRes = await client.query(
        `SELECT id, tenant_id, lease_id, amount_paise, allocated_paise, unallocated_paise, status
         FROM rent_payments
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, paymentId],
      );
      if (pRes.rows.length === 0) {
        throw new NotFoundException(
          `Rent payment with ID '${paymentId}' not found`,
        );
      }

      const p = pRes.rows[0];
      if (p.status !== 'posted') {
        throw new ConflictException('Cannot allocate a reversed payment.');
      }

      const unallocated = Number(p.unallocated_paise);
      if (unallocated <= 0) {
        throw new ConflictException(
          'Payment has no unallocated balance remaining.',
        );
      }

      const { newlyAllocatedPaise } = await this.applyAllocationsInTx(
        client,
        orgId,
        paymentId,
        String(p.tenant_id),
        (p.lease_id as string | null) ?? null,
        unallocated,
        dto.allocations,
        dto.autoAllocate,
      );

      const nextAllocated = Number(p.allocated_paise) + newlyAllocatedPaise;
      const nextUnallocated = unallocated - newlyAllocatedPaise;

      await client.query(
        `UPDATE rent_payments
         SET allocated_paise = $1, unallocated_paise = $2
         WHERE organization_id = $3 AND id = $4;`,
        [nextAllocated, nextUnallocated, orgId, paymentId],
      );

      await this.audit.record({
        client,
        category: 'tenancy',
        action: 'rent.payment_allocated',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'rent_payment',
        resourceId: paymentId,
        metadata: {
          newlyAllocatedPaise,
          nextAllocatedPaise: nextAllocated,
          nextUnallocatedPaise: nextUnallocated,
        },
      });
    });

    return this.getPaymentById(orgId, paymentId);
  }

  async reversePayment(
    orgId: string,
    paymentId: string,
    dto: ReversePaymentDto,
    actorId?: string,
  ): Promise<RentPayment> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const pRes = await client.query<{
        id: string;
        receipt_number: string;
        status: string;
      }>(
        `SELECT id, receipt_number, status
         FROM rent_payments
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, paymentId],
      );

      if (pRes.rows.length === 0) {
        throw new NotFoundException(
          `Rent payment with ID '${paymentId}' not found`,
        );
      }
      if (pRes.rows[0].status === 'reversed') {
        throw new ConflictException(
          'Payment receipt has already been reversed.',
        );
      }

      const allocsRes = await client.query<{
        id: string;
        charge_id: string;
        amount_paise: string;
      }>(
        `SELECT id, charge_id, amount_paise
         FROM rent_payment_allocations
         WHERE organization_id = $1 AND payment_id = $2 AND status = 'active'
         FOR UPDATE;`,
        [orgId, paymentId],
      );

      for (const alloc of allocsRes.rows) {
        const allocAmount = Number(alloc.amount_paise);
        const chRes = await client.query(
          `SELECT id, net_amount_paise, paid_amount_paise, status
           FROM rent_charges
           WHERE organization_id = $1 AND id = $2
           FOR UPDATE;`,
          [orgId, alloc.charge_id],
        );

        if (chRes.rows.length > 0) {
          const ch = chRes.rows[0];
          const nextPaid = Math.max(
            0,
            Number(ch.paid_amount_paise) - allocAmount,
          );
          const net = Number(ch.net_amount_paise);
          const nextStatus = deriveChargeStatus(
            net,
            nextPaid,
            ch.status as RentChargeStatus,
          );

          await client.query(
            `UPDATE rent_charges
             SET paid_amount_paise = $1, status = $2, updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $3 AND id = $4;`,
            [nextPaid, nextStatus, orgId, alloc.charge_id],
          );
        }

        await client.query(
          `UPDATE rent_payment_allocations
           SET status = 'reversed'
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, alloc.id],
        );
      }

      await client.query(
        `UPDATE rent_payments
         SET
           status = 'reversed',
           reversed_at = CURRENT_TIMESTAMP,
           reversal_reason = $1,
           reversed_by = $2
         WHERE organization_id = $3 AND id = $4;`,
        [dto.reason.trim(), actorId ?? null, orgId, paymentId],
      );

      await client.query(
        `UPDATE finance_transactions
         SET
           status = 'reversed',
           reversed_at = CURRENT_TIMESTAMP,
           reversal_reason = $1,
           reversed_by = $2
         WHERE organization_id = $3
           AND source_type = 'rent_payment'
           AND source_id = $4
           AND status = 'posted';`,
        [
          `Rent receipt ${pRes.rows[0].receipt_number} reversed: ${dto.reason.trim()}`,
          actorId ?? null,
          orgId,
          paymentId,
        ],
      );

      await this.audit.record({
        client,
        category: 'tenancy',
        action: 'rent.payment_reversed',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'rent_payment',
        resourceId: paymentId,
        metadata: {
          receiptNumber: pRes.rows[0].receipt_number,
          reason: dto.reason.trim(),
          reversedAllocationsCount: allocsRes.rows.length,
        },
      });
    });

    return this.getPaymentById(orgId, paymentId);
  }

  async getSummary(
    orgId: string,
    upcomingDays = 7,
    allowedPropertyIds?: string[],
  ): Promise<RentSummary> {
    const key = hashCacheKey({
      upcomingDays: Math.max(1, upcomingDays),
      allowedPropertyIds:
        allowedPropertyIds === undefined
          ? 'all'
          : [...new Set(allowedPropertyIds)].sort(),
      today: getTodayKolkata(),
    });
    return this.cachedSummary(orgId, key, () =>
      this.loadSummary(orgId, upcomingDays, allowedPropertyIds),
    );
  }

  private async loadSummary(
    orgId: string,
    upcomingDays = 7,
    allowedPropertyIds?: string[],
  ): Promise<RentSummary> {
    const today = getTodayKolkata();
    const upcomingHorizon = addDaysYmd(today, Math.max(1, upcomingDays));
    const expiryHorizon = addDaysYmd(today, 30);
    const monthStart = `${today.slice(0, 7)}-01`;
    const parts = parseYmd(today);
    const monthEnd = formatYmd(
      parts.year,
      parts.month,
      daysInMonth(parts.year, parts.month),
    );

    if (allowedPropertyIds && allowedPropertyIds.length === 0) {
      return {
        asOfDate: today,
        timezone: 'Asia/Kolkata',
        activeLeasesCount: 0,
        totalTenantsCount: 0,
        totalOutstandingPaise: 0,
        totalOverduePaise: 0,
        overdueChargesCount: 0,
        upcomingDuePaise: 0,
        upcomingDueCount: 0,
        collectedThisMonthPaise: 0,
        unallocatedCreditPaise: 0,
        expiringLeasesCount: 0,
      };
    }

    const leaseScopeFilter = allowedPropertyIds
      ? `AND EXISTS (
           SELECT 1
           FROM lease_spaces ls
           JOIN spaces sp ON sp.id = ls.space_id
           JOIN floors f ON f.id = sp.floor_id
           JOIN buildings b ON b.id = f.building_id
           WHERE ls.organization_id = l.organization_id
             AND ls.lease_id = l.id
             AND b.property_id = ANY($6::text[])
         )`
      : '';
    const paymentScopeFilter = allowedPropertyIds
      ? `AND EXISTS (
           SELECT 1
           FROM lease_spaces ls
           JOIN spaces sp ON sp.id = ls.space_id
           JOIN floors f ON f.id = sp.floor_id
           JOIN buildings b ON b.id = f.building_id
           WHERE ls.organization_id = rp.organization_id
             AND ls.lease_id = rp.lease_id
             AND b.property_id = ANY($6::text[])
         )`
      : '';
    const countParams = allowedPropertyIds
      ? [orgId, monthStart, monthEnd, today, expiryHorizon, allowedPropertyIds]
      : [orgId, monthStart, monthEnd, today, expiryHorizon];

    const [charges, countsRes] = await Promise.all([
      this.getCharges(
        orgId,
        allowedPropertyIds ? { allowedPropertyIds } : undefined,
      ),
      this.db.tenantQuery(
        orgId,
        `SELECT
          (SELECT COUNT(*)::int FROM leases l WHERE l.organization_id = $1 AND l.status = 'active' ${leaseScopeFilter}) AS "activeLeasesCount",
          (SELECT COUNT(*)::int FROM tenants WHERE organization_id = $1 AND status = 'active') AS "totalTenantsCount",
          (SELECT COALESCE(SUM(rp.amount_paise), 0)::bigint FROM rent_payments rp
           WHERE rp.organization_id = $1 AND rp.status = 'posted' AND rp.payment_date BETWEEN $2 AND $3 ${paymentScopeFilter}) AS "collectedThisMonthPaise",
          (SELECT COALESCE(SUM(rp.unallocated_paise), 0)::bigint FROM rent_payments rp
           WHERE rp.organization_id = $1 AND rp.status = 'posted' ${paymentScopeFilter}) AS "unallocatedCreditPaise",
          (SELECT COUNT(*)::int FROM leases l
           WHERE l.organization_id = $1 AND l.status = 'active' AND l.end_date IS NOT NULL AND l.end_date BETWEEN $4 AND $5 ${leaseScopeFilter}) AS "expiringLeasesCount";`,
        countParams,
      ),
    ]);

    let totalOutstandingPaise = 0;
    let totalOverduePaise = 0;
    let overdueChargesCount = 0;
    let upcomingDuePaise = 0;
    let upcomingDueCount = 0;

    for (const c of charges) {
      if (c.status !== 'pending' && c.status !== 'partially_paid') continue;
      totalOutstandingPaise += c.balancePaise;
      if (c.isOverdue) {
        totalOverduePaise += c.balancePaise;
        overdueChargesCount += 1;
      } else if (c.dueDate >= today && c.dueDate <= upcomingHorizon) {
        upcomingDuePaise += c.balancePaise;
        upcomingDueCount += 1;
      }
    }

    const row = countsRes.rows[0] ?? {};
    return {
      asOfDate: today,
      timezone: 'Asia/Kolkata',
      activeLeasesCount: Number(row.activeLeasesCount ?? 0),
      totalTenantsCount: Number(row.totalTenantsCount ?? 0),
      totalOutstandingPaise,
      totalOverduePaise,
      overdueChargesCount,
      upcomingDuePaise,
      upcomingDueCount,
      collectedThisMonthPaise: Number(row.collectedThisMonthPaise ?? 0),
      unallocatedCreditPaise: Number(row.unallocatedCreditPaise ?? 0),
      expiringLeasesCount: Number(row.expiringLeasesCount ?? 0),
    };
  }

  async getPropertyIdsForLease(
    orgId: string,
    leaseId: string,
  ): Promise<string[]> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT DISTINCT b.property_id
       FROM lease_spaces ls
       JOIN spaces sp ON sp.id = ls.space_id
       JOIN floors f ON f.id = sp.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE ls.organization_id = $1 AND ls.lease_id = $2;`,
      [orgId, leaseId],
    );
    return res.rows.map((r) => r.property_id);
  }

  async getPropertyIdsForCharges(
    orgId: string,
    chargeIds: string[],
  ): Promise<string[]> {
    if (chargeIds.length === 0) return [];
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT DISTINCT b.property_id
       FROM rent_charges rc
       JOIN lease_spaces ls ON ls.lease_id = rc.lease_id AND ls.organization_id = rc.organization_id
       JOIN spaces sp ON sp.id = ls.space_id
       JOIN floors f ON f.id = sp.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE rc.organization_id = $1 AND rc.id = ANY($2::varchar[]);`,
      [orgId, chargeIds],
    );
    return res.rows.map((r) => r.property_id);
  }

  async getPropertyIdsForCharge(
    orgId: string,
    chargeId: string,
  ): Promise<string[]> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT DISTINCT b.property_id
       FROM rent_charges rc
       JOIN lease_spaces ls ON ls.lease_id = rc.lease_id AND ls.organization_id = rc.organization_id
       JOIN spaces sp ON sp.id = ls.space_id
       JOIN floors f ON f.id = sp.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE rc.organization_id = $1 AND rc.id = $2;`,
      [orgId, chargeId],
    );
    return res.rows.map((r) => r.property_id);
  }

  async getPropertyIdsForPayment(
    orgId: string,
    paymentId: string,
  ): Promise<string[]> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT DISTINCT b.property_id
       FROM rent_payments rp
       JOIN lease_spaces ls ON ls.lease_id = rp.lease_id AND ls.organization_id = rp.organization_id
       JOIN spaces sp ON sp.id = ls.space_id
       JOIN floors f ON f.id = sp.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE rp.organization_id = $1 AND rp.id = $2;`,
      [orgId, paymentId],
    );
    return res.rows.map((r) => r.property_id);
  }
}
