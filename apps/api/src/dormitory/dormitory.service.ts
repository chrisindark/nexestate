import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  CACHE_NAMESPACES,
  CACHE_TTL_SECONDS,
} from '../cache/cache.constants.js';
import { hashCacheKey } from '../cache/cache-key.util.js';
import { CacheService } from '../cache/cache.service.js';
import { runSequentially } from '../common/async.util.js';
import {
  computePayloadHash,
  maskIdProofValue,
  normalizeIdValue,
  PiiCryptoService,
} from '../common/crypto/pii-crypto.service.js';
import {
  addDaysYmd,
  clampDueDate,
  daysInMonth,
  diffDaysBetween,
  diffDaysInclusive,
  formatYmd,
  getTodayKolkata,
  parseYmd,
  toYmdString,
} from '../common/date.util.js';
import {
  computeFolioBalance,
  openEndedAllocationsOverlap,
} from '../common/stay.util.js';
import { computeTaxBreakdown } from '../common/tax.util.js';
import type {
  DormAllocation,
  DormAllocationAuditAction,
  DormAllocationAuditLog,
  DormAllocationStatus,
  DormBed,
  DormBedType,
  DormBillingCycle,
  DormDepositTransaction,
  DormFeeCharge,
  DormFeeChargeType,
  DormGenderPolicy,
  DormHousekeepingStatus,
  DormOperationalStatus,
  DormPayment,
  DormResident,
  DormRoom,
  DormitorySummary,
  RentPaymentMethod,
  Space,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { JobRunnerService } from '../jobs/job-runner.service.js';
import {
  CancelDormAllocationDto,
  CreateDormAllocationDto,
  ExtendDormAllocationDto,
  MoveOutDormAllocationDto,
  RevertMoveInDormAllocationDto,
  TransferDormBedDto,
  UpdateDormAllocationDto,
} from './dto/allocation.dto.js';
import { ConfigureDormBedDto, UpdateDormBedDto } from './dto/bed.dto.js';
import { ConfigureDormRoomDto, UpdateDormRoomDto } from './dto/room.dto.js';
import {
  CreateDormFeeChargeDto,
  RecordDormDepositDto,
  RecordDormPaymentDto,
  ReverseDormPaymentDto,
  VoidDormFeeChargeDto,
} from './dto/fee.dto.js';
import {
  CreateDormResidentDto,
  UpdateDormResidentDto,
} from './dto/resident.dto.js';

export const DORM_RECURRING_BILLING_JOB = 'dorm-recurring-billing';

type ActorInput = AuthenticatedUser | string | undefined;

interface DormBillingContext {
  id: string;
  allocationNumber: string;
  residentId: string;
  startDate: string;
  endDate: string | null;
  billingCycle: DormBillingCycle;
  feeAmountPaise: number;
  dueDay: number;
  sacCode: string | null;
  gstRateBps: number;
  taxInclusive: boolean;
}

interface DormCycleChargePlanItem {
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  baseAmountPaise: number;
  chargeType: 'bed_fee' | 'prorated_fee';
}

interface DormCoverageInterval {
  start: string;
  end: string;
}

interface DormDateSegment {
  start: string;
  end: string;
}

@Injectable()
export class DormitoryService implements OnModuleInit {
  private readonly logger = new Logger(DormitoryService.name);
  private billingJobRegistered = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly jobRunner: JobRunnerService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly piiCrypto?: PiiCryptoService,
  ) {}

  private normalizeActor(actor: ActorInput): {
    userId: string | null;
    email: string | null;
    user: AuthenticatedUser | null;
  } {
    if (!actor) return { userId: null, email: null, user: null };
    if (typeof actor === 'string') {
      return { userId: actor, email: null, user: null };
    }
    return {
      userId: actor.userId ?? null,
      email: actor.email ?? null,
      user: actor,
    };
  }

  private async recordAuditLogInTx(
    client: pg.PoolClient,
    orgId: string,
    allocationId: string,
    action: DormAllocationAuditAction,
    actor: ActorInput,
    reason?: string | null,
    changes: Record<string, unknown> = {},
  ): Promise<void> {
    const normalized = this.normalizeActor(actor);
    let actorName: string | null = null;
    let actorEmail = normalized.email;

    if (normalized.userId) {
      const memberRes = await client.query<{
        full_name: string | null;
        email: string | null;
      }>(
        `SELECT full_name, email
         FROM organization_members
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1;`,
        [orgId, normalized.userId],
      );
      if (memberRes.rows.length > 0) {
        actorName = memberRes.rows[0].full_name ?? null;
        actorEmail = actorEmail ?? memberRes.rows[0].email ?? null;
      }
    }

    const cleanReason = reason?.trim() || null;

    await client.query(
      `INSERT INTO dorm_allocation_audit_logs (
        id, organization_id, allocation_id, action,
        actor_user_id, actor_name, actor_email, reason, changes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb);`,
      [
        `daal-${crypto.randomUUID().slice(0, 12)}`,
        orgId,
        allocationId,
        action,
        normalized.userId,
        actorName,
        actorEmail,
        cleanReason,
        JSON.stringify(changes),
      ],
    );

    if (this.audit) {
      await this.audit.record({
        client,
        category: 'operations',
        action: `dormitory.allocation.${action}`,
        organizationId: orgId,
        user: normalized.user,
        actorUserId: normalized.userId,
        actorEmail,
        resourceType: 'dorm_allocation',
        resourceId: allocationId,
        metadata: {
          reason: cleanReason,
          changes,
        },
      });
    }
  }

  private mapAllocationAuditLogRow(
    row: Record<string, unknown>,
  ): DormAllocationAuditLog {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      allocationId: String(row.allocationId),
      action: row.action as DormAllocationAuditAction,
      actorUserId: (row.actorUserId as string | null) ?? null,
      actorName: (row.actorName as string | null) ?? null,
      actorEmail: (row.actorEmail as string | null) ?? null,
      reason: (row.reason as string | null) ?? null,
      changes:
        row.changes && typeof row.changes === 'object'
          ? (row.changes as Record<string, unknown>)
          : {},
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : String(row.createdAt),
    };
  }

  onModuleInit(): void {
    if (this.billingJobRegistered) return;
    this.jobRunner.registerJob(DORM_RECURRING_BILLING_JOB, () =>
      this.runRecurringBilling(),
    );
    this.billingJobRegistered = true;
  }

  private asOptionalTimestamp(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    return typeof value === 'string' ? value : null;
  }

  private asOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private makeCode(prefix: string, ymd: string, seq: number): string {
    const ym = ymd.slice(0, 7).replace('-', '');
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `${prefix}-${ym}-${String(seq).padStart(4, '0')}-${suffix}`;
  }

  private deriveInitialPeriodEnd(
    startDate: string,
    endDate: string | null,
    cycle: DormBillingCycle,
  ): string {
    if (cycle === 'daily') return endDate ?? startDate;
    if (cycle === 'weekly') {
      const units = this.initialChargeUnits(startDate, endDate, cycle);
      return addDaysYmd(startDate, units * 7 - 1);
    }
    const { year, month } = parseYmd(startDate);
    return formatYmd(year, month, daysInMonth(year, month));
  }

  private initialChargeUnits(
    startDate: string,
    endDate: string | null,
    cycle: DormBillingCycle,
  ): number {
    if (!endDate || cycle === 'monthly') return 1;
    const days = diffDaysInclusive(startDate, endDate);
    return cycle === 'daily' ? days : Math.max(1, Math.ceil(days / 7));
  }

  private defaultBedFeeForCycle(
    cycle: DormBillingCycle,
    bed: {
      monthlyFeePaise: number;
      weeklyFeePaise: number;
      dailyFeePaise: number;
    },
  ): number {
    if (cycle === 'daily') {
      if (bed.dailyFeePaise > 0) return bed.dailyFeePaise;
      return bed.monthlyFeePaise > 0
        ? Math.max(1, Math.round(bed.monthlyFeePaise / 30))
        : 0;
    }
    if (cycle === 'weekly') {
      if (bed.weeklyFeePaise > 0) return bed.weeklyFeePaise;
      if (bed.dailyFeePaise > 0) return bed.dailyFeePaise * 7;
      return bed.monthlyFeePaise > 0
        ? Math.max(1, Math.round((bed.monthlyFeePaise * 7) / 30))
        : 0;
    }
    return bed.monthlyFeePaise;
  }

  private toBillingContext(row: Record<string, unknown>): DormBillingContext {
    const allocationNumber =
      typeof row.allocationNumber === 'string' ||
      typeof row.allocationNumber === 'number'
        ? String(row.allocationNumber)
        : '';
    const residentRaw = row.residentId ?? row.resident_id;
    const residentId =
      typeof residentRaw === 'string' || typeof residentRaw === 'number'
        ? String(residentRaw)
        : '';
    return {
      id: String(row.id),
      allocationNumber,
      residentId,
      startDate:
        toYmdString((row.startDate ?? row.start_date) as string | Date) ?? '',
      endDate: toYmdString(
        (row.endDate ?? row.end_date) as string | Date | null,
      ),
      billingCycle: (row.billingCycle ?? row.billing_cycle) as DormBillingCycle,
      feeAmountPaise: Number(row.feeAmountPaise ?? row.fee_amount_paise ?? 0),
      dueDay: Number(row.dueDay ?? row.due_day ?? 5),
      sacCode: ((row.sacCode ?? row.sac_code) as string | null) ?? null,
      gstRateBps: Number(row.gstRateBps ?? row.gst_rate_bps ?? 0),
      taxInclusive: Boolean(row.taxInclusive ?? row.tax_inclusive),
    };
  }

  private buildCycleChargePlan(
    alloc: DormBillingContext,
    gapStart: string,
    throughDate: string,
  ): DormCycleChargePlanItem[] {
    const items: DormCycleChargePlanItem[] = [];
    if (!gapStart || gapStart > throughDate || alloc.feeAmountPaise <= 0) {
      return items;
    }
    const fee = alloc.feeAmountPaise;
    if (alloc.billingCycle === 'daily') {
      const days = diffDaysInclusive(gapStart, throughDate);
      if (days <= 0) return items;
      items.push({
        periodStart: gapStart,
        periodEnd: throughDate,
        dueDate: gapStart,
        baseAmountPaise: fee * days,
        chargeType: 'bed_fee',
      });
      return items;
    }
    if (alloc.billingCycle === 'weekly') {
      const anchor = alloc.startDate || gapStart;
      let cursor = gapStart;
      let guard = 0;
      while (cursor <= throughDate && guard < 240) {
        guard += 1;
        const daysFromAnchor = Math.max(0, diffDaysBetween(anchor, cursor));
        const cycleStart = addDaysYmd(
          anchor,
          Math.floor(daysFromAnchor / 7) * 7,
        );
        const periodEnd = addDaysYmd(cycleStart, 6);
        const isStub = cursor > cycleStart;
        const remainingDays = diffDaysInclusive(cursor, periodEnd);
        const baseAmountPaise = isStub
          ? Math.max(0, Math.round((fee * remainingDays) / 7))
          : fee;
        items.push({
          periodStart: cursor,
          periodEnd,
          dueDate: cursor,
          baseAmountPaise,
          chargeType: isStub ? 'prorated_fee' : 'bed_fee',
        });
        cursor = addDaysYmd(periodEnd, 1);
      }
      return items;
    }
    // monthly calendar periods
    let cursor = gapStart;
    let guard = 0;
    while (cursor <= throughDate && guard < 240) {
      guard += 1;
      const { year, month } = parseYmd(cursor);
      const monthEnd = formatYmd(year, month, daysInMonth(year, month));
      const periodEnd = throughDate < monthEnd ? throughDate : monthEnd;
      const occupiedDays = diffDaysInclusive(cursor, periodEnd);
      const daysInMonthVal = daysInMonth(year, month);
      const isFullMonth =
        occupiedDays === daysInMonthVal && cursor.endsWith('-01');
      const baseAmountPaise = isFullMonth
        ? fee
        : Math.max(0, Math.round((fee * occupiedDays) / daysInMonthVal));
      const clamped = clampDueDate(year, month, alloc.dueDay);
      const dueDate = clamped < cursor ? cursor : clamped;
      items.push({
        periodStart: cursor,
        periodEnd,
        dueDate,
        baseAmountPaise,
        chargeType: isFullMonth ? 'bed_fee' : 'prorated_fee',
      });
      cursor = addDaysYmd(periodEnd, 1);
    }
    return items;
  }

  private mergeCoveredIntervals(
    intervals: DormCoverageInterval[],
  ): DormCoverageInterval[] {
    const sorted = [...intervals].sort((a, b) =>
      a.start === b.start
        ? a.end.localeCompare(b.end)
        : a.start.localeCompare(b.start),
    );
    const merged: DormCoverageInterval[] = [];
    for (const interval of sorted) {
      const previous = merged[merged.length - 1];
      if (!previous) {
        merged.push(interval);
        continue;
      }
      if (interval.start <= addDaysYmd(previous.end, 1)) {
        if (interval.end > previous.end) previous.end = interval.end;
      } else {
        merged.push(interval);
      }
    }
    return merged;
  }

  private async getCoveredIntervalsInTx(
    client: pg.PoolClient,
    orgId: string,
    allocationId: string,
  ): Promise<DormCoverageInterval[]> {
    const res = await client.query<{
      periodStart: string | Date;
      periodEnd: string | Date;
    }>(
      `WITH RECURSIVE allocation_chain AS (
         SELECT id, previous_allocation_id
         FROM public.dorm_allocations
         WHERE organization_id = $1 AND id = $2
         UNION ALL
         SELECT da.id, da.previous_allocation_id
         FROM public.dorm_allocations da
         JOIN allocation_chain ac ON da.id = ac.previous_allocation_id
         WHERE da.organization_id = $1
       )
       SELECT period_start AS "periodStart", period_end AS "periodEnd"
       FROM public.dorm_fee_charges
       WHERE organization_id = $1
         AND allocation_id IN (SELECT id FROM allocation_chain)
         AND (status <> 'void' OR void_covers_period = TRUE)
         AND charge_type IN ('bed_fee', 'prorated_fee')
       ORDER BY period_start ASC, period_end ASC;`,
      [orgId, allocationId],
    );
    const intervals: DormCoverageInterval[] = [];
    for (const row of res.rows) {
      const start = toYmdString(row.periodStart);
      const end = toYmdString(row.periodEnd);
      if (start && end && end >= start) intervals.push({ start, end });
    }
    return this.mergeCoveredIntervals(intervals);
  }

  private maxCoveredThrough(intervals: DormCoverageInterval[]): string | null {
    let max: string | null = null;
    for (const interval of intervals) {
      if (!max || interval.end > max) max = interval.end;
    }
    return max;
  }

  private findUncoveredSegments(
    startDate: string,
    throughDate: string,
    intervals: DormCoverageInterval[],
    minStartDate?: string,
  ): DormDateSegment[] {
    const effectiveStart =
      minStartDate && minStartDate > startDate ? minStartDate : startDate;
    if (effectiveStart > throughDate) return [];
    const segments: DormDateSegment[] = [];
    let cursor = startDate;
    for (const interval of intervals) {
      if (interval.end < cursor) continue;
      if (interval.start > throughDate) break;
      if (interval.start > cursor) {
        segments.push({
          start: cursor,
          end: addDaysYmd(interval.start, -1),
        });
      }
      if (interval.end >= cursor) cursor = addDaysYmd(interval.end, 1);
      if (cursor > throughDate) break;
    }
    if (cursor <= throughDate) {
      segments.push({ start: cursor, end: throughDate });
    }
    return segments
      .map((segment) => ({
        start: segment.start < effectiveStart ? effectiveStart : segment.start,
        end: segment.end,
      }))
      .filter((segment) => segment.start <= segment.end);
  }

  private async getAllocationBillingContextInTx(
    client: pg.PoolClient,
    orgId: string,
    allocationId: string,
  ): Promise<DormBillingContext> {
    const res = await client.query(
      `SELECT
         id, allocation_number AS "allocationNumber", resident_id AS "residentId",
         start_date AS "startDate", end_date AS "endDate",
         billing_cycle AS "billingCycle", fee_amount_paise AS "feeAmountPaise",
         due_day AS "dueDay", sac_code AS "sacCode",
         gst_rate_bps AS "gstRateBps", tax_inclusive AS "taxInclusive"
       FROM dorm_allocations
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, allocationId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(
        `Dormitory allocation '${allocationId}' not found.`,
      );
    }
    return this.toBillingContext(row as Record<string, unknown>);
  }

  private async ensureCycleChargesThrough(
    client: pg.PoolClient,
    orgId: string,
    alloc: DormBillingContext,
    throughDate: string,
    actor: ActorInput,
    options?: {
      minStartDate?: string;
      notePrefix?: string;
      sourceEvent?: string;
      replacesChargeId?: string | null;
    },
  ): Promise<{
    additionalChargePaise: number;
    coveredThroughDate: string | null;
    createdChargeIds: string[];
  }> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    const intervals = await this.getCoveredIntervalsInTx(
      client,
      orgId,
      alloc.id,
    );
    const coveredThrough = this.maxCoveredThrough(intervals);
    const segments = this.findUncoveredSegments(
      alloc.startDate,
      throughDate,
      intervals,
      options?.minStartDate,
    );
    let total = 0;
    const createdChargeIds: string[] = [];
    const notePrefix = options?.notePrefix ?? 'Recurring bed fee';
    const sourceEvent = options?.sourceEvent ?? 'recurring_billing';
    for (const segment of segments) {
      const plan = this.buildCycleChargePlan(alloc, segment.start, segment.end);
      for (let planIndex = 0; planIndex < plan.length; planIndex += 1) {
        const item = plan[planIndex];
        if (item.baseAmountPaise <= 0) continue;
        const notes = `${notePrefix} (${alloc.allocationNumber})`;
        const chargeId = await this.insertFeeChargeInTx(client, orgId, {
          allocationId: alloc.id,
          residentId: alloc.residentId,
          chargeType: item.chargeType,
          cycleKey: item.periodStart,
          periodStart: item.periodStart,
          periodEnd: item.periodEnd,
          dueDate: item.dueDate,
          baseAmountPaise: item.baseAmountPaise,
          sacCode: alloc.sacCode,
          gstRateBps: alloc.gstRateBps,
          taxInclusive: alloc.taxInclusive,
          replacesChargeId:
            planIndex === 0 ? (options?.replacesChargeId ?? null) : null,
          sourceEvent,
          notes,
          actorId,
        });
        createdChargeIds.push(chargeId);
        await this.recordAuditLogInTx(
          client,
          orgId,
          alloc.id,
          'charge_added',
          actor,
          null,
          {
            chargeId,
            chargeType: item.chargeType,
            periodStart: item.periodStart,
            periodEnd: item.periodEnd,
            baseAmountPaise: item.baseAmountPaise,
            sourceEvent,
            notes,
          },
        );
        total += item.baseAmountPaise;
      }
    }
    if (createdChargeIds.length > 0) {
      await this.touchAllocationInTx(client, orgId, alloc.id);
    }
    return {
      additionalChargePaise: total,
      coveredThroughDate: coveredThrough,
      createdChargeIds,
    };
  }

  private async computeGapPlanInTx(
    client: pg.PoolClient,
    orgId: string,
    alloc: DormBillingContext,
    throughDate: string,
    options?: { minStartDate?: string },
  ): Promise<{
    coveredThroughDate: string | null;
    items: DormCycleChargePlanItem[];
    additionalChargePaise: number;
    uncoveredDays: number;
  }> {
    const intervals = await this.getCoveredIntervalsInTx(
      client,
      orgId,
      alloc.id,
    );
    const coveredThrough = this.maxCoveredThrough(intervals);
    const segments = this.findUncoveredSegments(
      alloc.startDate,
      throughDate,
      intervals,
      options?.minStartDate,
    );
    if (segments.length === 0) {
      return {
        coveredThroughDate: coveredThrough,
        items: [],
        additionalChargePaise: 0,
        uncoveredDays: 0,
      };
    }
    const items = segments.flatMap((segment) =>
      this.buildCycleChargePlan(alloc, segment.start, segment.end),
    );
    const additionalChargePaise = items.reduce(
      (sum, item) => sum + item.baseAmountPaise,
      0,
    );
    return {
      coveredThroughDate: coveredThrough,
      items,
      additionalChargePaise,
      uncoveredDays: segments.reduce(
        (sum, segment) => sum + diffDaysInclusive(segment.start, segment.end),
        0,
      ),
    };
  }

  private async touchAllocationInTx(
    client: pg.PoolClient,
    orgId: string,
    allocationId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE dorm_allocations
       SET updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, allocationId],
    );
  }

  private async getFolioTotalsInTx(
    client: pg.PoolClient,
    orgId: string,
    allocationId: string,
  ): Promise<{ totalChargesPaise: number; totalPaymentsPaise: number }> {
    const res = await client.query<{
      totalChargesPaise: string | number;
      totalPaymentsPaise: string | number;
    }>(
      `SELECT
         COALESCE((
           SELECT SUM(net_amount_paise)
           FROM dorm_fee_charges
           WHERE organization_id = $1 AND allocation_id = $2
             AND status NOT IN ('void', 'waived')
         ), 0)::bigint AS "totalChargesPaise",
         COALESCE((
           SELECT SUM(amount_paise)
           FROM dorm_payments
           WHERE organization_id = $1 AND allocation_id = $2
             AND status = 'posted'
         ), 0)::bigint AS "totalPaymentsPaise";`,
      [orgId, allocationId],
    );
    return {
      totalChargesPaise: Number(res.rows[0]?.totalChargesPaise ?? 0),
      totalPaymentsPaise: Number(res.rows[0]?.totalPaymentsPaise ?? 0),
    };
  }

  private mapRoomRow(row: Record<string, unknown>): DormRoom {
    const spaceIdentifier =
      this.asOptionalString(row.spaceIdentifier) ??
      this.asOptionalString(row.roomNumber) ??
      this.asOptionalString(row.roomName) ??
      'Room';
    const roomLabel =
      this.asOptionalString(row.roomName) ??
      this.asOptionalString(row.roomNumber) ??
      spaceIdentifier;

    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      businessId: (row.businessId as string | null) ?? null,
      spaceId: (row.spaceId as string | null) ?? null,
      roomNumber: (row.roomNumber as string | null) ?? null,
      roomName: (row.roomName as string | null) ?? null,
      roomLabel,
      spaceIdentifier,
      spaceDisplayName:
        this.asOptionalString(row.spaceDisplayName) ?? roomLabel,
      propertyId: (row.propertyId as string | null) ?? null,
      propertyName: (row.propertyName as string | null) ?? null,
      buildingId: (row.buildingId as string | null) ?? null,
      buildingName: (row.buildingName as string | null) ?? null,
      floorId: (row.floorId as string | null) ?? null,
      floorName: (row.floorName as string | null) ?? null,
      genderPolicy: row.genderPolicy as DormGenderPolicy,
      operationalStatus: row.operationalStatus as DormOperationalStatus,
      housekeepingStatus: row.housekeepingStatus as DormHousekeepingStatus,
      bedCount: Number(row.bedCount ?? 0),
      notes: (row.notes as string | null) ?? null,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapBedRow(row: Record<string, unknown>): DormBed {
    const spaceIdentifier =
      this.asOptionalString(row.spaceIdentifier) ??
      this.asOptionalString(row.bedIdentifier) ??
      'Bed';
    const spaceDisplayName =
      this.asOptionalString(row.spaceDisplayName) ??
      this.asOptionalString(row.bedName) ??
      spaceIdentifier;

    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      businessId: (row.businessId as string | null) ?? null,
      spaceId: (row.spaceId as string | null) ?? null,
      dormRoomId: String(row.dormRoomId),
      bedIdentifier: (row.bedIdentifier as string | null) ?? null,
      bedName: (row.bedName as string | null) ?? null,
      spaceIdentifier,
      spaceDisplayName,
      propertyId: (row.propertyId as string | null) ?? null,
      propertyName: (row.propertyName as string | null) ?? null,
      buildingId: (row.buildingId as string | null) ?? null,
      buildingName: (row.buildingName as string | null) ?? null,
      floorId: (row.floorId as string | null) ?? null,
      floorName: (row.floorName as string | null) ?? null,
      roomNumber: (row.roomNumber as string | null) ?? null,
      roomName: (row.roomName as string | null) ?? null,
      roomLabel: this.asOptionalString(row.roomLabel) ?? 'General Dorm',
      bedType: row.bedType as DormBedType,
      genderPolicy: row.genderPolicy as DormGenderPolicy,
      monthlyFeePaise: Number(row.monthlyFeePaise ?? 0),
      weeklyFeePaise: Number(row.weeklyFeePaise ?? 0),
      dailyFeePaise: Number(row.dailyFeePaise ?? 0),
      securityDepositPaise: Number(row.securityDepositPaise ?? 0),
      isSellable: Boolean(row.isSellable),
      operationalStatus: row.operationalStatus as DormOperationalStatus,
      housekeepingStatus: row.housekeepingStatus as DormHousekeepingStatus,
      notes: (row.notes as string | null) ?? null,
      activeAllocationId: (row.activeAllocationId as string | null) ?? null,
      activeResidentName: (row.activeResidentName as string | null) ?? null,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapResidentRow(row: Record<string, unknown>): DormResident {
    const rawMasked = (row.idProofMasked as string | null) ?? null;
    const legacyRaw = (row.idProofNumber as string | null) ?? null;
    const idProofType = (row.idProofType as string | null) ?? null;
    const idProofMasked =
      rawMasked ??
      (legacyRaw ? maskIdProofValue(legacyRaw, idProofType) : null);
    const idProofLast4 =
      (row.idProofLast4 as string | null) ??
      (legacyRaw ? normalizeIdValue(legacyRaw).slice(-4) || null : null);
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      name: String(row.name),
      phone: (row.phone as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      idProofType,
      idProofNumber: idProofMasked,
      idProofMasked,
      idProofLast4,
      hasIdProof: Boolean(idProofMasked || row.hasEncryptedId),
      emergencyContactName: (row.emergencyContactName as string | null) ?? null,
      emergencyContactPhone:
        (row.emergencyContactPhone as string | null) ?? null,
      guardianOrOrg: (row.guardianOrOrg as string | null) ?? null,
      permanentAddress: (row.permanentAddress as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      status: row.status as DormResident['status'],
      activeAllocationId: (row.activeAllocationId as string | null) ?? null,
      activeBedIdentifier: (row.activeBedIdentifier as string | null) ?? null,
      totalAllocationsCount:
        row.totalAllocationsCount !== undefined
          ? Number(row.totalAllocationsCount)
          : undefined,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapChargeRow(
    row: Record<string, unknown>,
    today: string,
  ): DormFeeCharge {
    const netAmountPaise = Number(row.netAmountPaise ?? 0);
    const paidAmountPaise = Number(row.paidAmountPaise ?? 0);
    const dueDate = toYmdString(row.dueDate as string | Date) ?? '';
    const status = row.status as DormFeeCharge['status'];
    const balancePaise =
      status === 'void' || status === 'waived'
        ? 0
        : Math.max(0, netAmountPaise - paidAmountPaise);
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      allocationId: String(row.allocationId),
      residentId: String(row.residentId),
      chargeNumber: String(row.chargeNumber),
      chargeType: row.chargeType as DormFeeChargeType,
      periodStart: toYmdString(row.periodStart as string | Date) ?? '',
      periodEnd: toYmdString(row.periodEnd as string | Date) ?? '',
      dueDate,
      baseAmountPaise: Number(row.baseAmountPaise ?? 0),
      adjustmentPaise: Number(row.adjustmentPaise ?? 0),
      netAmountPaise,
      sacCode: (row.sacCode as string | null) ?? null,
      gstRateBps: Number(row.gstRateBps ?? 0),
      taxInclusive: Boolean(row.taxInclusive),
      taxablePaise: Number(row.taxablePaise ?? Math.max(0, netAmountPaise)),
      cgstPaise: Number(row.cgstPaise ?? 0),
      sgstPaise: Number(row.sgstPaise ?? 0),
      igstPaise: Number(row.igstPaise ?? 0),
      taxPaise: Number(row.taxPaise ?? 0),
      paidAmountPaise,
      balancePaise,
      isOverdue:
        (status === 'pending' || status === 'partially_paid') &&
        dueDate < today,
      status,
      voidReason: (row.voidReason as string | null) ?? null,
      voidedAt: this.asOptionalTimestamp(row.voidedAt),
      voidedBy: (row.voidedBy as string | null) ?? null,
      replacesChargeId: (row.replacesChargeId as string | null) ?? null,
      sourceEvent: (row.sourceEvent as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private mapPaymentRow(row: Record<string, unknown>): DormPayment {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      allocationId: String(row.allocationId),
      residentId: String(row.residentId),
      receiptNumber: String(row.receiptNumber),
      paymentDate: toYmdString(row.paymentDate as string | Date) ?? '',
      amountPaise: Number(row.amountPaise ?? 0),
      paymentMethod: row.paymentMethod as RentPaymentMethod,
      referenceNumber: (row.referenceNumber as string | null) ?? null,
      status: row.status as DormPayment['status'],
      reversedAt: this.asOptionalTimestamp(row.reversedAt),
      reversalReason: (row.reversalReason as string | null) ?? null,
      reversedBy: (row.reversedBy as string | null) ?? null,
      recordedBy: (row.recordedBy as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      createdAt: String(row.createdAt),
    };
  }

  private mapDepositRow(row: Record<string, unknown>): DormDepositTransaction {
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      allocationId: String(row.allocationId),
      residentId: String(row.residentId),
      transactionType:
        row.transactionType as DormDepositTransaction['transactionType'],
      amountPaise: Number(row.amountPaise ?? 0),
      transactionDate: toYmdString(row.transactionDate as string | Date) ?? '',
      paymentMethod: row.paymentMethod as RentPaymentMethod,
      referenceNumber: (row.referenceNumber as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      createdBy: (row.createdBy as string | null) ?? null,
      createdAt: String(row.createdAt),
    };
  }

  private mapAllocationRow(row: Record<string, unknown>): DormAllocation {
    const totalChargesPaise = Number(row.totalChargesPaise ?? 0);
    const totalPaymentsPaise = Number(row.totalPaymentsPaise ?? 0);
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      allocationNumber: String(row.allocationNumber),
      bedId: String(row.bedId),
      spaceId: this.asOptionalString(row.spaceId),
      businessId: (row.businessId as string | null) ?? null,
      propertyId: (row.propertyId as string | null) ?? null,
      bedIdentifier: this.asOptionalString(row.bedIdentifier),
      roomLabel: this.asOptionalString(row.roomLabel),
      propertyName: this.asOptionalString(row.propertyName),
      residentId: String(row.residentId),
      residentName: this.asOptionalString(row.residentName),
      residentPhone: (row.residentPhone as string | null) ?? null,
      previousAllocationId: (row.previousAllocationId as string | null) ?? null,
      startDate: toYmdString(row.startDate as string | Date) ?? '',
      endDate: toYmdString(row.endDate as string | Date | null),
      billingCycle: row.billingCycle as DormBillingCycle,
      feeAmountPaise: Number(row.feeAmountPaise ?? 0),
      securityDepositPaise: Number(row.securityDepositPaise ?? 0),
      depositPaidPaise: Number(row.depositPaidPaise ?? 0),
      dueDay: Number(row.dueDay ?? 5),
      sacCode: (row.sacCode as string | null) ?? null,
      gstRateBps: Number(row.gstRateBps ?? 0),
      taxInclusive: Boolean(row.taxInclusive),
      status: row.status as DormAllocationStatus,
      checkedInAt: this.asOptionalTimestamp(row.checkedInAt),
      checkedOutAt: this.asOptionalTimestamp(row.checkedOutAt),
      transferReason: (row.transferReason as string | null) ?? null,
      cancellationReason: (row.cancellationReason as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      totalChargesPaise,
      totalPaymentsPaise,
      balanceDuePaise: totalChargesPaise - totalPaymentsPaise,
      residentIdProofType: (row.residentIdProofType as string | null) ?? null,
      residentIdProofNumber:
        (row.residentIdProofMasked as string | null) ??
        (typeof row.residentIdProofNumber === 'string' &&
        row.residentIdProofNumber
          ? maskIdProofValue(
              row.residentIdProofNumber,
              (row.residentIdProofType as string | null) ?? null,
            )
          : null),
      residentIdProofMasked:
        (row.residentIdProofMasked as string | null) ??
        (typeof row.residentIdProofNumber === 'string' &&
        row.residentIdProofNumber
          ? maskIdProofValue(
              row.residentIdProofNumber,
              (row.residentIdProofType as string | null) ?? null,
            )
          : null),
      residentDocumentCount:
        row.residentDocumentCount !== undefined
          ? Number(row.residentDocumentCount)
          : undefined,
      missingResidentId:
        row.missingResidentId !== undefined
          ? Boolean(row.missingResidentId)
          : undefined,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private async ensureBedAvailableForWindowInTx(
    client: pg.PoolClient,
    orgId: string,
    bedId: string,
    startDate: string,
    endDate: string | null,
    targetStatus: 'reserved' | 'active',
    excludeAllocationId?: string,
  ): Promise<{
    spaceId: string | null;
    monthlyFeePaise: number;
    weeklyFeePaise: number;
    dailyFeePaise: number;
    securityDepositPaise: number;
  }> {
    const bedRes = await client.query<{
      id: string;
      dorm_room_id: string;
      space_id: string | null;
      is_sellable: boolean;
      operational_status: string;
      housekeeping_status: string;
      room_operational_status: string;
      room_housekeeping_status: string;
      monthly_fee_paise: string | number;
      weekly_fee_paise: string | number;
      daily_fee_paise: string | number;
      security_deposit_paise: string | number;
    }>(
      `SELECT db.id, db.dorm_room_id, dr.space_id, db.is_sellable,
              db.operational_status, db.housekeeping_status,
              dr.operational_status AS room_operational_status,
              dr.housekeeping_status AS room_housekeeping_status,
              db.monthly_fee_paise, db.weekly_fee_paise, db.daily_fee_paise, db.security_deposit_paise
       FROM dorm_beds db
       JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
       WHERE db.organization_id = $1 AND db.id = $2
       FOR UPDATE;`,
      [orgId, bedId],
    );
    if (bedRes.rows.length === 0) {
      throw new NotFoundException(`Dormitory bed '${bedId}' not found.`);
    }
    const bed = bedRes.rows[0];
    if (!bed.is_sellable) {
      throw new ConflictException(
        'Selected dormitory bed is marked non-sellable.',
      );
    }
    if (
      bed.operational_status === 'maintenance' ||
      bed.housekeeping_status === 'out_of_order' ||
      bed.room_operational_status === 'maintenance' ||
      bed.room_housekeeping_status === 'out_of_order'
    ) {
      throw new ConflictException(
        'Selected dormitory bed or its room is under maintenance or out of order.',
      );
    }
    if (
      targetStatus === 'active' &&
      bed.operational_status === 'occupied' &&
      !excludeAllocationId
    ) {
      throw new ConflictException(
        'Selected dormitory bed already has an active resident.',
      );
    }

    const existingRes = await client.query<{
      id: string;
      allocation_number: string;
      status: string;
      start_date: string | Date;
      end_date: string | Date | null;
    }>(
      `SELECT id, allocation_number, status, start_date, end_date
       FROM dorm_allocations
       WHERE organization_id = $1
         AND bed_id = $2
         AND status IN ('active', 'reserved');`,
      [orgId, bedId],
    );

    for (const ex of existingRes.rows) {
      if (excludeAllocationId && ex.id === excludeAllocationId) continue;
      if (targetStatus === 'active' && ex.status === 'active') {
        throw new ConflictException(
          `Bed already has active allocation ${ex.allocation_number}.`,
        );
      }
      const exStart = toYmdString(ex.start_date) ?? '';
      const exEnd = toYmdString(ex.end_date);
      if (openEndedAllocationsOverlap(startDate, endDate, exStart, exEnd)) {
        throw new ConflictException(
          `Bed allocation conflicts with ${ex.allocation_number} (${exStart}${exEnd ? ` to ${exEnd}` : ' onwards'}).`,
        );
      }
    }

    return {
      spaceId: bed.space_id,
      monthlyFeePaise: Number(bed.monthly_fee_paise ?? 0),
      weeklyFeePaise: Number(bed.weekly_fee_paise ?? 0),
      dailyFeePaise: Number(bed.daily_fee_paise ?? 0),
      securityDepositPaise: Number(bed.security_deposit_paise ?? 0),
    };
  }

  private async validateBusinessInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
  ): Promise<void> {
    const bizRes = await client.query<{ id: string }>(
      `SELECT id FROM businesses WHERE organization_id = $1 AND id = $2 AND status != 'inactive';`,
      [orgId, businessId],
    );
    if (bizRes.rows.length === 0) {
      throw new NotFoundException(`Business '${businessId}' not found.`);
    }
  }

  private async assertSpaceLinkableInTx(
    client: pg.PoolClient,
    orgId: string,
    spaceId: string,
    excludeRoomId?: string,
  ): Promise<void> {
    const spaceRes = await client.query<{
      id: string;
      space_type: string;
      status: string;
    }>(
      `SELECT id, space_type, status FROM spaces WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
      [orgId, spaceId],
    );
    if (spaceRes.rows.length === 0) {
      throw new NotFoundException(`Space '${spaceId}' not found.`);
    }
    const sp = spaceRes.rows[0];
    if (sp.status === 'inactive') {
      throw new ConflictException(
        'Cannot link an inactive space to a dormitory room.',
      );
    }
    if (!['accommodation', 'lodge_room', 'dorm_bed'].includes(sp.space_type)) {
      throw new BadRequestException(
        `Space '${spaceId}' has type '${sp.space_type}'; expected 'accommodation'.`,
      );
    }

    const dormExisting = await client.query<{ id: string }>(
      `SELECT id FROM dorm_rooms
       WHERE organization_id = $1
         AND space_id = $2
         AND ($3::varchar IS NULL OR id != $3)
       LIMIT 1;`,
      [orgId, spaceId, excludeRoomId ?? null],
    );
    if (dormExisting.rows.length > 0) {
      throw new ConflictException(
        'This space is already configured as a dormitory room.',
      );
    }

    const lodgeExisting = await client.query<{ id: string }>(
      `SELECT id FROM lodge_rooms
       WHERE organization_id = $1 AND space_id = $2
       LIMIT 1;`,
      [orgId, spaceId],
    );
    if (lodgeExisting.rows.length > 0) {
      throw new ConflictException(
        'This space is already configured as a lodge room.',
      );
    }

    const bizAssign = await client.query(
      `SELECT 1 FROM business_space_assignments
       WHERE organization_id = $1 AND space_id = $2 AND status = 'active'
       LIMIT 1;`,
      [orgId, spaceId],
    );
    if (bizAssign.rows.length > 0) {
      throw new ConflictException(
        'This space is actively assigned to a business. Release that assignment first.',
      );
    }

    const leaseRes = await client.query(
      `SELECT 1 FROM lease_spaces ls
       JOIN leases l ON l.id = ls.lease_id
       WHERE ls.organization_id = $1
         AND ls.space_id = $2
         AND ls.status = 'active'
         AND l.status = 'active'
       LIMIT 1;`,
      [orgId, spaceId],
    );
    if (leaseRes.rows.length > 0) {
      throw new ConflictException(
        'This space is allocated to an active lease. End the lease first.',
      );
    }
  }

  private async releaseSpaceInTx(
    client: pg.PoolClient,
    orgId: string,
    spaceId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE spaces SET status = 'available', updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2 AND status != 'inactive';`,
      [orgId, spaceId],
    );
  }

  private async syncRoomSpaceStatusInTx(
    client: pg.PoolClient,
    orgId: string,
    roomId: string,
  ): Promise<void> {
    const roomRes = await client.query<{
      space_id: string | null;
      operational_status: string;
      housekeeping_status: string;
    }>(
      `SELECT space_id, operational_status, housekeeping_status
       FROM dorm_rooms
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, roomId],
    );
    const room = roomRes.rows[0];
    if (!room?.space_id) return;

    const activeRes = await client.query(
      `SELECT 1
       FROM dorm_allocations da
       JOIN dorm_beds db ON db.id = da.bed_id
       WHERE db.organization_id = $1
         AND db.dorm_room_id = $2
         AND da.status = 'active'
       LIMIT 1;`,
      [orgId, roomId],
    );
    const nextStatus =
      room.operational_status === 'maintenance' ||
      room.housekeeping_status === 'out_of_order'
        ? 'maintenance'
        : room.operational_status === 'occupied' || activeRes.rows.length > 0
          ? 'occupied'
          : 'available';
    await client.query(
      `UPDATE spaces SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $2 AND id = $3 AND status != 'inactive';`,
      [nextStatus, orgId, room.space_id],
    );
  }

  private async syncBedRoomSpaceStatusInTx(
    client: pg.PoolClient,
    orgId: string,
    bedId: string,
  ): Promise<void> {
    const bedRes = await client.query<{ dorm_room_id: string }>(
      `SELECT dorm_room_id FROM dorm_beds
       WHERE organization_id = $1 AND id = $2;`,
      [orgId, bedId],
    );
    if (bedRes.rows[0]) {
      await this.syncRoomSpaceStatusInTx(
        client,
        orgId,
        bedRes.rows[0].dorm_room_id,
      );
    }
  }

  private readonly roomSelectSql = `
    SELECT
      dr.id,
      dr.organization_id AS "organizationId",
      dr.business_id AS "businessId",
      dr.space_id AS "spaceId",
      dr.room_number AS "roomNumber",
      dr.room_name AS "roomName",
      s.identifier AS "spaceIdentifier",
      s.display_name AS "spaceDisplayName",
      p.id AS "propertyId",
      p.name AS "propertyName",
      b.id AS "buildingId",
      b.name AS "buildingName",
      f.id AS "floorId",
      f.name AS "floorName",
      dr.gender_policy AS "genderPolicy",
      dr.operational_status AS "operationalStatus",
      dr.housekeeping_status AS "housekeepingStatus",
      dr.notes,
      (
        SELECT COUNT(*)::int
        FROM dorm_beds db
        WHERE db.organization_id = dr.organization_id AND db.dorm_room_id = dr.id
      ) AS "bedCount",
      dr.created_at AS "createdAt",
      dr.updated_at AS "updatedAt"
    FROM dorm_rooms dr
    LEFT JOIN spaces s ON s.id = dr.space_id
    LEFT JOIN floors f ON f.id = s.floor_id
    LEFT JOIN buildings b ON b.id = f.building_id
    LEFT JOIN properties p ON p.id = b.property_id
  `;

  async getUnconfiguredSpaces(orgId: string): Promise<Space[]> {
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        s.id,
        s.organization_id AS "organizationId",
        s.floor_id AS "floorId",
        s.identifier,
        s.display_name AS "displayName",
        s.space_type AS "spaceType",
        s.status,
        s.area_sqft AS "areaSqFt",
        s.notes,
        f.name AS "floorName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        s.created_at AS "createdAt",
        s.updated_at AS "updatedAt"
      FROM spaces s
      JOIN floors f ON f.id = s.floor_id
      JOIN buildings b ON b.id = f.building_id
      JOIN properties p ON p.id = b.property_id
      WHERE s.organization_id = $1
        AND s.space_type IN ('accommodation', 'lodge_room', 'dorm_bed')
        AND s.status != 'inactive'
        AND NOT EXISTS (
          SELECT 1 FROM dorm_rooms dr
          WHERE dr.organization_id = s.organization_id AND dr.space_id = s.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM lodge_rooms lr
          WHERE lr.organization_id = s.organization_id AND lr.space_id = s.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM business_space_assignments bsa
          WHERE bsa.organization_id = s.organization_id
            AND bsa.space_id = s.id
            AND bsa.status = 'active'
        )
        AND NOT EXISTS (
          SELECT 1 FROM lease_spaces ls
          JOIN leases l ON l.id = ls.lease_id
          WHERE ls.organization_id = s.organization_id
            AND ls.space_id = s.id
            AND ls.status = 'active'
            AND l.status = 'active'
        )
      ORDER BY p.name ASC, b.name ASC, f.sort_order ASC, s.identifier ASC;`,
      [orgId],
    );
    return res.rows as Space[];
  }

  async getRooms(
    orgId: string,
    filters?: {
      propertyId?: string;
      businessId?: string;
      operationalStatus?: DormOperationalStatus;
      housekeepingStatus?: DormHousekeepingStatus;
      genderPolicy?: DormGenderPolicy;
      updatedSince?: string;
    },
  ): Promise<DormRoom[]> {
    const where: string[] = [
      'dr.organization_id = $1',
      "(s.id IS NULL OR s.status != 'inactive')",
    ];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.propertyId) {
      where.push(`p.id = $${idx++}`);
      params.push(filters.propertyId);
    }
    if (filters?.businessId) {
      where.push(`dr.business_id = $${idx++}`);
      params.push(filters.businessId);
    }
    if (filters?.operationalStatus) {
      where.push(`dr.operational_status = $${idx++}`);
      params.push(filters.operationalStatus);
    }
    if (filters?.housekeepingStatus) {
      where.push(`dr.housekeeping_status = $${idx++}`);
      params.push(filters.housekeepingStatus);
    }
    if (filters?.genderPolicy) {
      where.push(`dr.gender_policy = $${idx++}`);
      params.push(filters.genderPolicy);
    }
    if (filters?.updatedSince?.trim()) {
      const dt = new Date(filters.updatedSince.trim());
      if (!Number.isNaN(dt.getTime())) {
        where.push(`dr.updated_at >= $${idx++}::timestamptz`);
        params.push(dt.toISOString());
      }
    }

    const res = await this.db.tenantQuery(
      orgId,
      `${this.roomSelectSql}
       WHERE ${where.join(' AND ')}
       ORDER BY COALESCE(p.name, '') ASC, COALESCE(b.name, '') ASC, COALESCE(f.sort_order, 0) ASC,
         COALESCE(s.identifier, dr.room_number, dr.room_name, dr.id) ASC;`,
      params,
    );
    return res.rows.map((r) => this.mapRoomRow(r));
  }

  async getRoomById(orgId: string, id: string): Promise<DormRoom> {
    const res = await this.db.tenantQuery(
      orgId,
      `${this.roomSelectSql}
       WHERE dr.organization_id = $1 AND dr.id = $2
       LIMIT 1;`,
      [orgId, id],
    );
    if (res.rows.length === 0) {
      throw new NotFoundException(`Dormitory room '${id}' not found.`);
    }
    return this.mapRoomRow(res.rows[0]);
  }

  async getRoomScope(
    orgId: string,
    roomId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT dr.business_id, b.property_id
       FROM dorm_rooms dr
       LEFT JOIN spaces s ON s.id = dr.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE dr.organization_id = $1 AND dr.id = $2
       LIMIT 1;`,
      [orgId, roomId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }

  async configureRoom(
    orgId: string,
    dto: ConfigureDormRoomDto,
  ): Promise<DormRoom> {
    if (!dto.spaceId?.trim() && !dto.roomNumber?.trim()) {
      throw new BadRequestException(
        'Either spaceId or roomNumber is required.',
      );
    }

    const roomId = await this.db.tenantTransaction(orgId, async (client) => {
      const spaceId = dto.spaceId?.trim() || null;
      const roomNumber = dto.roomNumber?.trim() || null;
      const roomName = dto.roomName?.trim() || null;
      const businessId = dto.businessId?.trim() || null;

      if (businessId) {
        await this.validateBusinessInTx(client, orgId, businessId);
      }

      if (spaceId) {
        await this.assertSpaceLinkableInTx(client, orgId, spaceId);
      } else if (roomNumber) {
        const dupRes = await client.query<{ id: string }>(
          `SELECT id FROM dorm_rooms
           WHERE organization_id = $1 AND space_id IS NULL AND room_number = $2;`,
          [orgId, roomNumber],
        );
        if (dupRes.rows.length > 0) {
          throw new ConflictException(
            `Standalone dormitory room '${roomNumber}' already exists.`,
          );
        }
      }

      const id = `drm-${crypto.randomUUID().slice(0, 12)}`;
      await client.query(
        `INSERT INTO dorm_rooms (
          id, organization_id, business_id, space_id, room_number, room_name,
          gender_policy, operational_status, housekeeping_status, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          id,
          orgId,
          businessId,
          spaceId,
          roomNumber,
          roomName,
          dto.genderPolicy ?? 'mixed',
          dto.operationalStatus ?? 'available',
          dto.housekeepingStatus ?? 'clean',
          dto.notes?.trim() || null,
        ],
      );

      if (spaceId) {
        await this.syncRoomSpaceStatusInTx(client, orgId, id);
      }
      return id;
    });

    return this.getRoomById(orgId, roomId);
  }

  async updateRoom(
    orgId: string,
    id: string,
    dto: UpdateDormRoomDto,
  ): Promise<DormRoom> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query<{
        id: string;
        business_id: string | null;
        space_id: string | null;
        room_number: string | null;
        operational_status: DormOperationalStatus;
        housekeeping_status: DormHousekeepingStatus;
      }>(
        `SELECT id, business_id, space_id, room_number,
                operational_status, housekeeping_status
         FROM dorm_rooms
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory room '${id}' not found.`);
      }
      const existing = existingRes.rows[0];

      const nextSpaceId =
        dto.spaceId === undefined
          ? existing.space_id
          : dto.spaceId?.trim() || null;
      const nextBusinessId =
        dto.businessId === undefined
          ? existing.business_id
          : dto.businessId?.trim() || null;
      const nextRoomNumber =
        dto.roomNumber === undefined
          ? existing.room_number
          : dto.roomNumber?.trim() || null;
      const spaceChanged = nextSpaceId !== existing.space_id;
      const businessChanged = nextBusinessId !== existing.business_id;

      if (spaceChanged) {
        const activeAlloc = await client.query(
          `SELECT 1
           FROM dorm_allocations da
           JOIN dorm_beds db ON db.id = da.bed_id
           WHERE db.organization_id = $1
             AND db.dorm_room_id = $2
             AND da.status IN ('active', 'reserved')
           LIMIT 1;`,
          [orgId, id],
        );
        if (activeAlloc.rows.length > 0) {
          throw new ConflictException(
            'Cannot change or unlink the room space while it has active or reserved bed allocations.',
          );
        }
        if (nextSpaceId) {
          await this.assertSpaceLinkableInTx(client, orgId, nextSpaceId, id);
        }
      }
      if (businessChanged && nextBusinessId) {
        await this.validateBusinessInTx(client, orgId, nextBusinessId);
      }

      if (
        nextSpaceId === null &&
        nextRoomNumber &&
        nextRoomNumber !== existing.room_number
      ) {
        const dupRes = await client.query<{ id: string }>(
          `SELECT id FROM dorm_rooms
           WHERE organization_id = $1 AND space_id IS NULL
             AND room_number = $2 AND id != $3;`,
          [orgId, nextRoomNumber, id],
        );
        if (dupRes.rows.length > 0) {
          throw new ConflictException(
            `Standalone dormitory room '${nextRoomNumber}' already exists.`,
          );
        }
      }

      const fields: string[] = [];
      const values: unknown[] = [];
      let idx = 1;
      if (dto.spaceId !== undefined) {
        fields.push(`space_id = $${idx++}`);
        values.push(nextSpaceId);
      }
      if (dto.businessId !== undefined) {
        fields.push(`business_id = $${idx++}`);
        values.push(nextBusinessId);
      }
      if (dto.roomNumber !== undefined) {
        fields.push(`room_number = $${idx++}`);
        values.push(nextRoomNumber);
      }
      if (dto.roomName !== undefined) {
        fields.push(`room_name = $${idx++}`);
        values.push(dto.roomName?.trim() || null);
      }
      if (dto.genderPolicy !== undefined) {
        fields.push(`gender_policy = $${idx++}`);
        values.push(dto.genderPolicy);
      }
      if (dto.operationalStatus !== undefined) {
        fields.push(`operational_status = $${idx++}`);
        values.push(dto.operationalStatus);
      }
      if (dto.housekeepingStatus !== undefined) {
        fields.push(`housekeeping_status = $${idx++}`);
        values.push(dto.housekeepingStatus);
      }
      if (dto.notes !== undefined) {
        fields.push(`notes = $${idx++}`);
        values.push(dto.notes?.trim() || null);
      }

      if (fields.length > 0) {
        fields.push('updated_at = CURRENT_TIMESTAMP');
        values.push(orgId, id);
        await client.query(
          `UPDATE dorm_rooms SET ${fields.join(', ')}
           WHERE organization_id = $${idx++} AND id = $${idx++};`,
          values,
        );
      }

      if (spaceChanged && existing.space_id) {
        await this.releaseSpaceInTx(client, orgId, existing.space_id);
      }
      if (nextSpaceId) {
        await this.syncRoomSpaceStatusInTx(client, orgId, id);
      }
    });

    return this.getRoomById(orgId, id);
  }

  async deleteRoom(orgId: string, id: string): Promise<void> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const roomRes = await client.query<{
        id: string;
        space_id: string | null;
      }>(
        `SELECT id, space_id FROM dorm_rooms
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      if (roomRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory room '${id}' not found.`);
      }
      const bedsRes = await client.query(
        `SELECT 1 FROM dorm_beds
         WHERE organization_id = $1 AND dorm_room_id = $2
         LIMIT 1;`,
        [orgId, id],
      );
      if (bedsRes.rows.length > 0) {
        throw new ConflictException(
          'Cannot delete this dormitory room because it still contains beds. Move or remove those beds first.',
        );
      }
      const spaceId = roomRes.rows[0].space_id;
      await client.query(
        `DELETE FROM dorm_rooms WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );
      if (spaceId) {
        await this.releaseSpaceInTx(client, orgId, spaceId);
      }
    });
  }

  async getBeds(
    orgId: string,
    filters?: {
      propertyId?: string;
      businessId?: string;
      buildingId?: string;
      floorId?: string;
      dormRoomId?: string;
      operationalStatus?: DormOperationalStatus;
      housekeepingStatus?: DormHousekeepingStatus;
      genderPolicy?: DormGenderPolicy;
      search?: string;
      updatedSince?: string;
    },
  ): Promise<DormBed[]> {
    const where: string[] = [
      'db.organization_id = $1',
      "(s.id IS NULL OR s.status != 'inactive')",
    ];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.propertyId) {
      where.push(`p.id = $${idx++}`);
      params.push(filters.propertyId);
    }
    if (filters?.businessId) {
      where.push(`dr.business_id = $${idx++}`);
      params.push(filters.businessId);
    }
    if (filters?.buildingId) {
      where.push(`b.id = $${idx++}`);
      params.push(filters.buildingId);
    }
    if (filters?.floorId) {
      where.push(`f.id = $${idx++}`);
      params.push(filters.floorId);
    }
    if (filters?.dormRoomId) {
      where.push(`db.dorm_room_id = $${idx++}`);
      params.push(filters.dormRoomId);
    }
    if (filters?.operationalStatus) {
      where.push(`db.operational_status = $${idx++}`);
      params.push(filters.operationalStatus);
    }
    if (filters?.housekeepingStatus) {
      where.push(`db.housekeeping_status = $${idx++}`);
      params.push(filters.housekeepingStatus);
    }
    if (filters?.genderPolicy) {
      where.push(`db.gender_policy = $${idx++}`);
      params.push(filters.genderPolicy);
    }
    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        `(COALESCE(db.bed_identifier, '') ILIKE $${idx} OR COALESCE(db.bed_name, '') ILIKE $${idx} OR COALESCE(dr.room_name, '') ILIKE $${idx} OR COALESCE(dr.room_number, '') ILIKE $${idx} OR COALESCE(f.name, '') ILIKE $${idx} OR COALESCE(b.name, '') ILIKE $${idx})`,
      );
      params.push(q);
      idx += 1;
    }
    if (filters?.updatedSince?.trim()) {
      const dt = new Date(filters.updatedSince.trim());
      if (!Number.isNaN(dt.getTime())) {
        where.push(`db.updated_at >= $${idx++}::timestamptz`);
        params.push(dt.toISOString());
      }
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        db.id,
        db.organization_id AS "organizationId",
        dr.business_id AS "businessId",
        dr.space_id AS "spaceId",
        db.dorm_room_id AS "dormRoomId",
        db.bed_identifier AS "bedIdentifier",
        db.bed_name AS "bedName",
        s.identifier AS "spaceIdentifier",
        s.display_name AS "spaceDisplayName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        f.id AS "floorId",
        f.name AS "floorName",
        dr.room_number AS "roomNumber",
        dr.room_name AS "roomName",
        COALESCE(NULLIF(dr.room_name, ''), NULLIF(dr.room_number, ''), NULLIF(s.identifier, ''), 'General Dorm') AS "roomLabel",
        db.bed_type AS "bedType",
        db.gender_policy AS "genderPolicy",
        db.monthly_fee_paise AS "monthlyFeePaise",
        db.weekly_fee_paise AS "weeklyFeePaise",
        db.daily_fee_paise AS "dailyFeePaise",
        db.security_deposit_paise AS "securityDepositPaise",
        db.is_sellable AS "isSellable",
        db.operational_status AS "operationalStatus",
        db.housekeeping_status AS "housekeepingStatus",
        db.notes,
        active_alloc.id AS "activeAllocationId",
        active_res.name AS "activeResidentName",
        db.created_at AS "createdAt",
        db.updated_at AS "updatedAt"
      FROM dorm_beds db
      JOIN dorm_rooms dr
        ON dr.id = db.dorm_room_id AND dr.organization_id = db.organization_id
      LEFT JOIN spaces s ON s.id = dr.space_id
      LEFT JOIN floors f ON f.id = s.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      LEFT JOIN dorm_allocations active_alloc
        ON active_alloc.bed_id = db.id AND active_alloc.status = 'active'
      LEFT JOIN dorm_residents active_res
        ON active_res.id = active_alloc.resident_id
      WHERE ${where.join(' AND ')}
      ORDER BY COALESCE(p.name, '') ASC, COALESCE(dr.room_name, dr.room_number, '') ASC,
        COALESCE(s.identifier, db.bed_identifier, db.id) ASC;`,
      params,
    );

    return res.rows.map((r) => this.mapBedRow(r));
  }

  async getBedById(orgId: string, id: string): Promise<DormBed> {
    const beds = await this.getBeds(orgId);
    const found = beds.find((b) => b.id === id);
    if (!found) {
      throw new NotFoundException(`Dormitory bed '${id}' not found.`);
    }
    return found;
  }

  async getAvailableBeds(
    orgId: string,
    startDate: string,
    endDate?: string,
    filters?: {
      propertyId?: string;
      buildingId?: string;
      floorId?: string;
      dormRoomId?: string;
      genderPolicy?: DormGenderPolicy;
      housekeepingStatus?: DormHousekeepingStatus;
      search?: string;
    },
  ): Promise<DormBed[]> {
    parseYmd(startDate);
    if (endDate) {
      parseYmd(endDate);
      if (endDate < startDate) {
        throw new BadRequestException(
          'endDate cannot be earlier than startDate.',
        );
      }
    }

    const where: string[] = [
      'db.organization_id = $1',
      "(s.id IS NULL OR s.status != 'inactive')",
      'db.is_sellable = TRUE',
      "db.operational_status != 'maintenance'",
      "db.housekeeping_status != 'out_of_order'",
      `NOT EXISTS (
        SELECT 1 FROM dorm_allocations da
        WHERE da.organization_id = db.organization_id
          AND da.bed_id = db.id
          AND da.status IN ('active', 'reserved')
          AND ($3::date IS NULL OR da.start_date <= $3::date)
          AND (da.end_date IS NULL OR da.end_date >= $2::date)
      )`,
    ];
    const params: unknown[] = [orgId, startDate, endDate ?? null];
    let idx = 4;

    if (filters?.propertyId) {
      where.push(`p.id = $${idx++}`);
      params.push(filters.propertyId);
    }
    if (filters?.buildingId) {
      where.push(`b.id = $${idx++}`);
      params.push(filters.buildingId);
    }
    if (filters?.floorId) {
      where.push(`f.id = $${idx++}`);
      params.push(filters.floorId);
    }
    if (filters?.dormRoomId) {
      where.push(`db.dorm_room_id = $${idx++}`);
      params.push(filters.dormRoomId);
    }
    if (filters?.genderPolicy) {
      where.push(`db.gender_policy = $${idx++}`);
      params.push(filters.genderPolicy);
    }
    if (filters?.housekeepingStatus) {
      where.push(`db.housekeeping_status = $${idx++}`);
      params.push(filters.housekeepingStatus);
    }
    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        `(COALESCE(db.bed_identifier, '') ILIKE $${idx} OR COALESCE(db.bed_name, '') ILIKE $${idx} OR COALESCE(dr.room_name, '') ILIKE $${idx} OR COALESCE(dr.room_number, '') ILIKE $${idx} OR COALESCE(f.name, '') ILIKE $${idx} OR COALESCE(b.name, '') ILIKE $${idx})`,
      );
      params.push(q);
      idx += 1;
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        db.id,
        db.organization_id AS "organizationId",
        dr.business_id AS "businessId",
        dr.space_id AS "spaceId",
        db.dorm_room_id AS "dormRoomId",
        db.bed_identifier AS "bedIdentifier",
        db.bed_name AS "bedName",
        s.identifier AS "spaceIdentifier",
        s.display_name AS "spaceDisplayName",
        p.id AS "propertyId",
        p.name AS "propertyName",
        b.id AS "buildingId",
        b.name AS "buildingName",
        f.id AS "floorId",
        f.name AS "floorName",
        dr.room_number AS "roomNumber",
        dr.room_name AS "roomName",
        COALESCE(NULLIF(dr.room_name, ''), NULLIF(dr.room_number, ''), NULLIF(s.identifier, ''), 'General Dorm') AS "roomLabel",
        db.bed_type AS "bedType",
        db.gender_policy AS "genderPolicy",
        db.monthly_fee_paise AS "monthlyFeePaise",
        db.weekly_fee_paise AS "weeklyFeePaise",
        db.daily_fee_paise AS "dailyFeePaise",
        db.security_deposit_paise AS "securityDepositPaise",
        db.is_sellable AS "isSellable",
        db.operational_status AS "operationalStatus",
        db.housekeeping_status AS "housekeepingStatus",
        db.notes,
        NULL::text AS "activeAllocationId",
        NULL::text AS "activeResidentName",
        db.created_at AS "createdAt",
        db.updated_at AS "updatedAt"
      FROM dorm_beds db
      JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
      LEFT JOIN spaces s ON s.id = dr.space_id
      LEFT JOIN floors f ON f.id = s.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      WHERE ${where.join(' AND ')}
      ORDER BY COALESCE(p.name, '') ASC, COALESCE(b.name, '') ASC, COALESCE(f.sort_order, 0) ASC, "roomLabel" ASC, COALESCE(db.bed_identifier, db.id) ASC;`,
      params,
    );

    return res.rows.map((r) => this.mapBedRow(r));
  }

  async getFloorAvailability(
    orgId: string,
    query?: {
      startDate?: string;
      endDate?: string;
      propertyId?: string;
      buildingId?: string;
    },
  ) {
    const startDate = query?.startDate ?? getTodayKolkata();
    parseYmd(startDate);
    if (query?.endDate) {
      parseYmd(query.endDate);
      if (query.endDate < startDate) {
        throw new BadRequestException(
          'endDate cannot be earlier than startDate.',
        );
      }
    }

    const where: string[] = [
      'db.organization_id = $1',
      "(s.id IS NULL OR s.status != 'inactive')",
    ];
    const params: unknown[] = [orgId, startDate, query?.endDate ?? null];
    let idx = 4;
    if (query?.propertyId) {
      where.push(`p.id = $${idx++}`);
      params.push(query.propertyId);
    }
    if (query?.buildingId) {
      where.push(`b.id = $${idx++}`);
      params.push(query.buildingId);
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        dr.business_id AS "businessId",
        p.id AS "propertyId",
        COALESCE(p.name, 'Standalone Dorm') AS "propertyName",
        b.id AS "buildingId",
        COALESCE(b.name, 'Standalone') AS "buildingName",
        f.id AS "floorId",
        COALESCE(f.name, 'Unassigned Floor') AS "floorName",
        COALESCE(f.sort_order, 0) AS "sortOrder",
        COUNT(*)::int AS total,
        COUNT(*) FILTER (
          WHERE db.is_sellable = TRUE
            AND db.operational_status != 'maintenance'
            AND db.housekeeping_status != 'out_of_order'
            AND NOT EXISTS (
              SELECT 1 FROM dorm_allocations da
              WHERE da.organization_id = db.organization_id
                AND da.bed_id = db.id
                AND da.status IN ('active', 'reserved')
                AND ($3::date IS NULL OR da.start_date <= $3::date)
                AND (da.end_date IS NULL OR da.end_date >= $2::date)
            )
        )::int AS available,
        COUNT(*) FILTER (
          WHERE db.is_sellable = TRUE
            AND db.operational_status != 'maintenance'
            AND db.housekeeping_status = 'clean'
            AND NOT EXISTS (
              SELECT 1 FROM dorm_allocations da
              WHERE da.organization_id = db.organization_id
                AND da.bed_id = db.id
                AND da.status IN ('active', 'reserved')
                AND ($3::date IS NULL OR da.start_date <= $3::date)
                AND (da.end_date IS NULL OR da.end_date >= $2::date)
            )
        )::int AS "cleanAvailable",
        COUNT(*) FILTER (WHERE db.operational_status = 'occupied')::int AS occupied,
        COUNT(*) FILTER (WHERE db.housekeeping_status = 'dirty')::int AS dirty,
        COUNT(*) FILTER (WHERE db.operational_status = 'maintenance' OR db.housekeeping_status = 'out_of_order')::int AS maintenance
      FROM dorm_beds db
      JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
      LEFT JOIN spaces s ON s.id = dr.space_id
      LEFT JOIN floors f ON f.id = s.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      WHERE ${where.join(' AND ')}
      GROUP BY dr.business_id, p.id, p.name, b.id, b.name, f.id, f.name, f.sort_order
      ORDER BY "propertyName" ASC, "buildingName" ASC, "sortOrder" ASC, "floorName" ASC;`,
      params,
    );

    return res.rows.map((r) => ({
      businessId: (r.businessId as string | null) ?? null,
      propertyId: (r.propertyId as string | null) ?? null,
      propertyName: String(r.propertyName),
      buildingId: (r.buildingId as string | null) ?? null,
      buildingName: String(r.buildingName),
      floorId: (r.floorId as string | null) ?? null,
      floorName: String(r.floorName),
      total: Number(r.total ?? 0),
      available: Number(r.available ?? 0),
      cleanAvailable: Number(r.cleanAvailable ?? 0),
      occupied: Number(r.occupied ?? 0),
      dirty: Number(r.dirty ?? 0),
      maintenance: Number(r.maintenance ?? 0),
    }));
  }

  async configureBed(
    orgId: string,
    dto: ConfigureDormBedDto,
  ): Promise<DormBed> {
    if (!dto.bedIdentifier?.trim()) {
      throw new BadRequestException(
        'bedIdentifier is required for a dormitory bed.',
      );
    }

    const bedId = await this.db.tenantTransaction(orgId, async (client) => {
      const roomId = dto.dormRoomId.trim();
      const roomRes = await client.query<{
        id: string;
        gender_policy: DormGenderPolicy;
      }>(
        `SELECT id, gender_policy FROM dorm_rooms
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, roomId],
      );
      if (roomRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory room '${roomId}' not found.`);
      }
      const room = roomRes.rows[0];

      const bedIdentifier = dto.bedIdentifier!.trim();
      const bedName = dto.bedName?.trim() || null;

      const dupRes = await client.query<{ id: string }>(
        `SELECT id FROM dorm_beds
         WHERE organization_id = $1 AND dorm_room_id = $2 AND bed_identifier = $3;`,
        [orgId, roomId, bedIdentifier],
      );
      if (dupRes.rows.length > 0) {
        throw new ConflictException(
          `Bed '${bedIdentifier}' already exists in this dormitory room.`,
        );
      }

      const id = `dbed-${crypto.randomUUID().slice(0, 12)}`;
      await client.query(
        `INSERT INTO dorm_beds (
          id, organization_id, dorm_room_id, bed_identifier, bed_name,
          bed_type, gender_policy,
          monthly_fee_paise, weekly_fee_paise, daily_fee_paise, security_deposit_paise,
          is_sellable, operational_status, housekeeping_status, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15);`,
        [
          id,
          orgId,
          roomId,
          bedIdentifier,
          bedName,
          dto.bedType ?? 'single',
          dto.genderPolicy ?? room.gender_policy ?? 'mixed',
          dto.monthlyFeePaise ?? 0,
          dto.weeklyFeePaise ?? 0,
          dto.dailyFeePaise ?? 0,
          dto.securityDepositPaise ?? 0,
          dto.isSellable ?? true,
          dto.operationalStatus ?? 'available',
          dto.housekeepingStatus ?? 'clean',
          dto.notes?.trim() || null,
        ],
      );

      await this.syncRoomSpaceStatusInTx(client, orgId, roomId);
      return id;
    });

    return this.getBedById(orgId, bedId);
  }

  async updateBed(
    orgId: string,
    id: string,
    dto: UpdateDormBedDto,
  ): Promise<DormBed> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query<{
        id: string;
        dorm_room_id: string;
        bed_identifier: string | null;
        operational_status: DormOperationalStatus;
        housekeeping_status: DormHousekeepingStatus;
      }>(
        `SELECT id, dorm_room_id, bed_identifier, operational_status, housekeeping_status
         FROM dorm_beds WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory bed '${id}' not found.`);
      }
      const existing = existingRes.rows[0];

      if (
        dto.operationalStatus &&
        dto.operationalStatus !== existing.operational_status
      ) {
        const activeAlloc = await client.query(
          `SELECT id FROM dorm_allocations
           WHERE organization_id = $1 AND bed_id = $2 AND status = 'active' LIMIT 1;`,
          [orgId, id],
        );
        if (
          activeAlloc.rows.length > 0 &&
          dto.operationalStatus !== 'occupied'
        ) {
          throw new ConflictException(
            'Cannot change operational status away from occupied while a resident is allocated.',
          );
        }
      }

      const nextRoomId =
        dto.dormRoomId === undefined
          ? existing.dorm_room_id
          : dto.dormRoomId.trim();
      const nextBedIdentifier =
        dto.bedIdentifier === undefined
          ? existing.bed_identifier
          : dto.bedIdentifier?.trim() || null;

      if (nextRoomId !== existing.dorm_room_id) {
        const roomRes = await client.query<{ id: string }>(
          `SELECT id FROM dorm_rooms WHERE organization_id = $1 AND id = $2;`,
          [orgId, nextRoomId],
        );
        if (roomRes.rows.length === 0) {
          throw new NotFoundException(
            `Dormitory room '${nextRoomId}' not found.`,
          );
        }
      }

      if (
        (nextRoomId !== existing.dorm_room_id ||
          nextBedIdentifier !== existing.bed_identifier) &&
        nextBedIdentifier
      ) {
        const dupRes = await client.query<{ id: string }>(
          `SELECT id FROM dorm_beds
           WHERE organization_id = $1
             AND dorm_room_id = $2
             AND bed_identifier = $3
             AND id != $4;`,
          [orgId, nextRoomId, nextBedIdentifier, id],
        );
        if (dupRes.rows.length > 0) {
          throw new ConflictException(
            `Bed '${nextBedIdentifier}' already exists in this dormitory room.`,
          );
        }
      }

      const fields: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      if (dto.dormRoomId !== undefined) {
        fields.push(`dorm_room_id = $${idx++}`);
        values.push(nextRoomId);
      }
      if (dto.bedIdentifier !== undefined) {
        fields.push(`bed_identifier = $${idx++}`);
        values.push(nextBedIdentifier);
      }
      if (dto.bedName !== undefined) {
        fields.push(`bed_name = $${idx++}`);
        values.push(dto.bedName?.trim() || null);
      }
      if (dto.bedType !== undefined) {
        fields.push(`bed_type = $${idx++}`);
        values.push(dto.bedType);
      }
      if (dto.genderPolicy !== undefined) {
        fields.push(`gender_policy = $${idx++}`);
        values.push(dto.genderPolicy);
      }
      if (dto.monthlyFeePaise !== undefined) {
        fields.push(`monthly_fee_paise = $${idx++}`);
        values.push(dto.monthlyFeePaise);
      }
      if (dto.weeklyFeePaise !== undefined) {
        fields.push(`weekly_fee_paise = $${idx++}`);
        values.push(dto.weeklyFeePaise);
      }
      if (dto.dailyFeePaise !== undefined) {
        fields.push(`daily_fee_paise = $${idx++}`);
        values.push(dto.dailyFeePaise);
      }
      if (dto.securityDepositPaise !== undefined) {
        fields.push(`security_deposit_paise = $${idx++}`);
        values.push(dto.securityDepositPaise);
      }
      if (dto.isSellable !== undefined) {
        fields.push(`is_sellable = $${idx++}`);
        values.push(dto.isSellable);
      }
      if (dto.operationalStatus !== undefined) {
        fields.push(`operational_status = $${idx++}`);
        values.push(dto.operationalStatus);
      }
      if (dto.housekeepingStatus !== undefined) {
        fields.push(`housekeeping_status = $${idx++}`);
        values.push(dto.housekeepingStatus);
      }
      if (dto.notes !== undefined) {
        fields.push(`notes = $${idx++}`);
        values.push(dto.notes?.trim() || null);
      }

      if (fields.length > 0) {
        fields.push('updated_at = CURRENT_TIMESTAMP');
        values.push(orgId, id);
        await client.query(
          `UPDATE dorm_beds SET ${fields.join(', ')}
           WHERE organization_id = $${idx++} AND id = $${idx++};`,
          values,
        );
      }

      await this.syncRoomSpaceStatusInTx(client, orgId, nextRoomId);
      if (nextRoomId !== existing.dorm_room_id) {
        await this.syncRoomSpaceStatusInTx(
          client,
          orgId,
          existing.dorm_room_id,
        );
      }
    });

    return this.getBedById(orgId, id);
  }

  async deleteBed(orgId: string, id: string): Promise<void> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const bedRes = await client.query<{ id: string; dorm_room_id: string }>(
        `SELECT id, dorm_room_id FROM dorm_beds
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      if (bedRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory bed '${id}' not found.`);
      }
      const allocRes = await client.query(
        `SELECT 1 FROM dorm_allocations
         WHERE organization_id = $1 AND bed_id = $2
         LIMIT 1;`,
        [orgId, id],
      );
      if (allocRes.rows.length > 0) {
        throw new ConflictException(
          'Cannot delete this bed because it has allocation records that must be preserved.',
        );
      }
      const roomId = bedRes.rows[0].dorm_room_id;
      await client.query(
        `DELETE FROM dorm_beds WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );
      await this.syncRoomSpaceStatusInTx(client, orgId, roomId);
    });
  }

  async getResidents(
    orgId: string,
    search?: string,
    scope?: { businessIds: 'all' | string[]; propertyIds: 'all' | string[] },
    updatedSince?: string,
  ): Promise<DormResident[]> {
    const where: string[] = ['r.organization_id = $1'];
    const params: unknown[] = [orgId];
    if (search?.trim()) {
      const trimmed = search.trim();
      const norm = normalizeIdValue(trimmed);
      const orClauses = [
        `r.name ILIKE $${params.length + 1}`,
        `COALESCE(r.phone, '') ILIKE $${params.length + 1}`,
      ];
      params.push(`%${trimmed}%`);
      if (this.piiCrypto && norm.length >= 6) {
        orClauses.push(`r.id_proof_hash = $${params.length + 1}`);
        params.push(this.piiCrypto.hashForLookup(norm));
      }
      if (norm.length === 4 && /\d/.test(norm)) {
        orClauses.push(`r.id_proof_last4 = $${params.length + 1}`);
        params.push(norm);
      }
      where.push(`(${orClauses.join(' OR ')})`);
    }
    if (updatedSince?.trim()) {
      const dt = new Date(updatedSince.trim());
      if (!Number.isNaN(dt.getTime())) {
        where.push(`r.updated_at >= $${params.length + 1}::timestamptz`);
        params.push(dt.toISOString());
      }
    }

    if (scope && (scope.businessIds !== 'all' || scope.propertyIds !== 'all')) {
      const parts: string[] = [];
      if (scope.businessIds === 'all') {
        parts.push('scoped_room.business_id IS NOT NULL');
      } else if (scope.businessIds.length > 0) {
        parts.push(
          `scoped_room.business_id = ANY($${params.length + 1}::text[])`,
        );
        params.push(scope.businessIds);
      }
      if (scope.propertyIds === 'all') {
        parts.push('b2.property_id IS NOT NULL');
      } else if (scope.propertyIds.length > 0) {
        parts.push(`b2.property_id = ANY($${params.length + 1}::text[])`);
        params.push(scope.propertyIds);
      }
      if (parts.length === 0) return [];
      where.push(`EXISTS (
        SELECT 1
        FROM dorm_allocations scoped_alloc
        JOIN dorm_beds scoped_bed ON scoped_bed.id = scoped_alloc.bed_id
        JOIN dorm_rooms scoped_room ON scoped_room.id = scoped_bed.dorm_room_id
        LEFT JOIN spaces sp2 ON sp2.id = scoped_room.space_id
        LEFT JOIN floors fl2 ON fl2.id = sp2.floor_id
        LEFT JOIN buildings b2 ON b2.id = fl2.building_id
        WHERE scoped_alloc.resident_id = r.id
          AND scoped_alloc.organization_id = r.organization_id
          AND (${parts.join(' OR ')})
      )`);
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        r.id,
        r.organization_id AS "organizationId",
        r.name,
        r.phone,
        r.email,
        r.id_proof_type AS "idProofType",
        r.id_proof_masked AS "idProofMasked",
        r.id_proof_last4 AS "idProofLast4",
        (r.id_proof_encrypted IS NOT NULL OR r.id_proof_number IS NOT NULL) AS "hasEncryptedId",
        r.id_proof_number AS "idProofNumber",
        r.emergency_contact_name AS "emergencyContactName",
        r.emergency_contact_phone AS "emergencyContactPhone",
        r.guardian_or_org AS "guardianOrOrg",
        r.permanent_address AS "permanentAddress",
        r.notes,
        r.status,
        r.created_at AS "createdAt",
        r.updated_at AS "updatedAt",
        active_alloc.id AS "activeAllocationId",
        COALESCE(active_sp.identifier, active_bed.bed_identifier) AS "activeBedIdentifier",
        COUNT(all_alloc.id)::int AS "totalAllocationsCount"
      FROM dorm_residents r
      LEFT JOIN dorm_allocations active_alloc
        ON active_alloc.resident_id = r.id AND active_alloc.status = 'active'
      LEFT JOIN dorm_beds active_bed
        ON active_bed.id = active_alloc.bed_id
      LEFT JOIN dorm_rooms active_room
        ON active_room.id = active_bed.dorm_room_id
      LEFT JOIN spaces active_sp
        ON active_sp.id = active_room.space_id
      LEFT JOIN dorm_allocations all_alloc
        ON all_alloc.resident_id = r.id
      WHERE ${where.join(' AND ')}
      GROUP BY r.id, active_alloc.id, active_sp.identifier, active_bed.bed_identifier
      ORDER BY r.created_at DESC, r.name ASC;`,
      params,
    );

    return res.rows.map((r) => this.mapResidentRow(r));
  }

  async createResident(
    orgId: string,
    dto: CreateDormResidentDto,
  ): Promise<DormResident> {
    const idempotencyKey = dto.clientIdempotencyKey?.trim() || null;
    const payloadHash = idempotencyKey
      ? computePayloadHash({
          name: dto.name.trim(),
          phone: dto.phone?.trim() || null,
          idProofType: dto.idProofType?.trim() || null,
          idProofLast4: dto.idProofNumber
            ? normalizeIdValue(dto.idProofNumber).slice(-4)
            : null,
        })
      : null;

    if (idempotencyKey) {
      const existingRes = await this.db.tenantQuery(
        orgId,
        `SELECT id, organization_id AS "organizationId", name, phone, email,
                id_proof_type AS "idProofType", id_proof_masked AS "idProofMasked",
                id_proof_last4 AS "idProofLast4",
                (id_proof_encrypted IS NOT NULL OR id_proof_number IS NOT NULL) AS "hasEncryptedId",
                id_proof_number AS "idProofNumber",
                emergency_contact_name AS "emergencyContactName",
                emergency_contact_phone AS "emergencyContactPhone",
                guardian_or_org AS "guardianOrOrg",
                permanent_address AS "permanentAddress",
                notes, status, client_idempotency_payload_hash AS "payloadHash",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM dorm_residents
         WHERE organization_id = $1 AND client_idempotency_key = $2
         LIMIT 1;`,
        [orgId, idempotencyKey],
      );
      if (existingRes.rows[0]) {
        if (
          existingRes.rows[0].payloadHash &&
          existingRes.rows[0].payloadHash !== payloadHash
        ) {
          throw new ConflictException(
            'This idempotency key was already used for a different resident payload.',
          );
        }
        return this.mapResidentRow({
          ...existingRes.rows[0],
          activeAllocationId: null,
          activeBedIdentifier: null,
          totalAllocationsCount: 0,
        });
      }
    }

    const rawId = dto.idProofNumber?.trim() || null;
    const idProofType = dto.idProofType?.trim() || null;
    const enc =
      rawId && this.piiCrypto
        ? this.piiCrypto.encryptId(rawId, idProofType)
        : null;

    const id = `dres-${crypto.randomUUID().slice(0, 12)}`;
    const res = await this.db.tenantQuery(
      orgId,
      `INSERT INTO dorm_residents (
        id, organization_id, name, phone, email, id_proof_type, id_proof_number,
        id_proof_encrypted, id_proof_masked, id_proof_hash, id_proof_last4, id_key_version,
        emergency_contact_name, emergency_contact_phone, guardian_or_org, permanent_address, notes,
        client_idempotency_key, client_idempotency_payload_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      RETURNING id, organization_id AS "organizationId", name, phone, email,
                id_proof_type AS "idProofType", id_proof_masked AS "idProofMasked",
                id_proof_last4 AS "idProofLast4",
                (id_proof_encrypted IS NOT NULL OR id_proof_number IS NOT NULL) AS "hasEncryptedId",
                id_proof_number AS "idProofNumber",
                emergency_contact_name AS "emergencyContactName",
                emergency_contact_phone AS "emergencyContactPhone",
                guardian_or_org AS "guardianOrOrg",
                permanent_address AS "permanentAddress",
                notes, status, created_at AS "createdAt", updated_at AS "updatedAt";`,
      [
        id,
        orgId,
        dto.name.trim(),
        dto.phone?.trim() || null,
        dto.email?.trim() || null,
        idProofType,
        enc ? null : rawId,
        enc?.encrypted ?? null,
        enc?.masked ?? (rawId ? maskIdProofValue(rawId, idProofType) : null),
        enc?.hash ?? null,
        enc?.last4 ?? (rawId ? normalizeIdValue(rawId).slice(-4) : null),
        enc?.keyVersion ?? 1,
        dto.emergencyContactName?.trim() || null,
        dto.emergencyContactPhone?.trim() || null,
        dto.guardianOrOrg?.trim() || null,
        dto.permanentAddress?.trim() || null,
        dto.notes?.trim() || null,
        idempotencyKey,
        payloadHash,
      ],
    );
    return this.mapResidentRow({
      ...res.rows[0],
      activeAllocationId: null,
      activeBedIdentifier: null,
      totalAllocationsCount: 0,
    });
  }

  async revealResidentId(
    orgId: string,
    id: string,
    reason: string,
    user?: AuthenticatedUser,
  ): Promise<{
    idProofType: string | null;
    idProofNumber: string | null;
    idProofMasked: string | null;
    revealedAt: string;
  }> {
    const res = await this.db.tenantQuery<{
      id_proof_type: string | null;
      id_proof_encrypted: string | null;
      id_proof_masked: string | null;
      id_proof_last4: string | null;
      id_proof_number: string | null;
    }>(
      orgId,
      `SELECT id_proof_type, id_proof_encrypted, id_proof_masked, id_proof_last4, id_proof_number
       FROM dorm_residents
       WHERE organization_id = $1 AND id = $2
       LIMIT 1;`,
      [orgId, id],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`Dormitory resident '${id}' not found.`);
    }
    const plaintext = row.id_proof_encrypted
      ? this.piiCrypto
        ? this.piiCrypto.decryptId(row.id_proof_encrypted)
        : null
      : (row.id_proof_number ?? null);

    if (this.audit) {
      await this.audit.record({
        category: 'document',
        action: 'pii.id_revealed',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'dorm_resident',
        resourceId: id,
        metadata: {
          reason: reason.trim(),
          idProofType: row.id_proof_type,
          last4: row.id_proof_last4,
        },
      });
    }

    return {
      idProofType: row.id_proof_type,
      idProofNumber: plaintext,
      idProofMasked:
        row.id_proof_masked ??
        (plaintext ? maskIdProofValue(plaintext, row.id_proof_type) : null),
      revealedAt: new Date().toISOString(),
    };
  }

  async updateResident(
    orgId: string,
    id: string,
    dto: UpdateDormResidentDto,
  ): Promise<DormResident> {
    let effectiveIdProofType = dto.idProofType ?? null;
    if (dto.idProofNumber !== undefined && dto.idProofType === undefined) {
      const existingTypeRes = await this.db.tenantQuery<{
        id_proof_type: string | null;
      }>(
        orgId,
        `SELECT id_proof_type FROM dorm_residents
         WHERE organization_id = $1 AND id = $2
         LIMIT 1;`,
        [orgId, id],
      );
      effectiveIdProofType = existingTypeRes.rows[0]?.id_proof_type ?? null;
    }
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(dto.name.trim());
    }
    if (dto.phone !== undefined) {
      fields.push(`phone = $${idx++}`);
      values.push(dto.phone?.trim() || null);
    }
    if (dto.email !== undefined) {
      fields.push(`email = $${idx++}`);
      values.push(dto.email?.trim() || null);
    }
    if (dto.idProofType !== undefined) {
      fields.push(`id_proof_type = $${idx++}`);
      values.push(dto.idProofType?.trim() || null);
    }
    if (dto.idProofNumber !== undefined) {
      const rawId = dto.idProofNumber?.trim() || null;
      if (!rawId) {
        fields.push(
          `id_proof_number = NULL`,
          `id_proof_encrypted = NULL`,
          `id_proof_masked = NULL`,
          `id_proof_hash = NULL`,
          `id_proof_last4 = NULL`,
        );
      } else if (this.piiCrypto) {
        const enc = this.piiCrypto.encryptId(rawId, effectiveIdProofType);
        fields.push(`id_proof_number = NULL`);
        fields.push(`id_proof_encrypted = $${idx++}`);
        values.push(enc.encrypted);
        fields.push(`id_proof_masked = $${idx++}`);
        values.push(enc.masked);
        fields.push(`id_proof_hash = $${idx++}`);
        values.push(enc.hash);
        fields.push(`id_proof_last4 = $${idx++}`);
        values.push(enc.last4);
        fields.push(`id_key_version = $${idx++}`);
        values.push(enc.keyVersion);
      } else {
        fields.push(`id_proof_number = $${idx++}`);
        values.push(rawId);
        fields.push(`id_proof_masked = $${idx++}`);
        values.push(maskIdProofValue(rawId, effectiveIdProofType));
        fields.push(`id_proof_last4 = $${idx++}`);
        values.push(normalizeIdValue(rawId).slice(-4));
      }
    }
    if (dto.emergencyContactName !== undefined) {
      fields.push(`emergency_contact_name = $${idx++}`);
      values.push(dto.emergencyContactName?.trim() || null);
    }
    if (dto.emergencyContactPhone !== undefined) {
      fields.push(`emergency_contact_phone = $${idx++}`);
      values.push(dto.emergencyContactPhone?.trim() || null);
    }
    if (dto.guardianOrOrg !== undefined) {
      fields.push(`guardian_or_org = $${idx++}`);
      values.push(dto.guardianOrOrg?.trim() || null);
    }
    if (dto.permanentAddress !== undefined) {
      fields.push(`permanent_address = $${idx++}`);
      values.push(dto.permanentAddress?.trim() || null);
    }
    if (dto.notes !== undefined) {
      fields.push(`notes = $${idx++}`);
      values.push(dto.notes?.trim() || null);
    }
    if (dto.status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(dto.status);
    }

    if (fields.length > 0) {
      fields.push('updated_at = CURRENT_TIMESTAMP');
      values.push(orgId, id);
      const upd = await this.db.tenantQuery(
        orgId,
        `UPDATE dorm_residents SET ${fields.join(', ')}
         WHERE organization_id = $${idx++} AND id = $${idx++}
         RETURNING id;`,
        values,
      );
      if (upd.rows.length === 0) {
        throw new NotFoundException(`Dormitory resident '${id}' not found.`);
      }
    }

    const residents = await this.getResidents(orgId);
    const found = residents.find((r) => r.id === id);
    if (!found) {
      throw new NotFoundException(`Dormitory resident '${id}' not found.`);
    }
    return found;
  }

  async getAllocations(
    orgId: string,
    filters?: {
      status?: DormAllocationStatus;
      bedId?: string;
      residentId?: string;
      updatedSince?: string;
      scope?: {
        businessIds: 'all' | string[];
        propertyIds: 'all' | string[];
      };
    },
  ): Promise<DormAllocation[]> {
    const where: string[] = ['a.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.scope) {
      const { businessIds, propertyIds } = filters.scope;
      if (businessIds !== 'all' || propertyIds !== 'all') {
        const parts: string[] = [];
        if (businessIds === 'all') {
          parts.push('dr.business_id IS NOT NULL');
        } else if (businessIds.length > 0) {
          parts.push(`dr.business_id = ANY($${idx++}::text[])`);
          params.push(businessIds);
        }
        if (propertyIds === 'all') {
          parts.push('b.property_id IS NOT NULL');
        } else if (propertyIds.length > 0) {
          parts.push(`b.property_id = ANY($${idx++}::text[])`);
          params.push(propertyIds);
        }
        if (parts.length === 0) {
          return [];
        }
        where.push(`(${parts.join(' OR ')})`);
      }
    }

    if (filters?.status) {
      where.push(`a.status = $${idx++}`);
      params.push(filters.status);
    }
    if (filters?.bedId) {
      where.push(`a.bed_id = $${idx++}`);
      params.push(filters.bedId);
    }
    if (filters?.residentId) {
      where.push(`a.resident_id = $${idx++}`);
      params.push(filters.residentId);
    }
    if (filters?.updatedSince?.trim()) {
      const dt = new Date(filters.updatedSince.trim());
      if (!Number.isNaN(dt.getTime())) {
        where.push(`a.updated_at >= $${idx++}::timestamptz`);
        params.push(dt.toISOString());
      }
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        a.id,
        a.organization_id AS "organizationId",
        a.allocation_number AS "allocationNumber",
        a.bed_id AS "bedId",
        dr.space_id AS "spaceId",
        dr.business_id AS "businessId",
        b.property_id AS "propertyId",
        COALESCE(sp.identifier, db.bed_identifier, db.id) AS "bedIdentifier",
        COALESCE(NULLIF(dr.room_name, ''), NULLIF(dr.room_number, ''), NULLIF(sp.identifier, ''), 'General Dorm') AS "roomLabel",
        p.name AS "propertyName",
        a.resident_id AS "residentId",
        r.name AS "residentName",
        r.phone AS "residentPhone",
        r.id_proof_type AS "residentIdProofType",
        r.id_proof_masked AS "residentIdProofMasked",
        (r.id_proof_encrypted IS NOT NULL OR r.id_proof_number IS NOT NULL) AS "residentHasId",
        r.id_proof_number AS "residentIdProofNumber",
        COALESCE((
          SELECT COUNT(*)::int
          FROM documents d
          WHERE d.organization_id = a.organization_id
            AND d.entity_type = 'dorm_resident_id'
            AND d.entity_id = r.id
            AND d.status = 'active'
        ), 0)::int AS "residentDocumentCount",
        (
          (COALESCE(TRIM(r.id_proof_type), '') = '' OR (COALESCE(TRIM(r.id_proof_encrypted), '') = '' AND COALESCE(TRIM(r.id_proof_number), '') = ''))
          AND NOT EXISTS (
            SELECT 1 FROM documents d
            WHERE d.organization_id = a.organization_id
              AND d.entity_type = 'dorm_resident_id'
              AND d.entity_id = r.id
              AND d.status = 'active'
          )
        ) AS "missingResidentId",
        a.previous_allocation_id AS "previousAllocationId",
        a.start_date AS "startDate",
        a.end_date AS "endDate",
        a.billing_cycle AS "billingCycle",
        a.fee_amount_paise AS "feeAmountPaise",
        a.security_deposit_paise AS "securityDepositPaise",
        a.deposit_paid_paise AS "depositPaidPaise",
        a.due_day AS "dueDay",
        a.sac_code AS "sacCode",
        a.gst_rate_bps AS "gstRateBps",
        a.tax_inclusive AS "taxInclusive",
        a.status,
        a.checked_in_at AS "checkedInAt",
        a.checked_out_at AS "checkedOutAt",
        a.transfer_reason AS "transferReason",
        a.cancellation_reason AS "cancellationReason",
        a.notes,
        a.created_at AS "createdAt",
        a.updated_at AS "updatedAt",
        COALESCE((
          SELECT SUM(dc.net_amount_paise)
          FROM dorm_fee_charges dc
          WHERE dc.allocation_id = a.id AND dc.status NOT IN ('void', 'waived')
        ), 0)::bigint AS "totalChargesPaise",
        COALESCE((
          SELECT SUM(dp.amount_paise)
          FROM dorm_payments dp
          WHERE dp.allocation_id = a.id AND dp.status = 'posted'
        ), 0)::bigint AS "totalPaymentsPaise"
      FROM dorm_allocations a
      JOIN dorm_beds db ON db.id = a.bed_id
      JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
      LEFT JOIN spaces sp ON sp.id = dr.space_id
      LEFT JOIN floors f ON f.id = sp.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      JOIN dorm_residents r ON r.id = a.resident_id
      WHERE ${where.join(' AND ')}
      ORDER BY a.start_date DESC, a.created_at DESC;`,
      params,
    );

    return res.rows.map((r) => this.mapAllocationRow(r));
  }

  async getAllocationById(orgId: string, id: string): Promise<DormAllocation> {
    const today = getTodayKolkata();
    const [allocRows, chargeRows, paymentRows, depositRows, auditRows] =
      await this.db.tenantTransaction(orgId, (client) =>
        runSequentially([
          () =>
            client.query(
              `SELECT
                a.id,
                a.organization_id AS "organizationId",
                a.allocation_number AS "allocationNumber",
                a.bed_id AS "bedId",
                dr.space_id AS "spaceId",
                dr.business_id AS "businessId",
                b.property_id AS "propertyId",
                COALESCE(sp.identifier, db.bed_identifier, db.id) AS "bedIdentifier",
                COALESCE(NULLIF(dr.room_name, ''), NULLIF(dr.room_number, ''), NULLIF(sp.identifier, ''), 'General Dorm') AS "roomLabel",
                p.name AS "propertyName",
                a.resident_id AS "residentId",
                r.name AS "residentName",
                r.phone AS "residentPhone",
                r.id_proof_type AS "residentIdProofType",
                r.id_proof_masked AS "residentIdProofMasked",
                (r.id_proof_encrypted IS NOT NULL OR r.id_proof_number IS NOT NULL) AS "residentHasId",
                r.id_proof_number AS "residentIdProofNumber",
                COALESCE((
                  SELECT COUNT(*)::int
                  FROM documents d
                  WHERE d.organization_id = a.organization_id
                    AND d.entity_type = 'dorm_resident_id'
                    AND d.entity_id = r.id
                    AND d.status = 'active'
                ), 0)::int AS "residentDocumentCount",
                a.previous_allocation_id AS "previousAllocationId",
                a.start_date AS "startDate",
                a.end_date AS "endDate",
                a.billing_cycle AS "billingCycle",
                a.fee_amount_paise AS "feeAmountPaise",
                a.security_deposit_paise AS "securityDepositPaise",
                a.deposit_paid_paise AS "depositPaidPaise",
                a.due_day AS "dueDay",
                a.sac_code AS "sacCode",
                a.gst_rate_bps AS "gstRateBps",
                a.tax_inclusive AS "taxInclusive",
                a.status,
                a.checked_in_at AS "checkedInAt",
                a.checked_out_at AS "checkedOutAt",
                a.transfer_reason AS "transferReason",
                a.cancellation_reason AS "cancellationReason",
                a.notes,
                a.created_at AS "createdAt",
                a.updated_at AS "updatedAt"
              FROM dorm_allocations a
              JOIN dorm_beds db ON db.id = a.bed_id
              JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
              LEFT JOIN spaces sp ON sp.id = dr.space_id
              LEFT JOIN floors f ON f.id = sp.floor_id
              LEFT JOIN buildings b ON b.id = f.building_id
              LEFT JOIN properties p ON p.id = b.property_id
              JOIN dorm_residents r ON r.id = a.resident_id
              WHERE a.organization_id = $1 AND a.id = $2;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
                id, organization_id AS "organizationId", allocation_id AS "allocationId",
                resident_id AS "residentId", charge_number AS "chargeNumber",
                charge_type AS "chargeType", period_start AS "periodStart",
                period_end AS "periodEnd", due_date AS "dueDate",
                base_amount_paise AS "baseAmountPaise", adjustment_paise AS "adjustmentPaise",
                net_amount_paise AS "netAmountPaise", sac_code AS "sacCode",
                gst_rate_bps AS "gstRateBps", tax_inclusive AS "taxInclusive",
                taxable_paise AS "taxablePaise", cgst_paise AS "cgstPaise",
                sgst_paise AS "sgstPaise", igst_paise AS "igstPaise",
                tax_paise AS "taxPaise", paid_amount_paise AS "paidAmountPaise",
                status, void_reason AS "voidReason", voided_at AS "voidedAt",
                voided_by AS "voidedBy", replaces_charge_id AS "replacesChargeId",
                source_event AS "sourceEvent", notes,
                created_at AS "createdAt", updated_at AS "updatedAt"
              FROM dorm_fee_charges
              WHERE organization_id = $1 AND allocation_id = $2
              ORDER BY (status = 'void') ASC, created_at DESC, id DESC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
                id, organization_id AS "organizationId", allocation_id AS "allocationId",
                resident_id AS "residentId", receipt_number AS "receiptNumber",
                payment_date AS "paymentDate", amount_paise AS "amountPaise",
                payment_method AS "paymentMethod", reference_number AS "referenceNumber",
                status, reversed_at AS "reversedAt", reversal_reason AS "reversalReason",
                reversed_by AS "reversedBy", recorded_by AS "recordedBy",
                notes, created_at AS "createdAt"
              FROM dorm_payments
              WHERE organization_id = $1 AND allocation_id = $2
              ORDER BY payment_date DESC, created_at DESC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
                id, organization_id AS "organizationId", allocation_id AS "allocationId",
                resident_id AS "residentId", transaction_type AS "transactionType",
                amount_paise AS "amountPaise", transaction_date AS "transactionDate",
                payment_method AS "paymentMethod", reference_number AS "referenceNumber",
                notes, created_by AS "createdBy", created_at AS "createdAt"
              FROM dorm_deposit_transactions
              WHERE organization_id = $1 AND allocation_id = $2
              ORDER BY transaction_date DESC, created_at DESC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
                id, organization_id AS "organizationId", allocation_id AS "allocationId",
                action, actor_user_id AS "actorUserId", actor_name AS "actorName",
                actor_email AS "actorEmail", reason, changes, created_at AS "createdAt"
              FROM dorm_allocation_audit_logs
              WHERE organization_id = $1 AND allocation_id = $2
              ORDER BY created_at DESC, id DESC;`,
              [orgId, id],
            ),
        ]),
      );

    if (allocRows.rows.length === 0) {
      throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
    }

    const charges = chargeRows.rows.map((c) => this.mapChargeRow(c, today));
    const payments = paymentRows.rows.map((p) => this.mapPaymentRow(p));
    const deposits = depositRows.rows.map((d) => this.mapDepositRow(d));
    const auditLogs = auditRows.rows.map((a) =>
      this.mapAllocationAuditLogRow(a),
    );
    const rRow = allocRows.rows[0];
    const hasIdText = Boolean(
      String(rRow.residentIdProofType ?? '').trim() &&
      (Boolean(rRow.residentHasId) ||
        String(rRow.residentIdProofMasked ?? '').trim() ||
        String(rRow.residentIdProofNumber ?? '').trim()),
    );
    const docCount = Number(rRow.residentDocumentCount ?? 0);
    const folio = computeFolioBalance(
      charges.map((c) => ({
        totalPaise: c.netAmountPaise,
        status:
          c.status === 'void' || c.status === 'waived'
            ? ('void' as const)
            : ('posted' as const),
      })),
      payments,
    );

    const allocation = this.mapAllocationRow({
      ...rRow,
      totalChargesPaise: folio.totalChargesPaise,
      totalPaymentsPaise: folio.totalPaymentsPaise,
      missingResidentId: !hasIdText && docCount === 0,
    });
    allocation.charges = charges;
    allocation.payments = payments;
    allocation.depositTransactions = deposits;
    allocation.auditLogs = auditLogs;
    return allocation;
  }

  private async insertFeeChargeInTx(
    client: pg.PoolClient,
    orgId: string,
    params: {
      allocationId: string;
      residentId: string;
      chargeType: DormFeeChargeType;
      cycleKey?: string | null;
      periodStart: string;
      periodEnd: string;
      dueDate: string;
      baseAmountPaise: number;
      sacCode?: string | null;
      gstRateBps?: number;
      taxInclusive?: boolean;
      replacesChargeId?: string | null;
      sourceEvent?: string | null;
      notes?: string | null;
      actorId?: string | null;
    },
  ): Promise<string> {
    const countRes = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM dorm_fee_charges WHERE organization_id = $1;`,
      [orgId],
    );
    const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
    const chargeNumber = this.makeCode('DFEE', params.periodStart, seq);
    const sacCode = params.sacCode?.trim().toUpperCase() || null;
    const gstRateBps =
      params.chargeType === 'discount'
        ? 0
        : Math.max(0, Math.round(params.gstRateBps ?? 0));
    const taxInclusive = Boolean(params.taxInclusive);

    let netAmountPaise = params.baseAmountPaise;
    let taxablePaise = Math.max(0, params.baseAmountPaise);
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    let taxPaise = 0;

    if (params.baseAmountPaise > 0 && gstRateBps > 0) {
      const orgTaxRes = await client.query<{
        tax_registration_number: string | null;
        tax_state_name: string | null;
      }>(
        `SELECT tax_registration_number, tax_state_name
         FROM public.organizations WHERE id = $1 LIMIT 1;`,
        [orgId],
      );
      const tax = computeTaxBreakdown({
        amountPaise: params.baseAmountPaise,
        gstRateBps,
        taxInclusive,
        supplierState: orgTaxRes.rows[0]?.tax_state_name ?? null,
        supplierTaxId: orgTaxRes.rows[0]?.tax_registration_number ?? null,
      });
      netAmountPaise = tax.totalPaise;
      taxablePaise = tax.taxablePaise;
      cgstPaise = tax.cgstPaise;
      sgstPaise = tax.sgstPaise;
      igstPaise = tax.igstPaise;
      taxPaise = tax.taxPaise;
    }

    const chargeId = `dchg-${crypto.randomUUID().slice(0, 12)}`;
    await client.query(
      `INSERT INTO dorm_fee_charges (
        id, organization_id, allocation_id, resident_id, charge_number, charge_type,
        period_start, period_end, due_date, base_amount_paise, adjustment_paise,
        net_amount_paise, sac_code, gst_rate_bps, tax_inclusive,
        taxable_paise, cgst_paise, sgst_paise, igst_paise, tax_paise,
        replaces_charge_id, source_event,
        paid_amount_paise, status, notes, created_by, cycle_key
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, 0, 'pending', $22, $23, $24);`,
      [
        chargeId,
        orgId,
        params.allocationId,
        params.residentId,
        chargeNumber,
        params.chargeType,
        params.periodStart,
        params.periodEnd,
        params.dueDate,
        params.baseAmountPaise,
        netAmountPaise,
        sacCode,
        gstRateBps,
        taxInclusive,
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        taxPaise,
        params.replacesChargeId ?? null,
        params.sourceEvent ?? null,
        params.notes ?? null,
        params.actorId ?? null,
        params.cycleKey ?? null,
      ],
    );
    return chargeId;
  }

  async createAllocation(
    orgId: string,
    dto: CreateDormAllocationDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    parseYmd(dto.startDate);
    if (dto.endDate) {
      parseYmd(dto.endDate);
      if (dto.endDate < dto.startDate) {
        throw new BadRequestException(
          'endDate cannot be earlier than startDate.',
        );
      }
    }

    const targetStatus = dto.status ?? 'active';
    const cycle: DormBillingCycle = dto.billingCycle ?? 'monthly';
    const idempotencyKey = dto.clientIdempotencyKey?.trim() || null;
    const payloadHash = idempotencyKey
      ? computePayloadHash({
          bedId: dto.bedId,
          residentId: dto.residentId,
          startDate: dto.startDate,
          endDate: dto.endDate ?? null,
          billingCycle: cycle,
          feeAmountPaise: dto.feeAmountPaise ?? null,
          status: targetStatus,
        })
      : null;

    const allocationId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        if (idempotencyKey) {
          const idemRes = await client.query<{
            id: string;
            client_idempotency_payload_hash: string | null;
          }>(
            `SELECT id, client_idempotency_payload_hash
             FROM dorm_allocations
             WHERE organization_id = $1 AND client_idempotency_key = $2
             LIMIT 1;`,
            [orgId, idempotencyKey],
          );
          if (idemRes.rows[0]) {
            if (
              idemRes.rows[0].client_idempotency_payload_hash &&
              idemRes.rows[0].client_idempotency_payload_hash !== payloadHash
            ) {
              throw new ConflictException(
                'This idempotency key was already used for a different allocation payload.',
              );
            }
            return idemRes.rows[0].id;
          }
        }

        const bedInfo = await this.ensureBedAvailableForWindowInTx(
          client,
          orgId,
          dto.bedId,
          dto.startDate,
          dto.endDate ?? null,
          targetStatus,
        );

        const resCheck = await client.query<{ id: string; status: string }>(
          `SELECT id, status FROM dorm_residents WHERE organization_id = $1 AND id = $2;`,
          [orgId, dto.residentId],
        );
        if (resCheck.rows.length === 0) {
          throw new NotFoundException(
            `Dormitory resident '${dto.residentId}' not found.`,
          );
        }
        if (resCheck.rows[0].status !== 'active') {
          throw new ConflictException(
            'Cannot allocate a bed to an inactive resident.',
          );
        }

        const feeAmountPaise =
          dto.feeAmountPaise ?? this.defaultBedFeeForCycle(cycle, bedInfo);
        const secDepositPaise =
          dto.securityDepositPaise ?? bedInfo.securityDepositPaise;
        const depositPaidPaise = dto.depositPaidPaise ?? 0;
        const dueDay = dto.dueDay ?? 5;
        const sacCode = dto.sacCode?.trim().toUpperCase() || null;
        const gstRateBps = dto.gstRateBps ?? 0;
        const taxInclusive = dto.taxInclusive ?? false;

        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM dorm_allocations WHERE organization_id = $1;`,
          [orgId],
        );
        const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
        const allocNumber = this.makeCode('DALL', dto.startDate, seq);
        const id = `dalc-${crypto.randomUUID().slice(0, 12)}`;

        await client.query(
          `INSERT INTO dorm_allocations (
          id, organization_id, allocation_number, bed_id, resident_id,
          start_date, end_date, billing_cycle, fee_amount_paise,
          security_deposit_paise, deposit_paid_paise, due_day,
          sac_code, gst_rate_bps, tax_inclusive, status,
          checked_in_at, notes, created_by,
          client_idempotency_key, client_idempotency_payload_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21);`,
          [
            id,
            orgId,
            allocNumber,
            dto.bedId,
            dto.residentId,
            dto.startDate,
            dto.endDate ?? null,
            cycle,
            feeAmountPaise,
            secDepositPaise,
            depositPaidPaise,
            dueDay,
            sacCode,
            gstRateBps,
            taxInclusive,
            targetStatus,
            targetStatus === 'active' ? new Date().toISOString() : null,
            dto.notes?.trim() || null,
            actorId ?? null,
            idempotencyKey,
            payloadHash,
          ],
        );

        if (targetStatus === 'active') {
          await client.query(
            `UPDATE dorm_beds SET operational_status = 'occupied', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
            [orgId, dto.bedId],
          );
          await this.syncBedRoomSpaceStatusInTx(client, orgId, dto.bedId);
        }

        if (depositPaidPaise > 0) {
          await client.query(
            `INSERT INTO dorm_deposit_transactions (
            id, organization_id, allocation_id, resident_id, transaction_type,
            amount_paise, transaction_date, payment_method, notes, created_by
          ) VALUES ($1, $2, $3, $4, 'received', $5, $6, $7, $8, $9);`,
            [
              `ddep-${crypto.randomUUID().slice(0, 12)}`,
              orgId,
              id,
              dto.residentId,
              depositPaidPaise,
              dto.startDate,
              dto.depositPaymentMethod ?? 'UPI',
              `Initial security deposit for ${allocNumber}`,
              actorId ?? null,
            ],
          );
        }

        if (dto.generateInitialCharge !== false && feeAmountPaise > 0) {
          const periodEnd = this.deriveInitialPeriodEnd(
            dto.startDate,
            dto.endDate ?? null,
            cycle,
          );
          const { year, month } = parseYmd(dto.startDate);
          const clamped = clampDueDate(year, month, dueDay);
          const dueDate =
            cycle === 'daily' || cycle === 'weekly'
              ? dto.startDate
              : clamped < dto.startDate
                ? dto.startDate
                : clamped;
          const units = this.initialChargeUnits(
            dto.startDate,
            dto.endDate ?? null,
            cycle,
          );
          const initialChargePaise = feeAmountPaise * units;
          const notes =
            units > 1
              ? `Initial ${cycle} bed fee for ${diffDaysInclusive(dto.startDate, dto.endDate!)} day(s) (${allocNumber})`
              : `Initial ${cycle} bed fee (${allocNumber})`;
          await this.insertFeeChargeInTx(client, orgId, {
            allocationId: id,
            residentId: dto.residentId,
            chargeType: 'bed_fee',
            cycleKey: dto.startDate,
            periodStart: dto.startDate,
            periodEnd,
            dueDate,
            baseAmountPaise: initialChargePaise,
            sacCode,
            gstRateBps,
            taxInclusive,
            sourceEvent: 'allocation_create',
            notes,
            actorId,
          });
        }

        await this.recordAuditLogInTx(
          client,
          orgId,
          id,
          'created',
          actor,
          null,
          {
            allocationNumber: allocNumber,
            bedId: dto.bedId,
            residentId: dto.residentId,
            startDate: dto.startDate,
            endDate: dto.endDate ?? null,
            billingCycle: cycle,
            feeAmountPaise,
            securityDepositPaise: secDepositPaise,
            depositPaidPaise,
            dueDay,
            sacCode,
            gstRateBps,
            taxInclusive,
            status: targetStatus,
          },
        );

        return id;
      },
    );

    return this.getAllocationById(orgId, allocationId);
  }

  async moveInAllocation(
    orgId: string,
    id: string,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query<{
        id: string;
        bed_id: string;
        start_date: string | Date;
        end_date: string | Date | null;
        status: string;
      }>(
        `SELECT id, bed_id, start_date, end_date, status
         FROM dorm_allocations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
      }
      const alloc = allocRes.rows[0];
      if (alloc.status !== 'reserved') {
        throw new ConflictException(
          `Only reserved allocations can move in (current status: '${alloc.status}').`,
        );
      }

      await this.ensureBedAvailableForWindowInTx(
        client,
        orgId,
        alloc.bed_id,
        toYmdString(alloc.start_date) ?? getTodayKolkata(),
        toYmdString(alloc.end_date),
        'active',
        id,
      );

      await client.query(
        `UPDATE dorm_allocations
         SET status = 'active', checked_in_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );
      await client.query(
        `UPDATE dorm_beds SET operational_status = 'occupied', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, alloc.bed_id],
      );
      await this.syncBedRoomSpaceStatusInTx(client, orgId, alloc.bed_id);

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'moved_in',
        actor,
        null,
        { bedId: alloc.bed_id },
      );
    });

    return this.getAllocationById(orgId, id);
  }

  async updateAllocation(
    orgId: string,
    id: string,
    dto: UpdateDormAllocationDto,
    actor?: ActorInput,
    options?: { canManage?: boolean },
  ): Promise<DormAllocation> {
    const canManage = options?.canManage ?? true;
    const actorInfo = this.normalizeActor(actor);

    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query<Record<string, unknown>>(
        `SELECT * FROM dorm_allocations
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
      }
      const row = allocRes.rows[0];
      const status = String(row.status);
      if (status !== 'reserved' && status !== 'active') {
        throw new ConflictException(
          `Only reserved or active allocations can be edited (current status: '${status}').`,
        );
      }

      const oldBedId = String(row.bed_id);
      const oldStart = toYmdString(row.start_date as string | Date) ?? '';
      const oldEnd = toYmdString(row.end_date as string | Date | null);
      const oldCycle = row.billing_cycle as DormBillingCycle;
      const oldFee = Number(row.fee_amount_paise ?? 0);
      const oldDeposit = Number(row.security_deposit_paise ?? 0);
      const oldDepositHeld = Number(row.deposit_paid_paise ?? 0);
      const oldDueDay = Number(row.due_day ?? 5);
      const oldSacCode = (row.sac_code as string | null) ?? null;
      const oldGstRateBps = Number(row.gst_rate_bps ?? 0);
      const oldTaxInclusive = Boolean(row.tax_inclusive);
      const oldNotes = (row.notes as string | null) ?? null;

      const nextBedId = dto.bedId !== undefined ? dto.bedId : oldBedId;
      const nextStart = dto.startDate !== undefined ? dto.startDate : oldStart;
      const nextEnd = dto.endDate !== undefined ? dto.endDate : oldEnd;
      const nextCycle =
        dto.billingCycle !== undefined ? dto.billingCycle : oldCycle;
      const nextFee =
        dto.feeAmountPaise !== undefined ? dto.feeAmountPaise : oldFee;
      const nextDeposit =
        dto.securityDepositPaise !== undefined
          ? dto.securityDepositPaise
          : oldDeposit;
      const nextDueDay = dto.dueDay !== undefined ? dto.dueDay : oldDueDay;
      const nextSacCode =
        dto.sacCode !== undefined
          ? dto.sacCode?.trim().toUpperCase() || null
          : oldSacCode;
      const nextGstRateBps =
        dto.gstRateBps !== undefined ? dto.gstRateBps : oldGstRateBps;
      const nextTaxInclusive =
        dto.taxInclusive !== undefined ? dto.taxInclusive : oldTaxInclusive;
      const nextNotes =
        dto.notes !== undefined ? dto.notes?.trim() || null : oldNotes;

      const bedChanged = nextBedId !== oldBedId;
      const datesChanged = nextStart !== oldStart || nextEnd !== oldEnd;
      const financialChanged =
        nextCycle !== oldCycle ||
        nextFee !== oldFee ||
        nextDeposit !== oldDeposit ||
        nextDueDay !== oldDueDay ||
        nextSacCode !== oldSacCode ||
        nextGstRateBps !== oldGstRateBps ||
        nextTaxInclusive !== oldTaxInclusive;
      const sensitiveChanged = bedChanged || datesChanged || financialChanged;

      const changes: Record<string, { before: unknown; after: unknown }> = {};
      if (bedChanged) changes.bedId = { before: oldBedId, after: nextBedId };
      if (nextStart !== oldStart)
        changes.startDate = { before: oldStart, after: nextStart };
      if (nextEnd !== oldEnd)
        changes.endDate = { before: oldEnd, after: nextEnd };
      if (nextCycle !== oldCycle)
        changes.billingCycle = { before: oldCycle, after: nextCycle };
      if (nextFee !== oldFee)
        changes.feeAmountPaise = { before: oldFee, after: nextFee };
      if (nextDeposit !== oldDeposit)
        changes.securityDepositPaise = {
          before: oldDeposit,
          after: nextDeposit,
        };
      if (nextDueDay !== oldDueDay)
        changes.dueDay = { before: oldDueDay, after: nextDueDay };
      if (nextSacCode !== oldSacCode)
        changes.sacCode = { before: oldSacCode, after: nextSacCode };
      if (nextGstRateBps !== oldGstRateBps)
        changes.gstRateBps = { before: oldGstRateBps, after: nextGstRateBps };
      if (nextTaxInclusive !== oldTaxInclusive)
        changes.taxInclusive = {
          before: oldTaxInclusive,
          after: nextTaxInclusive,
        };
      if (nextNotes !== oldNotes)
        changes.notes = { before: oldNotes, after: nextNotes };

      if (Object.keys(changes).length === 0) {
        return;
      }

      if (sensitiveChanged && !canManage) {
        throw new ForbiddenException(
          'Only managers or owners can edit bed, stay dates, billing cycle, fee, deposit, due day, or GST on a saved allocation.',
        );
      }

      const trimmedReason = dto.reason?.trim() ?? '';
      if (sensitiveChanged && trimmedReason.length < 5) {
        throw new BadRequestException(
          'Please provide a reason (at least 5 characters) when modifying bed, dates, fee, deposit, cycle, or GST details.',
        );
      }

      if (nextDeposit !== oldDeposit && nextDeposit < oldDepositHeld) {
        throw new ConflictException(
          `Security deposit cannot be set below the amount currently held (₹${(oldDepositHeld / 100).toFixed(2)}). Record a refund or deduction in the deposit ledger first.`,
        );
      }

      parseYmd(nextStart);
      if (nextEnd !== null) {
        parseYmd(nextEnd);
        if (nextEnd < nextStart) {
          throw new BadRequestException(
            'endDate cannot be earlier than startDate.',
          );
        }
      }

      if (bedChanged || datesChanged) {
        await this.ensureBedAvailableForWindowInTx(
          client,
          orgId,
          nextBedId,
          nextStart,
          nextEnd,
          status as 'reserved' | 'active',
          id,
        );
      }

      await client.query(
        `UPDATE dorm_allocations
         SET bed_id = $1,
             start_date = $2,
             end_date = $3,
             billing_cycle = $4,
             fee_amount_paise = $5,
             security_deposit_paise = $6,
             due_day = $7,
             sac_code = $8,
             gst_rate_bps = $9,
             tax_inclusive = $10,
             notes = $11,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $12 AND id = $13;`,
        [
          nextBedId,
          nextStart,
          nextEnd,
          nextCycle,
          nextFee,
          nextDeposit,
          nextDueDay,
          nextSacCode,
          nextGstRateBps,
          nextTaxInclusive,
          nextNotes,
          orgId,
          id,
        ],
      );

      if (bedChanged && status === 'active') {
        await client.query(
          `UPDATE dorm_beds
           SET operational_status = 'available',
               housekeeping_status = 'dirty',
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, oldBedId],
        );
        await client.query(
          `UPDATE dorm_beds SET operational_status = 'occupied', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, nextBedId],
        );
      }
      if (bedChanged) {
        await this.syncBedRoomSpaceStatusInTx(client, orgId, oldBedId);
        await this.syncBedRoomSpaceStatusInTx(client, orgId, nextBedId);
      }

      let auditChargeMeta: Record<string, unknown> = {};
      const billingTermsChanged =
        datesChanged ||
        nextCycle !== oldCycle ||
        nextFee !== oldFee ||
        nextDueDay !== oldDueDay ||
        nextSacCode !== oldSacCode ||
        nextGstRateBps !== oldGstRateBps ||
        nextTaxInclusive !== oldTaxInclusive;

      if (billingTermsChanged) {
        const activeChargesRes = await client.query<{
          id: string;
          status: string;
          paid_amount_paise: string | number;
          net_amount_paise: string | number;
          period_start: string | Date;
          period_end: string | Date;
        }>(
          `SELECT id, status, paid_amount_paise, net_amount_paise, period_start, period_end
           FROM dorm_fee_charges
           WHERE organization_id = $1
             AND allocation_id = $2
             AND charge_type IN ('bed_fee', 'prorated_fee')
             AND status NOT IN ('void', 'waived')
             AND COALESCE(source_event, '') <> 'manual'
           ORDER BY period_start ASC, created_at ASC
           FOR UPDATE;`,
          [orgId, id],
        );

        const hasPaid = activeChargesRes.rows.some(
          (c) => Number(c.paid_amount_paise ?? 0) > 0,
        );
        if (hasPaid) {
          throw new ConflictException(
            'Cannot auto-repost bed fee charges because one or more fee charges already have payments applied. Reverse those payments first.',
          );
        }

        if (activeChargesRes.rows.length > 0) {
          const voidedIds = activeChargesRes.rows.map((c) => c.id);
          const oldTotalPaise = activeChargesRes.rows.reduce(
            (sum, c) => sum + Number(c.net_amount_paise ?? 0),
            0,
          );
          const oldIntervals = activeChargesRes.rows
            .map((c) => ({
              start: toYmdString(c.period_start) ?? '',
              end: toYmdString(c.period_end) ?? '',
            }))
            .filter(
              (interval) =>
                interval.start &&
                interval.end &&
                interval.end >= interval.start,
            );
          const oldCoveredThrough = this.maxCoveredThrough(oldIntervals);

          await client.query(
            `UPDATE dorm_fee_charges
             SET status = 'void',
                 void_reason = $1,
                 voided_at = CURRENT_TIMESTAMP,
                 voided_by = $2,
                 void_covers_period = FALSE,
                 updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $3
               AND id = ANY($4::text[]);`,
            [
              `Allocation amended: ${trimmedReason}`,
              actorInfo.userId,
              orgId,
              voidedIds,
            ],
          );

          let createdChargeIds: string[] = [];
          let newTotalPaise = 0;
          if (nextFee > 0) {
            const allocNumber = String(row.allocation_number);
            const initialPeriodEnd = this.deriveInitialPeriodEnd(
              nextStart,
              nextEnd,
              nextCycle,
            );
            let repostThrough =
              oldCoveredThrough && oldCoveredThrough > initialPeriodEnd
                ? oldCoveredThrough
                : initialPeriodEnd;
            if (nextEnd && repostThrough > nextEnd) {
              repostThrough = nextEnd;
            }
            if (repostThrough >= nextStart) {
              const newContext: DormBillingContext = {
                id,
                allocationNumber: allocNumber,
                residentId: String(row.resident_id),
                startDate: nextStart,
                endDate: nextEnd,
                billingCycle: nextCycle,
                feeAmountPaise: nextFee,
                dueDay: nextDueDay,
                sacCode: nextSacCode,
                gstRateBps: nextGstRateBps,
                taxInclusive: nextTaxInclusive,
              };
              const repost = await this.ensureCycleChargesThrough(
                client,
                orgId,
                newContext,
                repostThrough,
                actor,
                {
                  notePrefix: 'Amended bed fee',
                  sourceEvent: 'amendment',
                  replacesChargeId: voidedIds[voidedIds.length - 1] ?? null,
                },
              );
              createdChargeIds = repost.createdChargeIds;
              if (createdChargeIds.length > 0) {
                const newChRes = await client.query<{
                  totalPaise: string | number;
                }>(
                  `SELECT COALESCE(SUM(net_amount_paise), 0)::bigint AS "totalPaise"
                   FROM dorm_fee_charges
                   WHERE organization_id = $1 AND id = ANY($2::text[]);`,
                  [orgId, createdChargeIds],
                );
                newTotalPaise = Number(newChRes.rows[0]?.totalPaise ?? 0);
              }
            }
          }

          const repostedChargeId =
            createdChargeIds[createdChargeIds.length - 1] ?? null;
          auditChargeMeta = {
            chargeAdjustment: {
              voidedChargeIds: voidedIds,
              repostedChargeId,
              repostedChargeIds: createdChargeIds,
              oldTotalPaise,
              newTotalPaise,
              deltaPaise: newTotalPaise - oldTotalPaise,
            },
          };
        }
      }

      const auditDepositMeta =
        nextDeposit !== oldDeposit
          ? {
              depositHeldPaiseAtChange: oldDepositHeld,
              allocationStatusAtChange: status,
            }
          : {};
      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'updated',
        actor,
        trimmedReason || null,
        { ...changes, ...auditChargeMeta, ...auditDepositMeta },
      );
    });

    return this.getAllocationById(orgId, id);
  }

  async revertMoveInAllocation(
    orgId: string,
    id: string,
    dto: RevertMoveInDormAllocationDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const reason = dto.reason.trim();
    if (reason.length < 5) {
      throw new BadRequestException(
        'Please provide a clear reason (at least 5 characters).',
      );
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query<Record<string, unknown>>(
        `SELECT * FROM dorm_allocations
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
      }
      const alloc = allocRes.rows[0];
      if (alloc.status !== 'active') {
        throw new ConflictException(
          `Only active allocations can have move-in reverted (current status: '${String(alloc.status)}').`,
        );
      }

      const checkedInAt = alloc.checked_in_at as Date | string | null;
      const auditRes = await client.query<{
        action: string;
        created_at: Date | string;
        status: string | null;
      }>(
        `SELECT action, created_at, changes->>'status' AS status
         FROM dorm_allocation_audit_logs
         WHERE organization_id = $1
           AND allocation_id = $2
           AND action IN ('moved_in', 'created')
         ORDER BY created_at DESC, id DESC
         LIMIT 5;`,
        [orgId, id],
      );
      const movedInAudit = auditRes.rows.find((r) => r.action === 'moved_in');
      const createdAudit = auditRes.rows.find((r) => r.action === 'created');
      const baselineAt =
        movedInAudit?.created_at ??
        (createdAudit?.status === 'active'
          ? (alloc.created_at as Date | string | undefined)
          : undefined) ??
        checkedInAt ??
        (alloc.created_at as Date | string | undefined) ??
        null;

      let depositHeldAtMoveIn: number | null = null;
      let depositHeldAtRevert: number | null = null;

      if (baselineAt) {
        const postChargesRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM dorm_fee_charges
           WHERE organization_id = $1
             AND allocation_id = $2
             AND status NOT IN ('void', 'waived')
             AND created_at > $3::timestamptz;`,
          [orgId, id, baselineAt],
        );
        if ((postChargesRes.rows[0]?.cnt ?? 0) > 0) {
          throw new ConflictException(
            'Cannot revert move-in while fee charges posted after move-in remain active. Void those charges first.',
          );
        }

        const postPaymentsRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM dorm_payments
           WHERE organization_id = $1
             AND allocation_id = $2
             AND status = 'posted'
             AND created_at > $3::timestamptz;`,
          [orgId, id, baselineAt],
        );
        if ((postPaymentsRes.rows[0]?.cnt ?? 0) > 0) {
          throw new ConflictException(
            'Cannot revert move-in while payments recorded after move-in remain posted. Reverse those payments first.',
          );
        }

        const depositBalanceRes = await client.query<{
          baselineHeldPaise: string | number;
          currentHeldPaise: string | number;
        }>(
          `SELECT
             COALESCE(SUM(
               CASE WHEN created_at <= $3::timestamptz
                 THEN CASE WHEN transaction_type = 'received'
                   THEN amount_paise ELSE -amount_paise END
                 ELSE 0 END
             ), 0)::bigint AS "baselineHeldPaise",
             COALESCE(SUM(
               CASE WHEN transaction_type = 'received'
                 THEN amount_paise ELSE -amount_paise END
             ), 0)::bigint AS "currentHeldPaise"
           FROM dorm_deposit_transactions
           WHERE organization_id = $1
             AND allocation_id = $2;`,
          [orgId, id, baselineAt],
        );
        depositHeldAtMoveIn = Number(
          depositBalanceRes.rows[0]?.baselineHeldPaise ?? 0,
        );
        depositHeldAtRevert = Number(
          depositBalanceRes.rows[0]?.currentHeldPaise ?? 0,
        );
        if (depositHeldAtRevert !== depositHeldAtMoveIn) {
          throw new ConflictException(
            `Cannot revert move-in while security deposit held (₹${(depositHeldAtRevert / 100).toFixed(2)}) differs from the amount held at move-in (₹${(depositHeldAtMoveIn / 100).toFixed(2)}). Record a refund, deduction, or receipt in the deposit ledger first.`,
          );
        }
      }

      await client.query(
        `UPDATE dorm_allocations
         SET status = 'reserved',
             checked_in_at = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );

      const bedId = String(alloc.bed_id);
      await client.query(
        `UPDATE dorm_beds
         SET operational_status = 'available', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, bedId],
      );
      await this.syncBedRoomSpaceStatusInTx(client, orgId, bedId);

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'move_in_reverted',
        actor,
        reason,
        {
          previousStatus: 'active',
          nextStatus: 'reserved',
          previousCheckedInAt: this.asOptionalTimestamp(checkedInAt),
          checkedInBaselineAt: this.asOptionalTimestamp(baselineAt),
          ...(depositHeldAtMoveIn !== null && depositHeldAtRevert !== null
            ? {
                depositHeldPaiseAtMoveIn: depositHeldAtMoveIn,
                depositHeldPaiseAtRevert: depositHeldAtRevert,
              }
            : {}),
          bedId,
        },
      );
    });

    return this.getAllocationById(orgId, id);
  }

  async getAllocationSettlementPreview(
    orgId: string,
    id: string,
    moveOutDateInput?: string,
  ): Promise<{
    allocationId: string;
    moveOutDate: string;
    coveredThroughDate: string | null;
    uncoveredDays: number;
    additionalChargePaise: number;
    totalChargesPaise: number;
    totalPaymentsPaise: number;
    balanceDuePaise: number;
  }> {
    const moveOutDate = moveOutDateInput ?? getTodayKolkata();
    parseYmd(moveOutDate);

    return this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query(
        `SELECT * FROM dorm_allocations WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
      }
      const allocRow = allocRes.rows[0];
      if (allocRow.status !== 'active') {
        throw new ConflictException(
          `Only active allocations can be settled (current status: '${allocRow.status}').`,
        );
      }
      const alloc = this.toBillingContext(allocRow as Record<string, unknown>);
      if (moveOutDate < alloc.startDate) {
        throw new BadRequestException(
          'moveOutDate cannot be earlier than startDate.',
        );
      }
      const plan = await this.computeGapPlanInTx(
        client,
        orgId,
        alloc,
        moveOutDate,
      );
      const totals = await this.getFolioTotalsInTx(client, orgId, id);
      const totalChargesPaise =
        totals.totalChargesPaise + plan.additionalChargePaise;
      return {
        allocationId: id,
        moveOutDate,
        coveredThroughDate: plan.coveredThroughDate,
        uncoveredDays: plan.uncoveredDays,
        additionalChargePaise: plan.additionalChargePaise,
        totalChargesPaise,
        totalPaymentsPaise: totals.totalPaymentsPaise,
        balanceDuePaise: totalChargesPaise - totals.totalPaymentsPaise,
      };
    });
  }

  async extendAllocation(
    orgId: string,
    id: string,
    dto: ExtendDormAllocationDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    if (!dto.endDate && !dto.openEnded) {
      throw new BadRequestException(
        'Provide a new endDate or set openEnded to true.',
      );
    }
    if (dto.endDate) parseYmd(dto.endDate);

    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query(
        `SELECT * FROM dorm_allocations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
      }
      const row = allocRes.rows[0] as Record<string, unknown>;
      const status = String(row.status);
      if (status !== 'active' && status !== 'reserved') {
        throw new ConflictException(
          `Only active or reserved allocations can be extended (current status: '${status}').`,
        );
      }
      const bedId = String(row.bed_id);
      const oldEnd = toYmdString(row.end_date as string | Date | null);
      const startDate = toYmdString(row.start_date as string | Date) ?? '';
      const nextEnd = dto.openEnded ? null : (dto.endDate ?? null);
      if (!dto.openEnded) {
        if (!oldEnd) {
          throw new ConflictException(
            'This allocation is already open-ended; extend it with openEnded=true.',
          );
        }
        if (!nextEnd || nextEnd <= oldEnd) {
          throw new BadRequestException(
            'New endDate must be later than the current endDate.',
          );
        }
        if (nextEnd < startDate) {
          throw new BadRequestException(
            'endDate cannot be earlier than startDate.',
          );
        }
      }

      if (oldEnd && (nextEnd || dto.openEnded)) {
        await this.ensureBedAvailableForWindowInTx(
          client,
          orgId,
          bedId,
          addDaysYmd(oldEnd, 1),
          nextEnd,
          status as 'active' | 'reserved',
          id,
        );
      }

      const nextFee =
        dto.feeAmountPaise !== undefined
          ? dto.feeAmountPaise
          : Number(row.fee_amount_paise ?? 0);
      const oldNotes = (row.notes as string | null) ?? null;
      const nextNotes = dto.notes?.trim()
        ? [oldNotes, dto.notes.trim()].filter(Boolean).join('\n')
        : oldNotes;

      await client.query(
        `UPDATE dorm_allocations
         SET end_date = $1,
             fee_amount_paise = $2,
             notes = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $4 AND id = $5;`,
        [nextEnd, nextFee, nextNotes, orgId, id],
      );

      if (nextEnd && nextFee > 0) {
        const ctx: DormBillingContext = {
          ...this.toBillingContext(row),
          endDate: nextEnd,
          feeAmountPaise: nextFee,
        };
        await this.ensureCycleChargesThrough(
          client,
          orgId,
          ctx,
          nextEnd,
          actor,
          {
            minStartDate: oldEnd ? addDaysYmd(oldEnd, 1) : undefined,
            notePrefix: 'Stay extension',
            sourceEvent: 'extension',
          },
        );
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'extended',
        actor,
        dto.notes?.trim() || null,
        {
          endDate: { before: oldEnd, after: nextEnd },
          feeAmountPaise: {
            before: Number(row.fee_amount_paise ?? 0),
            after: nextFee,
          },
        },
      );
    });

    return this.getAllocationById(orgId, id);
  }

  async moveOutAllocation(
    orgId: string,
    id: string,
    dto: MoveOutDormAllocationDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const moveOutDate = dto.moveOutDate ?? getTodayKolkata();
    parseYmd(moveOutDate);

    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query(
        `SELECT * FROM dorm_allocations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
      }
      const alloc = allocRes.rows[0] as Record<string, unknown>;
      if (alloc.status !== 'active') {
        throw new ConflictException(
          `Only active allocations can move out (current status: '${String(alloc.status)}').`,
        );
      }
      const startDate =
        toYmdString(alloc.start_date as string | Date) ?? moveOutDate;
      if (moveOutDate < startDate) {
        throw new BadRequestException(
          'moveOutDate cannot be earlier than startDate.',
        );
      }

      const ctx = this.toBillingContext(alloc);
      await this.ensureCycleChargesThrough(
        client,
        orgId,
        ctx,
        moveOutDate,
        actor,
        {
          notePrefix: 'Move-out settlement',
          sourceEvent: 'move_out_settlement',
        },
      );
      const totals = await this.getFolioTotalsInTx(client, orgId, id);
      const balanceDue = totals.totalChargesPaise - totals.totalPaymentsPaise;
      if (balanceDue > 0 && !dto.allowOutstandingBalance) {
        throw new ConflictException(
          `Allocation has an outstanding balance of ₹${(balanceDue / 100).toFixed(2)}. Confirm with allowOutstandingBalance=true to move out.`,
        );
      }

      const bedRes = await client.query<{
        id: string;
        dorm_room_id: string;
      }>(
        `SELECT id, dorm_room_id FROM dorm_beds WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, alloc.bed_id],
      );
      const nextNotes = dto.notes?.trim()
        ? [alloc.notes, dto.notes.trim()].filter(Boolean).join('\n')
        : alloc.notes;

      await client.query(
        `UPDATE dorm_allocations
         SET status = 'checked_out',
             end_date = $1,
             checked_out_at = CURRENT_TIMESTAMP,
             notes = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
        [moveOutDate, nextNotes, orgId, id],
      );

      if (bedRes.rows[0]) {
        await client.query(
          `UPDATE dorm_beds
           SET operational_status = 'available',
               housekeeping_status = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND id = $3;`,
          [
            dto.markDirty === false ? 'clean' : 'dirty',
            orgId,
            bedRes.rows[0].id,
          ],
        );
        await this.syncRoomSpaceStatusInTx(
          client,
          orgId,
          bedRes.rows[0].dorm_room_id,
        );
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'moved_out',
        actor,
        dto.notes?.trim() || null,
        { moveOutDate },
      );
    });

    return this.getAllocationById(orgId, id);
  }

  async runRecurringBilling(): Promise<{
    allocationsScanned: number;
    chargesCreated: number;
    allocationsFailed: number;
  }> {
    const today = getTodayKolkata();
    const allocs = await this.db.userContextQuery<{
      organizationId: string;
      id: string;
    }>(
      { platformAdmin: true },
      `SELECT a.organization_id AS "organizationId", a.id
       FROM public.dorm_allocations a
       WHERE a.status = 'active'
         AND a.fee_amount_paise > 0
       ORDER BY a.start_date ASC
       LIMIT 2000;`,
    );
    let chargesCreated = 0;
    let allocationsFailed = 0;
    for (const row of allocs.rows) {
      try {
        const created = await this.db.tenantTransaction(
          row.organizationId,
          async (client) => {
            const res = await client.query(
              `SELECT * FROM dorm_allocations
               WHERE organization_id = $1 AND id = $2 AND status = 'active'
               FOR UPDATE;`,
              [row.organizationId, row.id],
            );
            if (res.rows.length === 0) return 0;
            const ctx = this.toBillingContext(
              res.rows[0] as Record<string, unknown>,
            );
            let throughDate = today;
            if (!ctx.endDate) {
              if (ctx.billingCycle === 'monthly') {
                const { year, month } = parseYmd(today);
                throughDate = formatYmd(year, month, daysInMonth(year, month));
              }
            } else if (ctx.endDate < today) {
              throughDate = ctx.endDate;
            } else if (ctx.billingCycle === 'monthly') {
              const { year, month } = parseYmd(today);
              const monthEnd = formatYmd(year, month, daysInMonth(year, month));
              throughDate = ctx.endDate < monthEnd ? ctx.endDate : monthEnd;
            }
            if (throughDate < ctx.startDate) return 0;
            const out = await this.ensureCycleChargesThrough(
              client,
              row.organizationId,
              ctx,
              throughDate,
              undefined,
              {
                notePrefix: 'Recurring bed fee',
                sourceEvent: 'recurring_billing',
              },
            );
            return out.additionalChargePaise > 0 ? 1 : 0;
          },
        );
        chargesCreated += created;
      } catch (error) {
        allocationsFailed += 1;
        this.logger.error(
          `Recurring dorm billing failed for allocation ${row.id} (org ${row.organizationId}): ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return {
      allocationsScanned: allocs.rows.length,
      chargesCreated,
      allocationsFailed,
    };
  }

  async transferBed(
    orgId: string,
    id: string,
    dto: TransferDormBedDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    const transferDate = dto.transferDate ?? getTodayKolkata();
    parseYmd(transferDate);

    const newAllocationId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const oldRes = await client.query<{
          id: string;
          bed_id: string;
          resident_id: string;
          start_date: string | Date;
          end_date: string | Date | null;
          billing_cycle: DormBillingCycle;
          fee_amount_paise: string | number;
          security_deposit_paise: string | number;
          deposit_paid_paise: string | number;
          due_day: number;
          sac_code: string | null;
          gst_rate_bps: number | null;
          tax_inclusive: boolean | null;
          status: string;
          allocation_number: string;
        }>(
          `SELECT * FROM dorm_allocations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
          [orgId, id],
        );
        if (oldRes.rows.length === 0) {
          throw new NotFoundException(
            `Dormitory allocation '${id}' not found.`,
          );
        }
        const oldAlloc = oldRes.rows[0];
        if (oldAlloc.status !== 'active') {
          throw new ConflictException(
            `Only active allocations can be transferred (current status: '${oldAlloc.status}').`,
          );
        }
        if (dto.targetBedId === oldAlloc.bed_id) {
          throw new BadRequestException(
            'Target bed must differ from the current bed.',
          );
        }
        const oldStart = toYmdString(oldAlloc.start_date) ?? transferDate;
        if (transferDate < oldStart) {
          throw new BadRequestException(
            'transferDate cannot be earlier than allocation startDate.',
          );
        }

        const oldBedRes = await client.query<{
          id: string;
          dorm_room_id: string;
        }>(
          `SELECT id, dorm_room_id FROM dorm_beds WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
          [orgId, oldAlloc.bed_id],
        );

        const oldEnd = toYmdString(oldAlloc.end_date);
        await this.ensureBedAvailableForWindowInTx(
          client,
          orgId,
          dto.targetBedId,
          transferDate,
          oldEnd,
          'active',
        );

        const oldSettlementThrough = addDaysYmd(transferDate, -1);
        if (oldSettlementThrough >= oldStart) {
          await this.ensureCycleChargesThrough(
            client,
            orgId,
            this.toBillingContext(oldAlloc as Record<string, unknown>),
            oldSettlementThrough,
            actor,
            {
              notePrefix: 'Transfer settlement',
              sourceEvent: 'transfer_settlement',
            },
          );
        }

        // Mark old allocation as transferred (preserving its charges, payments, and deposit records)
        await client.query(
          `UPDATE dorm_allocations
         SET status = 'transferred',
             end_date = $1,
             checked_out_at = CURRENT_TIMESTAMP,
             transfer_reason = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
          [transferDate, dto.reason.trim(), orgId, id],
        );

        if (oldBedRes.rows[0]) {
          await client.query(
            `UPDATE dorm_beds
           SET operational_status = 'available',
               housekeeping_status = 'dirty',
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
            [orgId, oldBedRes.rows[0].id],
          );
          await this.syncRoomSpaceStatusInTx(
            client,
            orgId,
            oldBedRes.rows[0].dorm_room_id,
          );
        }

        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM dorm_allocations WHERE organization_id = $1;`,
          [orgId],
        );
        const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
        const newNumber = this.makeCode('DALL', transferDate, seq);
        const newId = `dalc-${crypto.randomUUID().slice(0, 12)}`;
        const nextFee = dto.feeAmountPaise ?? Number(oldAlloc.fee_amount_paise);

        await client.query(
          `INSERT INTO dorm_allocations (
          id, organization_id, allocation_number, bed_id, resident_id,
          previous_allocation_id, start_date, end_date, billing_cycle,
          fee_amount_paise, security_deposit_paise, deposit_paid_paise,
          due_day, sac_code, gst_rate_bps, tax_inclusive,
          status, checked_in_at, notes, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, 'active', CURRENT_TIMESTAMP, $17, $18);`,
          [
            newId,
            orgId,
            newNumber,
            dto.targetBedId,
            oldAlloc.resident_id,
            id,
            transferDate,
            oldEnd,
            oldAlloc.billing_cycle,
            nextFee,
            Number(oldAlloc.security_deposit_paise),
            Number(oldAlloc.deposit_paid_paise),
            oldAlloc.due_day,
            (oldAlloc.sac_code as string | null) ?? null,
            Number(oldAlloc.gst_rate_bps ?? 0),
            Boolean(oldAlloc.tax_inclusive),
            `Transferred from ${oldAlloc.allocation_number}: ${dto.reason.trim()}`,
            actorId ?? null,
          ],
        );

        if (nextFee > 0) {
          const newContext: DormBillingContext = {
            id: newId,
            allocationNumber: newNumber,
            residentId: String(oldAlloc.resident_id),
            startDate: transferDate,
            endDate: oldEnd,
            billingCycle: oldAlloc.billing_cycle,
            feeAmountPaise: nextFee,
            dueDay: oldAlloc.due_day,
            sacCode: (oldAlloc.sac_code as string | null) ?? null,
            gstRateBps: Number(oldAlloc.gst_rate_bps ?? 0),
            taxInclusive: Boolean(oldAlloc.tax_inclusive),
          };
          const initialThrough = this.deriveInitialPeriodEnd(
            transferDate,
            oldEnd,
            oldAlloc.billing_cycle,
          );
          if (initialThrough >= transferDate) {
            await this.ensureCycleChargesThrough(
              client,
              orgId,
              newContext,
              initialThrough,
              actor,
              {
                notePrefix: 'Transfer initial bed fee',
                sourceEvent: 'transfer_initial',
              },
            );
          }
        }

        await client.query(
          `UPDATE dorm_beds SET operational_status = 'occupied', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
          [orgId, dto.targetBedId],
        );
        await this.syncBedRoomSpaceStatusInTx(client, orgId, dto.targetBedId);

        await this.recordAuditLogInTx(
          client,
          orgId,
          id,
          'transferred',
          actor,
          dto.reason.trim(),
          {
            fromBedId: oldAlloc.bed_id,
            toBedId: dto.targetBedId,
            newAllocationId: newId,
            transferDate,
          },
        );
        await this.recordAuditLogInTx(
          client,
          orgId,
          newId,
          'created',
          actor,
          dto.reason.trim(),
          {
            previousAllocationId: id,
            fromBedId: oldAlloc.bed_id,
            toBedId: dto.targetBedId,
            transferDate,
          },
        );

        return newId;
      },
    );

    return this.getAllocationById(orgId, newAllocationId);
  }

  async cancelAllocation(
    orgId: string,
    id: string,
    dto: CancelDormAllocationDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorInfo = this.normalizeActor(actor);
    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM dorm_allocations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, id],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(`Dormitory allocation '${id}' not found.`);
      }
      if (allocRes.rows[0].status !== 'reserved') {
        throw new ConflictException(
          'Only reserved allocations can be cancelled.',
        );
      }

      await client.query(
        `UPDATE dorm_allocations
         SET status = 'cancelled',
             cancellation_reason = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
        [dto.reason?.trim() || null, orgId, id],
      );

      const payRes = await client.query<{ paid: string }>(
        `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS paid
         FROM dorm_payments WHERE organization_id = $1 AND allocation_id = $2 AND status = 'posted';`,
        [orgId, id],
      );
      let voidedPending = false;
      if (Number(payRes.rows[0]?.paid ?? 0) === 0) {
        const voidRes = await client.query<{ id: string }>(
          `UPDATE dorm_fee_charges
           SET status = 'void',
               void_reason = 'Allocation cancelled',
               voided_at = CURRENT_TIMESTAMP,
               voided_by = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND allocation_id = $3 AND status = 'pending'
           RETURNING id;`,
          [actorInfo.userId, orgId, id],
        );
        voidedPending = voidRes.rows.length > 0;
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'cancelled',
        actor,
        dto.reason?.trim() || null,
        { voidedPending },
      );
    });

    return this.getAllocationById(orgId, id);
  }

  async addFeeCharge(
    orgId: string,
    allocationId: string,
    dto: CreateDormFeeChargeDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    if (dto.periodEnd < dto.periodStart) {
      throw new BadRequestException(
        'periodEnd cannot be earlier than periodStart.',
      );
    }
    if (dto.chargeType !== 'discount' && dto.baseAmountPaise < 0) {
      throw new BadRequestException('Only discount charges may be negative.');
    }
    if (dto.chargeType === 'discount' && dto.baseAmountPaise === 0) {
      throw new BadRequestException('Discount amount cannot be zero.');
    }

    const basePaise =
      dto.chargeType === 'discount' && dto.baseAmountPaise > 0
        ? -dto.baseAmountPaise
        : dto.baseAmountPaise;

    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query<{
        id: string;
        resident_id: string;
        status: string;
        sac_code: string | null;
        gst_rate_bps: number | null;
        tax_inclusive: boolean | null;
      }>(
        `SELECT id, resident_id, status, sac_code, gst_rate_bps, tax_inclusive
         FROM dorm_allocations WHERE organization_id = $1 AND id = $2;`,
        [orgId, allocationId],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(
          `Dormitory allocation '${allocationId}' not found.`,
        );
      }
      if (allocRes.rows[0].status === 'cancelled') {
        throw new ConflictException(
          'Cannot add charges to a cancelled allocation.',
        );
      }

      const sacCode =
        dto.sacCode !== undefined
          ? dto.sacCode?.trim().toUpperCase() || null
          : allocRes.rows[0].sac_code;
      const gstRateBps =
        dto.chargeType === 'discount'
          ? 0
          : (dto.gstRateBps ?? Number(allocRes.rows[0].gst_rate_bps ?? 0));
      const taxInclusive =
        dto.taxInclusive ?? Boolean(allocRes.rows[0].tax_inclusive);

      const replacesChargeId = dto.replacesChargeId?.trim() || null;
      if (replacesChargeId) {
        const prevRes = await client.query<{ id: string }>(
          `SELECT id FROM dorm_fee_charges
           WHERE organization_id = $1 AND allocation_id = $2 AND id = $3
           LIMIT 1;`,
          [orgId, allocationId, replacesChargeId],
        );
        if (prevRes.rows.length === 0) {
          throw new BadRequestException(
            `Referenced charge '${replacesChargeId}' was not found on this allocation.`,
          );
        }
      }

      const chargeId = await this.insertFeeChargeInTx(client, orgId, {
        allocationId,
        residentId: allocRes.rows[0].resident_id,
        chargeType: dto.chargeType,
        periodStart: dto.periodStart,
        periodEnd: dto.periodEnd,
        dueDate: dto.dueDate,
        baseAmountPaise: basePaise,
        sacCode,
        gstRateBps,
        taxInclusive,
        replacesChargeId,
        sourceEvent: 'manual',
        notes: dto.notes?.trim() || null,
        actorId,
      });

      await this.touchAllocationInTx(client, orgId, allocationId);

      await this.recordAuditLogInTx(
        client,
        orgId,
        allocationId,
        'charge_added',
        actor,
        dto.notes?.trim() || null,
        {
          chargeId,
          chargeType: dto.chargeType,
          baseAmountPaise: basePaise,
          gstRateBps,
          replacesChargeId,
        },
      );
    });

    return this.getAllocationById(orgId, allocationId);
  }

  async voidFeeCharge(
    orgId: string,
    chargeId: string,
    dto: VoidDormFeeChargeDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorInfo = this.normalizeActor(actor);
    const reason = dto.reason.trim();
    if (reason.length < 5) {
      throw new BadRequestException(
        'Please provide a clear reason (at least 5 characters).',
      );
    }
    const allocationId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const chRes = await client.query<{
          id: string;
          allocation_id: string;
          charge_type: string;
          net_amount_paise: string | number;
          paid_amount_paise: string | number;
          status: string;
        }>(
          `SELECT id, allocation_id, charge_type, net_amount_paise, paid_amount_paise, status
           FROM dorm_fee_charges
           WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
          [orgId, chargeId],
        );
        if (chRes.rows.length === 0) {
          throw new NotFoundException(
            `Dormitory fee charge '${chargeId}' not found.`,
          );
        }
        const ch = chRes.rows[0];
        if (ch.status === 'void' || ch.status === 'waived') {
          throw new ConflictException(`Charge is already '${ch.status}'.`);
        }
        if (Number(ch.paid_amount_paise ?? 0) > 0) {
          throw new ConflictException(
            'Cannot void a fee charge with payments applied. Reverse the payment(s) first.',
          );
        }

        await client.query(
          `UPDATE dorm_fee_charges
           SET status = 'void',
               void_reason = $1,
               voided_at = CURRENT_TIMESTAMP,
               voided_by = $2,
               void_covers_period = (charge_type IN ('bed_fee', 'prorated_fee')),
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4;`,
          [reason, actorInfo.userId, orgId, chargeId],
        );

        await this.touchAllocationInTx(client, orgId, ch.allocation_id);

        await this.recordAuditLogInTx(
          client,
          orgId,
          ch.allocation_id,
          'charge_voided',
          actor,
          reason,
          {
            chargeId,
            chargeType: ch.charge_type,
            netAmountPaise: Number(ch.net_amount_paise ?? 0),
          },
        );

        return ch.allocation_id;
      },
    );

    return this.getAllocationById(orgId, allocationId);
  }

  async recordPayment(
    orgId: string,
    allocationId: string,
    dto: RecordDormPaymentDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    const paymentDate = dto.paymentDate ?? getTodayKolkata();

    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query<{
        id: string;
        allocation_number: string;
        resident_id: string;
        resident_name: string;
        property_id: string | null;
        business_id: string | null;
      }>(
        `SELECT a.id, a.allocation_number, a.resident_id, r.name AS resident_name,
                p.id AS property_id, dr.business_id
         FROM dorm_allocations a
         JOIN dorm_residents r ON r.id = a.resident_id
         JOIN dorm_beds db ON db.id = a.bed_id
         JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
         LEFT JOIN spaces sp ON sp.id = dr.space_id
         LEFT JOIN floors f ON f.id = sp.floor_id
         LEFT JOIN buildings b ON b.id = f.building_id
         LEFT JOIN properties p ON p.id = b.property_id
         WHERE a.organization_id = $1 AND a.id = $2;`,
        [orgId, allocationId],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(
          `Dormitory allocation '${allocationId}' not found.`,
        );
      }
      const alloc = allocRes.rows[0];

      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM dorm_payments WHERE organization_id = $1;`,
        [orgId],
      );
      const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
      const receiptNumber = this.makeCode('DREC', paymentDate, seq);
      const paymentId = `dpay-${crypto.randomUUID().slice(0, 12)}`;

      await client.query(
        `INSERT INTO dorm_payments (
          id, organization_id, allocation_id, resident_id, receipt_number,
          payment_date, amount_paise, payment_method, reference_number,
          status, recorded_by, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'posted', $10, $11);`,
        [
          paymentId,
          orgId,
          allocationId,
          alloc.resident_id,
          receiptNumber,
          paymentDate,
          dto.amountPaise,
          dto.paymentMethod,
          dto.referenceNumber?.trim() || null,
          actorId ?? null,
          dto.notes?.trim() || null,
        ],
      );

      // Apply FIFO payment allocation onto pending/partially_paid fee charges
      let remaining = dto.amountPaise;
      const openCharges = await client.query<{
        id: string;
        net_amount_paise: string | number;
        paid_amount_paise: string | number;
      }>(
        `SELECT id, net_amount_paise, paid_amount_paise
         FROM dorm_fee_charges
         WHERE organization_id = $1 AND allocation_id = $2
           AND status IN ('pending', 'partially_paid')
         ORDER BY due_date ASC, created_at ASC
         FOR UPDATE;`,
        [orgId, allocationId],
      );

      for (const ch of openCharges.rows) {
        if (remaining <= 0) break;
        const net = Number(ch.net_amount_paise);
        const paid = Number(ch.paid_amount_paise);
        const due = Math.max(0, net - paid);
        if (due <= 0) continue;

        const applied = Math.min(remaining, due);
        const nextPaid = paid + applied;
        const nextStatus = nextPaid >= net ? 'paid' : 'partially_paid';

        await client.query(
          `UPDATE dorm_fee_charges
           SET paid_amount_paise = $1, status = $2, updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4;`,
          [nextPaid, nextStatus, orgId, ch.id],
        );
        remaining -= applied;
      }

      if (dto.financeAccountId) {
        const accRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_accounts
           WHERE organization_id = $1 AND id = $2 AND status = 'active';`,
          [orgId, dto.financeAccountId],
        );
        if (accRes.rows.length === 0) {
          throw new BadRequestException(
            `Finance account '${dto.financeAccountId}' is invalid or archived.`,
          );
        }

        await client.query(
          `INSERT INTO finance_categories (id, organization_id, name, kind, is_system)
           VALUES ($1, $2, 'Dormitory Collections', 'income', TRUE)
           ON CONFLICT (organization_id, kind, name) DO NOTHING;`,
          [`fcat-${crypto.randomUUID().slice(0, 12)}`, orgId],
        );
        const catRes = await client.query<{ id: string }>(
          `SELECT id FROM finance_categories
           WHERE organization_id = $1 AND kind = 'income' AND name = 'Dormitory Collections'
           LIMIT 1;`,
          [orgId],
        );
        const categoryId = catRes.rows[0]?.id;
        const finCountRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM finance_transactions WHERE organization_id = $1;`,
          [orgId],
        );
        const finSeq = (finCountRes.rows[0]?.cnt ?? 0) + 1;
        const txNumber = this.makeCode('FIN', paymentDate, finSeq);

        await client.query(
          `INSERT INTO finance_transactions (
            id, organization_id, transaction_number, transaction_date, transaction_type,
            account_id, category_id, amount_paise, payment_method, counterparty,
            reference_number, property_id, business_id, source_type, source_id, status, recorded_by, notes
          ) VALUES (
            $1, $2, $3, $4, 'income',
            $5, $6, $7, $8, $9,
            $10, $11, $12, 'dorm_payment', $13, 'posted', $14, $15
          );`,
          [
            `fin-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            txNumber,
            paymentDate,
            dto.financeAccountId,
            categoryId,
            dto.amountPaise,
            dto.paymentMethod,
            alloc.resident_name,
            dto.referenceNumber?.trim() || receiptNumber,
            alloc.property_id,
            alloc.business_id,
            paymentId,
            actorId ?? null,
            `Dormitory receipt ${receiptNumber} (${alloc.allocation_number})`,
          ],
        );
      }

      await this.touchAllocationInTx(client, orgId, allocationId);

      await this.recordAuditLogInTx(
        client,
        orgId,
        allocationId,
        'payment_recorded',
        actor,
        dto.notes?.trim() || null,
        {
          paymentId,
          receiptNumber,
          amountPaise: dto.amountPaise,
          paymentMethod: dto.paymentMethod,
        },
      );
    });

    return this.getAllocationById(orgId, allocationId);
  }

  async reversePayment(
    orgId: string,
    paymentId: string,
    dto: ReverseDormPaymentDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    const allocationId = await this.db.tenantTransaction(
      orgId,
      async (client) => {
        const pRes = await client.query<{
          id: string;
          allocation_id: string;
          receipt_number: string;
          amount_paise: string | number;
          status: string;
        }>(
          `SELECT id, allocation_id, receipt_number, amount_paise, status
         FROM dorm_payments WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
          [orgId, paymentId],
        );
        if (pRes.rows.length === 0) {
          throw new NotFoundException(
            `Dormitory payment '${paymentId}' not found.`,
          );
        }
        const p = pRes.rows[0];
        if (p.status === 'reversed') {
          throw new ConflictException(
            'Dormitory payment receipt has already been reversed.',
          );
        }

        await client.query(
          `UPDATE dorm_payments
         SET status = 'reversed',
             reversed_at = CURRENT_TIMESTAMP,
             reversal_reason = $1,
             reversed_by = $2
         WHERE organization_id = $3 AND id = $4;`,
          [dto.reason.trim(), actorId ?? null, orgId, paymentId],
        );

        // Recompute paid_amount_paise on allocation charges from remaining posted payments
        const totalPostedRes = await client.query<{ paid: string }>(
          `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS paid
         FROM dorm_payments
         WHERE organization_id = $1 AND allocation_id = $2 AND status = 'posted';`,
          [orgId, p.allocation_id],
        );
        let remaining = Number(totalPostedRes.rows[0]?.paid ?? 0);

        const charges = await client.query<{
          id: string;
          net_amount_paise: string | number;
          status: string;
        }>(
          `SELECT id, net_amount_paise, status
         FROM dorm_fee_charges
         WHERE organization_id = $1 AND allocation_id = $2
           AND status NOT IN ('void', 'waived')
         ORDER BY due_date ASC, created_at ASC
         FOR UPDATE;`,
          [orgId, p.allocation_id],
        );
        for (const ch of charges.rows) {
          const net = Math.max(0, Number(ch.net_amount_paise));
          const applied = Math.min(remaining, net);
          const nextStatus =
            applied === 0
              ? 'pending'
              : applied >= net
                ? 'paid'
                : 'partially_paid';
          await client.query(
            `UPDATE dorm_fee_charges
           SET paid_amount_paise = $1, status = $2, updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4;`,
            [applied, nextStatus, orgId, ch.id],
          );
          remaining -= applied;
        }

        await client.query(
          `UPDATE finance_transactions
         SET status = 'reversed',
             reversed_at = CURRENT_TIMESTAMP,
             reversal_reason = $1,
             reversed_by = $2
         WHERE organization_id = $3
           AND source_type = 'dorm_payment'
           AND source_id = $4
           AND status = 'posted';`,
          [
            `Dormitory receipt ${p.receipt_number} reversed: ${dto.reason.trim()}`,
            actorId ?? null,
            orgId,
            paymentId,
          ],
        );

        await this.touchAllocationInTx(client, orgId, p.allocation_id);

        await this.recordAuditLogInTx(
          client,
          orgId,
          p.allocation_id,
          'payment_reversed',
          actor,
          dto.reason.trim(),
          {
            paymentId,
            receiptNumber: p.receipt_number,
            amountPaise: Number(p.amount_paise ?? 0),
          },
        );

        return p.allocation_id;
      },
    );

    return this.getAllocationById(orgId, allocationId);
  }

  async recordDeposit(
    orgId: string,
    allocationId: string,
    dto: RecordDormDepositDto,
    actor?: ActorInput,
  ): Promise<DormAllocation> {
    const actorId = this.normalizeActor(actor).userId ?? undefined;
    const txDate = dto.transactionDate ?? getTodayKolkata();
    parseYmd(txDate);

    await this.db.tenantTransaction(orgId, async (client) => {
      const allocRes = await client.query<{
        id: string;
        resident_id: string;
        deposit_paid_paise: string | number;
      }>(
        `SELECT id, resident_id, deposit_paid_paise
         FROM dorm_allocations WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, allocationId],
      );
      if (allocRes.rows.length === 0) {
        throw new NotFoundException(
          `Dormitory allocation '${allocationId}' not found.`,
        );
      }
      const alloc = allocRes.rows[0];
      const currentHeld = Number(alloc.deposit_paid_paise ?? 0);
      if (
        (dto.transactionType === 'refunded' ||
          dto.transactionType === 'deducted') &&
        dto.amountPaise > currentHeld
      ) {
        throw new BadRequestException(
          `Cannot ${dto.transactionType} more than held security deposit (${currentHeld} paise).`,
        );
      }

      const nextHeld =
        dto.transactionType === 'received'
          ? currentHeld + dto.amountPaise
          : currentHeld - dto.amountPaise;

      await client.query(
        `INSERT INTO dorm_deposit_transactions (
          id, organization_id, allocation_id, resident_id, transaction_type,
          amount_paise, transaction_date, payment_method, reference_number, notes, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);`,
        [
          `ddep-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          allocationId,
          alloc.resident_id,
          dto.transactionType,
          dto.amountPaise,
          txDate,
          dto.paymentMethod ?? 'UPI',
          dto.referenceNumber?.trim() || null,
          dto.notes?.trim() || null,
          actorId ?? null,
        ],
      );

      await client.query(
        `UPDATE dorm_allocations SET deposit_paid_paise = $1, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
        [nextHeld, orgId, allocationId],
      );

      await this.recordAuditLogInTx(
        client,
        orgId,
        allocationId,
        'deposit_recorded',
        actor,
        dto.notes?.trim() || null,
        {
          transactionType: dto.transactionType,
          amountPaise: dto.amountPaise,
          paymentMethod: dto.paymentMethod ?? 'UPI',
          depositHeldAfterPaise: nextHeld,
        },
      );
    });

    return this.getAllocationById(orgId, allocationId);
  }

  async getSummary(
    orgId: string,
    scope?: {
      businessIds: 'all' | string[];
      propertyIds: 'all' | string[];
    },
  ): Promise<DormitorySummary> {
    const key = hashCacheKey({
      businessIds:
        scope === undefined
          ? 'all'
          : scope.businessIds === 'all'
            ? 'all'
            : [...new Set(scope.businessIds)].sort(),
      propertyIds:
        scope === undefined
          ? 'all'
          : scope.propertyIds === 'all'
            ? 'all'
            : [...new Set(scope.propertyIds)].sort(),
      today: getTodayKolkata(),
    });
    const loader = () => this.loadSummary(orgId, scope);
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.DORMITORY,
        key: `summary:${key}`,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  private async loadSummary(
    orgId: string,
    scope?: {
      businessIds: 'all' | string[];
      propertyIds: 'all' | string[];
    },
  ): Promise<DormitorySummary> {
    const today = getTodayKolkata();
    const parts = parseYmd(today);
    const monthStart = formatYmd(parts.year, parts.month, 1);
    const monthEnd = formatYmd(
      parts.year,
      parts.month,
      daysInMonth(parts.year, parts.month),
    );

    const isScoped = Boolean(
      scope && (scope.businessIds !== 'all' || scope.propertyIds !== 'all'),
    );
    const buildBedScope = (baseParams: unknown[]) => {
      if (!scope || !isScoped) return { clause: '', params: baseParams };
      const next = [...baseParams];
      let pIdx = next.length + 1;
      const conds: string[] = [];
      if (scope.businessIds === 'all') {
        conds.push('dr.business_id IS NOT NULL');
      } else if (scope.businessIds.length > 0) {
        conds.push(`dr.business_id = ANY($${pIdx++}::text[])`);
        next.push(scope.businessIds);
      }
      if (scope.propertyIds === 'all') {
        conds.push('b.property_id IS NOT NULL');
      } else if (scope.propertyIds.length > 0) {
        conds.push(`b.property_id = ANY($${pIdx++}::text[])`);
        next.push(scope.propertyIds);
      }
      if (conds.length === 0)
        return { clause: 'AND FALSE', params: baseParams };
      return { clause: `AND (${conds.join(' OR ')})`, params: next };
    };

    const bedScope = buildBedScope([orgId]);
    const allocScope = buildBedScope([orgId]);
    const moneyScope = buildBedScope([orgId, today, monthStart, monthEnd]);

    const [bedRes, allocRes, moneyRes] = await this.db.tenantTransaction(
      orgId,
      (client) =>
        runSequentially([
          () =>
            client.query(
              `SELECT
              COUNT(*)::int AS "totalBeds",
              COUNT(*) FILTER (WHERE db.is_sellable = TRUE)::int AS "sellableBeds",
              COUNT(*) FILTER (
                WHERE db.is_sellable = TRUE
                  AND db.operational_status = 'available'
                  AND db.housekeeping_status != 'out_of_order'
              )::int AS "availableBeds",
              COUNT(*) FILTER (WHERE db.operational_status = 'occupied')::int AS "occupiedBeds",
              COUNT(*) FILTER (
                WHERE db.operational_status = 'maintenance' OR db.housekeeping_status = 'out_of_order'
              )::int AS "maintenanceBeds",
              COUNT(*) FILTER (WHERE db.housekeeping_status = 'dirty')::int AS "dirtyBeds"
            FROM dorm_beds db
            JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
            LEFT JOIN spaces s ON s.id = dr.space_id
            LEFT JOIN floors f ON f.id = s.floor_id
            LEFT JOIN buildings b ON b.id = f.building_id
            WHERE db.organization_id = $1 AND (s.id IS NULL OR s.status != 'inactive')
              ${bedScope.clause};`,
              bedScope.params,
            ),
          () =>
            client.query(
              `SELECT
              COUNT(DISTINCT a.resident_id) FILTER (WHERE a.status = 'active')::int AS "activeResidentsCount",
              COUNT(*) FILTER (WHERE a.status = 'reserved')::int AS "reservedAllocationsCount"
            FROM dorm_allocations a
            JOIN dorm_beds db ON db.id = a.bed_id
            JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
            LEFT JOIN spaces s ON s.id = dr.space_id
            LEFT JOIN floors f ON f.id = s.floor_id
            LEFT JOIN buildings b ON b.id = f.building_id
            WHERE a.organization_id = $1
              ${allocScope.clause};`,
              allocScope.params,
            ),
          () =>
            client.query(
              `SELECT
              COALESCE((
                SELECT SUM(GREATEST(0, dc.net_amount_paise - dc.paid_amount_paise))
                FROM dorm_fee_charges dc
                JOIN dorm_allocations a ON a.id = dc.allocation_id
                JOIN dorm_beds db ON db.id = a.bed_id
                JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
                LEFT JOIN spaces s ON s.id = dr.space_id
                LEFT JOIN floors f ON f.id = s.floor_id
                LEFT JOIN buildings b ON b.id = f.building_id
                WHERE dc.organization_id = $1
                  AND dc.status IN ('pending', 'partially_paid')
                  ${moneyScope.clause}
              ), 0)::bigint AS "totalDueFeesPaise",
              COALESCE((
                SELECT SUM(GREATEST(0, dc.net_amount_paise - dc.paid_amount_paise))
                FROM dorm_fee_charges dc
                JOIN dorm_allocations a ON a.id = dc.allocation_id
                JOIN dorm_beds db ON db.id = a.bed_id
                JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
                LEFT JOIN spaces s ON s.id = dr.space_id
                LEFT JOIN floors f ON f.id = s.floor_id
                LEFT JOIN buildings b ON b.id = f.building_id
                WHERE dc.organization_id = $1
                  AND dc.status IN ('pending', 'partially_paid')
                  AND dc.due_date < $2::date
                  ${moneyScope.clause}
              ), 0)::bigint AS "overdueFeesPaise",
              COALESCE((
                SELECT SUM(dp.amount_paise)
                FROM dorm_payments dp
                JOIN dorm_allocations a ON a.id = dp.allocation_id
                JOIN dorm_beds db ON db.id = a.bed_id
                JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
                LEFT JOIN spaces s ON s.id = dr.space_id
                LEFT JOIN floors f ON f.id = s.floor_id
                LEFT JOIN buildings b ON b.id = f.building_id
                WHERE dp.organization_id = $1
                  AND dp.status = 'posted'
                  AND dp.payment_date BETWEEN $3::date AND $4::date
                  ${moneyScope.clause}
              ), 0)::bigint AS "collectedThisMonthPaise",
              COALESCE((
                SELECT SUM(
                  CASE WHEN ddt.transaction_type = 'received' THEN ddt.amount_paise ELSE -ddt.amount_paise END
                )
                FROM dorm_deposit_transactions ddt
                JOIN dorm_allocations a ON a.id = ddt.allocation_id
                JOIN dorm_beds db ON db.id = a.bed_id
                JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
                LEFT JOIN spaces s ON s.id = dr.space_id
                LEFT JOIN floors f ON f.id = s.floor_id
                LEFT JOIN buildings b ON b.id = f.building_id
                WHERE ddt.organization_id = $1
                  ${moneyScope.clause}
              ), 0)::bigint AS "depositsHeldPaise";`,
              moneyScope.params,
            ),
        ]),
    );

    const b = bedRes.rows[0] ?? {};
    const a = allocRes.rows[0] ?? {};
    const m = moneyRes.rows[0] ?? {};

    const sellableBeds = Number(b.sellableBeds ?? 0);
    const occupiedBeds = Number(b.occupiedBeds ?? 0);

    return {
      asOfDate: today,
      timezone: 'Asia/Kolkata',
      totalBeds: Number(b.totalBeds ?? 0),
      sellableBeds,
      availableBeds: Number(b.availableBeds ?? 0),
      occupiedBeds,
      maintenanceBeds: Number(b.maintenanceBeds ?? 0),
      dirtyBeds: Number(b.dirtyBeds ?? 0),
      occupancyPercent:
        sellableBeds > 0 ? Math.round((occupiedBeds / sellableBeds) * 100) : 0,
      activeResidentsCount: Number(a.activeResidentsCount ?? 0),
      reservedAllocationsCount: Number(a.reservedAllocationsCount ?? 0),
      totalDueFeesPaise: Number(m.totalDueFeesPaise ?? 0),
      overdueFeesPaise: Number(m.overdueFeesPaise ?? 0),
      collectedThisMonthPaise: Number(m.collectedThisMonthPaise ?? 0),
      depositsHeldPaise: Number(m.depositsHeldPaise ?? 0),
    };
  }

  async getSpacePropertyId(
    orgId: string,
    spaceId: string,
  ): Promise<string | null> {
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT b.property_id
       FROM spaces s
       JOIN floors f ON f.id = s.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE s.organization_id = $1 AND s.id = $2
       LIMIT 1;`,
      [orgId, spaceId],
    );
    return res.rows[0]?.property_id ?? null;
  }

  /** Entities a resident has been allocated to; an empty list means unassigned. */
  async getResidentScope(
    orgId: string,
    residentId: string,
  ): Promise<
    Array<{ businessId?: string | null; propertyId?: string | null }>
  > {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT DISTINCT dr.business_id, b.property_id
       FROM dorm_allocations da
       JOIN dorm_beds db ON db.id = da.bed_id
       JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
       LEFT JOIN spaces sp ON sp.id = dr.space_id
       LEFT JOIN floors f ON f.id = sp.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE da.organization_id = $1 AND da.resident_id = $2;`,
      [orgId, residentId],
    );
    return res.rows.map((r) => ({
      businessId: r.business_id ?? null,
      propertyId: r.property_id ?? null,
    }));
  }

  async getBedScope(
    orgId: string,
    bedId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT dr.business_id, b.property_id
       FROM dorm_beds db
       JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
       LEFT JOIN spaces s ON s.id = dr.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE db.organization_id = $1 AND db.id = $2
       LIMIT 1;`,
      [orgId, bedId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }

  async getAllocationScope(
    orgId: string,
    allocationId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT dr.business_id, b.property_id
       FROM dorm_allocations da
       JOIN dorm_beds db ON db.id = da.bed_id
       JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
       LEFT JOIN spaces s ON s.id = dr.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE da.organization_id = $1 AND da.id = $2
       LIMIT 1;`,
      [orgId, allocationId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }

  async getChargeScope(
    orgId: string,
    chargeId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT dr.business_id, b.property_id
       FROM dorm_fee_charges dc
       JOIN dorm_allocations da ON da.id = dc.allocation_id
       JOIN dorm_beds db ON db.id = da.bed_id
       JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
       LEFT JOIN spaces s ON s.id = dr.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE dc.organization_id = $1 AND dc.id = $2
       LIMIT 1;`,
      [orgId, chargeId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }

  async getPaymentScope(
    orgId: string,
    paymentId: string,
  ): Promise<{ businessId?: string | null; propertyId?: string | null }> {
    const res = await this.db.tenantQuery<{
      business_id: string | null;
      property_id: string | null;
    }>(
      orgId,
      `SELECT dr.business_id, b.property_id
       FROM dorm_payments dp
       JOIN dorm_allocations da ON da.id = dp.allocation_id
       JOIN dorm_beds db ON db.id = da.bed_id
       JOIN dorm_rooms dr ON dr.id = db.dorm_room_id
       LEFT JOIN spaces s ON s.id = dr.space_id
       LEFT JOIN floors f ON f.id = s.floor_id
       LEFT JOIN buildings b ON b.id = f.building_id
       WHERE dp.organization_id = $1 AND dp.id = $2
       LIMIT 1;`,
      [orgId, paymentId],
    );
    return {
      businessId: res.rows[0]?.business_id ?? null,
      propertyId: res.rows[0]?.property_id ?? null,
    };
  }
}
