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
import { runSequentially } from '../common/async.util.js';
import {
  addDaysYmd,
  getTodayKolkata,
  toYmdString,
} from '../common/date.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type {
  DepositTransaction,
  Lease,
  LeaseAuditAction,
  LeaseAuditDiffValue,
  LeaseAuditLog,
  LeaseBillingFrequency,
  LeaseBillingTiming,
  LeaseSpace,
  LeaseStatus,
  LeaseTermHistory,
  LeaseType,
  RentPaymentMethod,
  SpaceType,
} from '../common/types.js';
import { AuditService } from '../audit/audit.service.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { CreateLeaseDto } from './dto/create-lease.dto.js';
import { RecordDepositDto } from './dto/record-deposit.dto.js';
import { RenewLeaseDto } from './dto/renew-lease.dto.js';
import { TerminateLeaseDto } from './dto/terminate-lease.dto.js';
import { UpdateLeaseDto } from './dto/update-lease.dto.js';
import { VoidLeaseDto } from './dto/void-lease.dto.js';

type LeaseActor = string | AuthenticatedUser | undefined;

@Injectable()
export class LeasesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly funnel: FunnelService,
    private readonly audit: AuditService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private cached<T>(
    orgId: string,
    key: string,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.remember(
      {
        orgId,
        namespace: CACHE_NAMESPACES.LEASES,
        key,
        ttlSeconds: CACHE_TTL_SECONDS.ONE_MINUTE,
      },
      loader,
    );
  }

  private asOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private asOptionalTimestamp(value: unknown): string | null {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'string' && value.length > 0) return value;
    return null;
  }

  private normalizeActor(actor?: LeaseActor): {
    userId: string | null;
    fullName: string | null;
    email: string | null;
  } {
    if (!actor) {
      return { userId: null, fullName: null, email: null };
    }
    if (typeof actor === 'string') {
      return { userId: actor, fullName: null, email: null };
    }
    return {
      userId: actor.userId ?? null,
      fullName: actor.fullName ?? null,
      email: actor.email ?? null,
    };
  }

  private async recordAuditLogInTx(
    client: pg.PoolClient,
    orgId: string,
    leaseId: string,
    action: LeaseAuditAction,
    actor: LeaseActor,
    reason: string | null,
    changes: Record<string, LeaseAuditDiffValue>,
  ): Promise<void> {
    const normalized = this.normalizeActor(actor);
    let actorName = normalized.fullName;
    let actorEmail = normalized.email;

    if (normalized.userId && (!actorName || !actorEmail)) {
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
        actorName = actorName ?? memberRes.rows[0].full_name ?? null;
        actorEmail = actorEmail ?? memberRes.rows[0].email ?? null;
      }
    }

    await client.query(
      `INSERT INTO lease_audit_logs (
        id, organization_id, lease_id, action, actor_user_id, actor_name, actor_email, reason, changes
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb);`,
      [
        `lal-${crypto.randomUUID().slice(0, 12)}`,
        orgId,
        leaseId,
        action,
        normalized.userId,
        actorName,
        actorEmail,
        reason?.trim() || null,
        JSON.stringify(changes),
      ],
    );

    await this.audit.record({
      client,
      category: 'tenancy',
      action: `lease.${action}`,
      organizationId: orgId,
      user: typeof actor === 'object' ? actor : undefined,
      actorUserId: normalized.userId,
      actorEmail,
      resourceType: 'lease',
      resourceId: leaseId,
      metadata: {
        reason: reason?.trim() || null,
        changes,
      },
    });
  }

  private async hasFinancialActivityInTx(
    client: pg.PoolClient,
    orgId: string,
    leaseId: string,
  ): Promise<boolean> {
    const res = await client.query(
      `SELECT 1 FROM rent_charges
       WHERE organization_id = $1 AND lease_id = $2 AND status != 'void'
       UNION ALL
       SELECT 1 FROM rent_payments
       WHERE organization_id = $1 AND lease_id = $2 AND status != 'reversed'
       UNION ALL
       SELECT 1 FROM finance_transactions
       WHERE organization_id = $1 AND lease_id = $2 AND status != 'reversed'
       UNION ALL
       SELECT 1 FROM leases
       WHERE organization_id = $1 AND id = $2 AND deposit_paid_paise > 0
       LIMIT 1;`,
      [orgId, leaseId],
    );
    return res.rows.length > 0;
  }

  private async validateSpacesExistInOrg(
    client: pg.PoolClient,
    orgId: string,
    spaceIds: string[],
  ): Promise<void> {
    const uniqueSpaceIds = Array.from(new Set(spaceIds));
    const spaceRes = await client.query<{
      id: string;
      identifier: string;
      status: string;
    }>(
      `SELECT id, identifier, status
       FROM spaces
       WHERE organization_id = $1 AND id = ANY($2::varchar[]);`,
      [orgId, uniqueSpaceIds],
    );

    if (spaceRes.rows.length !== uniqueSpaceIds.length) {
      throw new NotFoundException(
        'One or more selected spaces do not exist in this organization.',
      );
    }

    for (const s of spaceRes.rows) {
      if (s.status === 'inactive') {
        throw new ConflictException(
          `Space '${s.identifier}' is inactive and cannot be leased.`,
        );
      }
    }
  }

  private mapLeaseRow(row: Record<string, unknown>): Lease {
    const status = row.status as LeaseStatus;
    const hasNoFinancialActivity = Boolean(row.hasNoFinancialActivity);
    return {
      id: String(row.id),
      organizationId: String(row.organizationId),
      tenantId: String(row.tenantId),
      tenantName: this.asOptionalString(row.tenantName),
      tenantType: row.tenantType as Lease['tenantType'],
      tenantPhone: (row.tenantPhone as string | null) ?? null,
      leaseNumber: String(row.leaseNumber),
      leaseType: row.leaseType as LeaseType,
      previousLeaseId: (row.previousLeaseId as string | null) ?? null,
      startDate: toYmdString(row.startDate as string | Date) ?? '',
      endDate: toYmdString(row.endDate as string | Date | null),
      monthlyRentPaise: Number(row.monthlyRentPaise ?? 0),
      securityDepositPaise: Number(row.securityDepositPaise ?? 0),
      depositPaidPaise: Number(row.depositPaidPaise ?? 0),
      billingFrequency: row.billingFrequency as LeaseBillingFrequency,
      dueDay: Number(row.dueDay ?? 5),
      billingTiming:
        (row.billingTiming as LeaseBillingTiming | undefined) ?? 'prepaid',
      gracePeriodDays: Number(row.gracePeriodDays ?? 0),
      escalationPercentBps: Number(row.escalationPercentBps ?? 0),
      sacCode: (row.sacCode as string | null) ?? null,
      gstRateBps: Number(row.gstRateBps ?? 0),
      taxInclusive: Boolean(row.taxInclusive),
      tdsRateBps: Number(row.tdsRateBps ?? 0),
      status,
      terminationDate: toYmdString(row.terminationDate as string | Date | null),
      terminationReason: (row.terminationReason as string | null) ?? null,
      voidedAt: this.asOptionalTimestamp(row.voidedAt),
      voidedBy: (row.voidedBy as string | null) ?? null,
      voidReason: (row.voidReason as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      canEditIdentity:
        (status === 'draft' || status === 'active' || status === 'expired') &&
        hasNoFinancialActivity,
      canVoid:
        status !== 'void' && status !== 'renewed' && hasNoFinancialActivity,
      spaces: Array.isArray(row.spaces)
        ? (row.spaces as Record<string, unknown>[]).map((s) => ({
            id: String(s.id),
            leaseId: String(row.id),
            spaceId: String(s.spaceId),
            identifier: String(s.identifier),
            displayName: String(s.displayName),
            spaceType: s.spaceType as SpaceType,
            propertyName: this.asOptionalString(s.propertyName),
            buildingName: this.asOptionalString(s.buildingName),
            floorName: this.asOptionalString(s.floorName),
            allocatedRentPaise:
              s.allocatedRentPaise !== null &&
              s.allocatedRentPaise !== undefined
                ? Number(s.allocatedRentPaise)
                : null,
            startDate: toYmdString(s.startDate as string | Date) ?? '',
            endDate: toYmdString(s.endDate as string | Date | null),
            status: s.status as LeaseSpace['status'],
          }))
        : [],
      outstandingPaise: Number(row.outstandingPaise ?? 0),
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
    };
  }

  private async generateLeaseNumber(
    client: pg.PoolClient,
    orgId: string,
  ): Promise<string> {
    const today = getTodayKolkata();
    const year = today.slice(0, 4);
    const countRes = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM leases WHERE organization_id = $1;`,
      [orgId],
    );
    const seq = (countRes.rows[0]?.cnt ?? 0) + 1;
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `LSE-${year}-${String(seq).padStart(4, '0')}-${suffix}`;
  }

  private async validateSpacesAvailable(
    client: pg.PoolClient,
    orgId: string,
    spaceIds: string[],
    excludeLeaseId?: string,
  ): Promise<void> {
    const uniqueSpaceIds = Array.from(new Set(spaceIds));
    const spaceRes = await client.query<{
      id: string;
      identifier: string;
      status: string;
    }>(
      `SELECT id, identifier, status
       FROM spaces
       WHERE organization_id = $1 AND id = ANY($2::varchar[]);`,
      [orgId, uniqueSpaceIds],
    );

    if (spaceRes.rows.length !== uniqueSpaceIds.length) {
      throw new NotFoundException(
        'One or more selected spaces do not exist in this organization.',
      );
    }

    for (const s of spaceRes.rows) {
      if (s.status === 'inactive') {
        throw new ConflictException(
          `Space '${s.identifier}' is inactive and cannot be leased.`,
        );
      }
    }

    // Check overlapping active lease_spaces
    const activeLeaseRes = await client.query<{ identifier: string }>(
      `SELECT sp.identifier
       FROM lease_spaces ls
       JOIN leases l ON l.id = ls.lease_id
       JOIN spaces sp ON sp.id = ls.space_id
       WHERE ls.organization_id = $1
         AND ls.space_id = ANY($2::varchar[])
         AND ls.status = 'active'
         AND l.status = 'active'
         ${excludeLeaseId ? 'AND l.id != $3' : ''}
       LIMIT 1;`,
      excludeLeaseId
        ? [orgId, uniqueSpaceIds, excludeLeaseId]
        : [orgId, uniqueSpaceIds],
    );
    if (activeLeaseRes.rows.length > 0) {
      throw new ConflictException(
        `Space '${activeLeaseRes.rows[0].identifier}' is already allocated to an active lease.`,
      );
    }

    // Accommodation spaces (or spaces linked to a lodge/dorm room) cannot be leased
    const accommodationRes = await client.query<{ identifier: string }>(
      `SELECT sp.identifier
       FROM spaces sp
       WHERE sp.organization_id = $1
         AND sp.id = ANY($2::varchar[])
         AND (
           sp.space_type IN ('accommodation', 'lodge_room', 'dorm_bed')
           OR EXISTS (
             SELECT 1 FROM lodge_rooms lr
             WHERE lr.organization_id = sp.organization_id AND lr.space_id = sp.id
           )
           OR EXISTS (
             SELECT 1 FROM dorm_rooms dr
             WHERE dr.organization_id = sp.organization_id AND dr.space_id = sp.id
           )
         )
       LIMIT 1;`,
      [orgId, uniqueSpaceIds],
    );
    if (accommodationRes.rows.length > 0) {
      throw new ConflictException(
        `Space '${accommodationRes.rows[0].identifier}' is an accommodation space managed through Lodge/Dormitory rooms and cannot be leased.`,
      );
    }
  }

  async getAllLeases(
    orgId: string,
    filters?: {
      status?: LeaseStatus;
      tenantId?: string;
      spaceId?: string;
      expiringWithinDays?: number;
      includeVoid?: boolean;
    },
  ): Promise<Lease[]> {
    const expiringWithinDays =
      filters?.expiringWithinDays !== undefined &&
      Number.isFinite(filters.expiringWithinDays) &&
      filters.expiringWithinDays >= 0
        ? filters.expiringWithinDays
        : null;
    const key = hashCacheKey({
      status: filters?.status ?? null,
      tenantId: filters?.tenantId ?? null,
      spaceId: filters?.spaceId ?? null,
      expiringWithinDays,
      includeVoid: Boolean(filters?.includeVoid),
      today: getTodayKolkata(),
    });
    return this.cached(orgId, `list:${key}`, () =>
      this.loadAllLeases(orgId, filters),
    );
  }

  private async loadAllLeases(
    orgId: string,
    filters?: {
      status?: LeaseStatus;
      tenantId?: string;
      spaceId?: string;
      expiringWithinDays?: number;
      includeVoid?: boolean;
    },
  ): Promise<Lease[]> {
    const where: string[] = ['l.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.status) {
      where.push(`l.status = $${idx++}`);
      params.push(filters.status);
    } else if (!filters?.includeVoid) {
      where.push(`l.status != 'void'`);
    }
    if (filters?.tenantId) {
      where.push(`l.tenant_id = $${idx++}`);
      params.push(filters.tenantId);
    }
    if (filters?.spaceId) {
      where.push(
        `EXISTS (SELECT 1 FROM lease_spaces lsf WHERE lsf.lease_id = l.id AND lsf.space_id = $${idx++})`,
      );
      params.push(filters.spaceId);
    }
    if (
      filters?.expiringWithinDays !== undefined &&
      Number.isFinite(filters.expiringWithinDays) &&
      filters.expiringWithinDays >= 0
    ) {
      const today = getTodayKolkata();
      const horizon = addDaysYmd(today, filters.expiringWithinDays);
      where.push(
        `l.status = 'active' AND l.end_date IS NOT NULL AND l.end_date BETWEEN $${idx++} AND $${idx++}`,
      );
      params.push(today, horizon);
    }

    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        l.id,
        l.organization_id AS "organizationId",
        l.tenant_id AS "tenantId",
        t.name AS "tenantName",
        t.tenant_type AS "tenantType",
        t.phone AS "tenantPhone",
        l.lease_number AS "leaseNumber",
        l.lease_type AS "leaseType",
        l.previous_lease_id AS "previousLeaseId",
        l.start_date AS "startDate",
        l.end_date AS "endDate",
        l.monthly_rent_paise AS "monthlyRentPaise",
        l.security_deposit_paise AS "securityDepositPaise",
        l.deposit_paid_paise AS "depositPaidPaise",
        l.billing_frequency AS "billingFrequency",
        l.due_day AS "dueDay",
        l.billing_timing AS "billingTiming",
        l.grace_period_days AS "gracePeriodDays",
        l.escalation_percent_bps AS "escalationPercentBps",
        l.sac_code AS "sacCode",
        l.gst_rate_bps AS "gstRateBps",
        l.tax_inclusive AS "taxInclusive",
        l.tds_rate_bps AS "tdsRateBps",
        l.status,
        l.termination_date AS "terminationDate",
        l.termination_reason AS "terminationReason",
        l.voided_at AS "voidedAt",
        l.voided_by AS "voidedBy",
        l.void_reason AS "voidReason",
        l.notes,
        l.created_at AS "createdAt",
        l.updated_at AS "updatedAt",
        (
          l.deposit_paid_paise = 0
          AND NOT EXISTS (
            SELECT 1 FROM rent_charges rc
            WHERE rc.organization_id = l.organization_id AND rc.lease_id = l.id AND rc.status != 'void'
            UNION ALL
            SELECT 1 FROM rent_payments rp
            WHERE rp.organization_id = l.organization_id AND rp.lease_id = l.id AND rp.status != 'reversed'
            UNION ALL
            SELECT 1 FROM finance_transactions ft
            WHERE ft.organization_id = l.organization_id AND ft.lease_id = l.id AND ft.status != 'reversed'
          )
        ) AS "hasNoFinancialActivity",
        COALESCE(
          json_agg(
            json_build_object(
              'id', ls.id,
              'spaceId', sp.id,
              'identifier', sp.identifier,
              'displayName', sp.display_name,
              'spaceType', sp.space_type,
              'propertyId', p.id,
              'propertyName', p.name,
              'buildingName', b.name,
              'floorName', f.name,
              'allocatedRentPaise', ls.allocated_rent_paise,
              'startDate', ls.start_date,
              'endDate', ls.end_date,
              'status', ls.status
            )
          ) FILTER (WHERE ls.id IS NOT NULL),
          '[]'::json
        ) AS spaces,
        COALESCE((
          SELECT SUM(GREATEST(0, rc.net_amount_paise - rc.paid_amount_paise))
          FROM rent_charges rc
          WHERE rc.organization_id = l.organization_id
            AND rc.lease_id = l.id
            AND rc.status IN ('pending', 'partially_paid')
        ), 0)::bigint AS "outstandingPaise"
      FROM leases l
      JOIN tenants t ON t.id = l.tenant_id
      LEFT JOIN lease_spaces ls ON ls.lease_id = l.id
      LEFT JOIN spaces sp ON sp.id = ls.space_id
      LEFT JOIN floors f ON f.id = sp.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      WHERE ${where.join(' AND ')}
      GROUP BY l.id, t.id
      ORDER BY l.created_at DESC;`,
      params,
    );

    return res.rows.map((r) => this.mapLeaseRow(r));
  }

  async getLeaseById(orgId: string, id: string): Promise<Lease> {
    return this.cached(orgId, `by-id:${id}`, () =>
      this.loadLeaseById(orgId, id),
    );
  }

  private async loadLeaseById(orgId: string, id: string): Promise<Lease> {
    const res = await this.db.tenantQuery(
      orgId,
      `SELECT
        l.id,
        l.organization_id AS "organizationId",
        l.tenant_id AS "tenantId",
        t.name AS "tenantName",
        t.tenant_type AS "tenantType",
        t.phone AS "tenantPhone",
        l.lease_number AS "leaseNumber",
        l.lease_type AS "leaseType",
        l.previous_lease_id AS "previousLeaseId",
        l.start_date AS "startDate",
        l.end_date AS "endDate",
        l.monthly_rent_paise AS "monthlyRentPaise",
        l.security_deposit_paise AS "securityDepositPaise",
        l.deposit_paid_paise AS "depositPaidPaise",
        l.billing_frequency AS "billingFrequency",
        l.due_day AS "dueDay",
        l.billing_timing AS "billingTiming",
        l.grace_period_days AS "gracePeriodDays",
        l.escalation_percent_bps AS "escalationPercentBps",
        l.sac_code AS "sacCode",
        l.gst_rate_bps AS "gstRateBps",
        l.tax_inclusive AS "taxInclusive",
        l.tds_rate_bps AS "tdsRateBps",
        l.status,
        l.termination_date AS "terminationDate",
        l.termination_reason AS "terminationReason",
        l.voided_at AS "voidedAt",
        l.voided_by AS "voidedBy",
        l.void_reason AS "voidReason",
        l.notes,
        l.created_at AS "createdAt",
        l.updated_at AS "updatedAt",
        (
          l.deposit_paid_paise = 0
          AND NOT EXISTS (
            SELECT 1 FROM rent_charges rc
            WHERE rc.organization_id = l.organization_id AND rc.lease_id = l.id AND rc.status != 'void'
            UNION ALL
            SELECT 1 FROM rent_payments rp
            WHERE rp.organization_id = l.organization_id AND rp.lease_id = l.id AND rp.status != 'reversed'
            UNION ALL
            SELECT 1 FROM finance_transactions ft
            WHERE ft.organization_id = l.organization_id AND ft.lease_id = l.id AND ft.status != 'reversed'
          )
        ) AS "hasNoFinancialActivity",
        COALESCE(
          json_agg(
            json_build_object(
              'id', ls.id,
              'spaceId', sp.id,
              'identifier', sp.identifier,
              'displayName', sp.display_name,
              'spaceType', sp.space_type,
              'propertyId', p.id,
              'propertyName', p.name,
              'buildingName', b.name,
              'floorName', f.name,
              'allocatedRentPaise', ls.allocated_rent_paise,
              'startDate', ls.start_date,
              'endDate', ls.end_date,
              'status', ls.status
            )
          ) FILTER (WHERE ls.id IS NOT NULL),
          '[]'::json
        ) AS spaces,
        COALESCE((
          SELECT SUM(GREATEST(0, rc.net_amount_paise - rc.paid_amount_paise))
          FROM rent_charges rc
          WHERE rc.organization_id = l.organization_id
            AND rc.lease_id = l.id
            AND rc.status IN ('pending', 'partially_paid')
        ), 0)::bigint AS "outstandingPaise"
      FROM leases l
      JOIN tenants t ON t.id = l.tenant_id
      LEFT JOIN lease_spaces ls ON ls.lease_id = l.id
      LEFT JOIN spaces sp ON sp.id = ls.space_id
      LEFT JOIN floors f ON f.id = sp.floor_id
      LEFT JOIN buildings b ON b.id = f.building_id
      LEFT JOIN properties p ON p.id = b.property_id
      WHERE l.organization_id = $1 AND l.id = $2
      GROUP BY l.id, t.id;`,
      [orgId, id],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException(`Lease with ID '${id}' not found`);
    }

    const lease = this.mapLeaseRow(res.rows[0]);

    const [historyRes, depositRes, auditRes] = await this.db.tenantTransaction(
      orgId,
      async (client) =>
        runSequentially([
          () =>
            client.query(
              `SELECT
          lth.id,
          lth.lease_id AS "leaseId",
          lth.effective_from AS "effectiveFrom",
          lth.effective_to AS "effectiveTo",
          lth.monthly_rent_paise AS "monthlyRentPaise",
          lth.security_deposit_paise AS "securityDepositPaise",
          lth.billing_frequency AS "billingFrequency",
          lth.due_day AS "dueDay",
          lth.billing_timing AS "billingTiming",
          lth.change_reason AS "changeReason",
          lth.changed_by AS "changedBy",
          COALESCE(om.full_name, om.email) AS "changedByName",
          lth.created_at AS "createdAt"
        FROM lease_term_history lth
        LEFT JOIN organization_members om
          ON om.organization_id = lth.organization_id AND om.user_id = lth.changed_by
        WHERE lth.organization_id = $1 AND lth.lease_id = $2
        ORDER BY lth.effective_from ASC, lth.created_at ASC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
          id,
          organization_id AS "organizationId",
          lease_id AS "leaseId",
          tenant_id AS "tenantId",
          transaction_type AS "transactionType",
          amount_paise AS "amountPaise",
          transaction_date AS "transactionDate",
          payment_method AS "paymentMethod",
          reference_number AS "referenceNumber",
          notes,
          created_by AS "createdBy",
          created_at AS "createdAt"
        FROM deposit_transactions
        WHERE organization_id = $1 AND lease_id = $2
        ORDER BY transaction_date DESC, created_at DESC;`,
              [orgId, id],
            ),
          () =>
            client.query(
              `SELECT
          lal.id,
          lal.lease_id AS "leaseId",
          lal.action,
          lal.actor_user_id AS "actorUserId",
          COALESCE(lal.actor_name, om.full_name) AS "actorName",
          COALESCE(lal.actor_email, om.email) AS "actorEmail",
          lal.reason,
          lal.changes,
          lal.created_at AS "createdAt"
        FROM lease_audit_logs lal
        LEFT JOIN organization_members om
          ON om.organization_id = lal.organization_id AND om.user_id = lal.actor_user_id
        WHERE lal.organization_id = $1 AND lal.lease_id = $2
        ORDER BY lal.created_at DESC, lal.id DESC;`,
              [orgId, id],
            ),
        ]),
    );

    lease.termHistory = historyRes.rows.map((h): LeaseTermHistory => ({
      id: String(h.id),
      leaseId: String(h.leaseId),
      effectiveFrom: toYmdString(h.effectiveFrom as string | Date) ?? '',
      effectiveTo: toYmdString(h.effectiveTo as string | Date | null),
      monthlyRentPaise: Number(h.monthlyRentPaise),
      securityDepositPaise: Number(h.securityDepositPaise),
      billingFrequency: h.billingFrequency as LeaseBillingFrequency,
      dueDay: Number(h.dueDay),
      billingTiming:
        (h.billingTiming as LeaseBillingTiming | undefined) ?? 'prepaid',
      changeReason: (h.changeReason as string | null) ?? null,
      changedBy: (h.changedBy as string | null) ?? null,
      changedByName: (h.changedByName as string | null) ?? null,
      createdAt: String(h.createdAt),
    }));

    lease.depositTransactions = depositRes.rows.map(
      (d): DepositTransaction => ({
        id: String(d.id),
        organizationId: String(d.organizationId),
        leaseId: String(d.leaseId),
        tenantId: String(d.tenantId),
        transactionType:
          d.transactionType as DepositTransaction['transactionType'],
        amountPaise: Number(d.amountPaise),
        transactionDate: toYmdString(d.transactionDate as string | Date) ?? '',
        paymentMethod: d.paymentMethod as RentPaymentMethod,
        referenceNumber: (d.referenceNumber as string | null) ?? null,
        notes: (d.notes as string | null) ?? null,
        createdBy: (d.createdBy as string | null) ?? null,
        createdAt: String(d.createdAt),
      }),
    );

    lease.auditLogs = auditRes.rows.map((a): LeaseAuditLog => ({
      id: String(a.id),
      leaseId: String(a.leaseId),
      action: a.action as LeaseAuditAction,
      actorUserId: (a.actorUserId as string | null) ?? null,
      actorName: (a.actorName as string | null) ?? null,
      actorEmail: (a.actorEmail as string | null) ?? null,
      reason: (a.reason as string | null) ?? null,
      changes:
        a.changes && typeof a.changes === 'object'
          ? (a.changes as Record<string, LeaseAuditDiffValue>)
          : {},
      createdAt: String(a.createdAt),
    }));

    return lease;
  }

  async createLease(
    orgId: string,
    dto: CreateLeaseDto,
    actor?: LeaseActor,
  ): Promise<Lease> {
    if (dto.endDate && dto.endDate < dto.startDate) {
      throw new BadRequestException(
        'endDate cannot be earlier than startDate.',
      );
    }

    const actorInfo = this.normalizeActor(actor);
    const uniqueSpaceIds = Array.from(new Set(dto.spaceIds));
    const allocationMap = new Map<string, number>();
    for (const alloc of dto.spaceAllocations ?? []) {
      if (alloc.allocatedRentPaise !== undefined) {
        allocationMap.set(alloc.spaceId, alloc.allocatedRentPaise);
      }
    }

    const leaseId = `lse-${crypto.randomUUID().slice(0, 12)}`;
    const status = dto.status ?? 'active';
    const leaseType = dto.leaseType ?? 'residential';
    const securityDepositPaise = dto.securityDepositPaise ?? 0;
    const depositPaidPaise = dto.depositPaidPaise ?? 0;
    const billingFrequency = dto.billingFrequency ?? 'monthly';
    const dueDay = dto.dueDay ?? 5;
    const billingTiming = dto.billingTiming ?? 'prepaid';
    const gracePeriodDays = dto.gracePeriodDays ?? 0;
    const escalationPercentBps = dto.escalationPercentBps ?? 0;
    const sacCode = dto.sacCode?.trim().toUpperCase() || null;
    const gstRateBps = dto.gstRateBps ?? 0;
    const taxInclusive = dto.taxInclusive ?? false;
    const tdsRateBps = dto.tdsRateBps ?? 0;

    await this.db.tenantTransaction(orgId, async (client) => {
      const tenantCheck = await client.query(
        `SELECT id, status FROM tenants WHERE organization_id = $1 AND id = $2;`,
        [orgId, dto.tenantId],
      );
      if (tenantCheck.rows.length === 0) {
        throw new NotFoundException(
          `Tenant with ID '${dto.tenantId}' not found`,
        );
      }
      if (tenantCheck.rows[0].status !== 'active') {
        throw new ConflictException(
          'Cannot create a lease for an inactive tenant.',
        );
      }

      if (status === 'active') {
        await this.validateSpacesAvailable(client, orgId, uniqueSpaceIds);
      } else {
        await this.validateSpacesExistInOrg(client, orgId, uniqueSpaceIds);
      }

      const leaseNumber =
        dto.leaseNumber?.trim() ||
        (await this.generateLeaseNumber(client, orgId));

      await client.query(
        `INSERT INTO leases (
          id, organization_id, tenant_id, lease_number, lease_type,
          start_date, end_date, monthly_rent_paise, security_deposit_paise, deposit_paid_paise,
          billing_frequency, due_day, billing_timing, grace_period_days, escalation_percent_bps,
          sac_code, gst_rate_bps, tax_inclusive, tds_rate_bps,
          status, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21);`,
        [
          leaseId,
          orgId,
          dto.tenantId,
          leaseNumber,
          leaseType,
          dto.startDate,
          dto.endDate ?? null,
          dto.monthlyRentPaise,
          securityDepositPaise,
          depositPaidPaise,
          billingFrequency,
          dueDay,
          billingTiming,
          gracePeriodDays,
          escalationPercentBps,
          sacCode,
          gstRateBps,
          taxInclusive,
          tdsRateBps,
          status,
          dto.notes?.trim() || null,
        ],
      );

      for (const spaceId of uniqueSpaceIds) {
        const leaseSpaceId = `lsp-${crypto.randomUUID().slice(0, 12)}`;
        await client.query(
          `INSERT INTO lease_spaces (
            id, organization_id, lease_id, space_id, allocated_rent_paise, start_date, end_date, status
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, 'active');`,
          [
            leaseSpaceId,
            orgId,
            leaseId,
            spaceId,
            allocationMap.get(spaceId) ?? null,
            dto.startDate,
            dto.endDate ?? null,
          ],
        );

        if (status === 'active') {
          await client.query(
            `UPDATE spaces SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $1 AND id = $2;`,
            [orgId, spaceId],
          );
        }
      }

      // Initial term snapshot
      await client.query(
        `INSERT INTO lease_term_history (
          id, organization_id, lease_id, effective_from,
          monthly_rent_paise, security_deposit_paise, billing_frequency, due_day, billing_timing,
          change_reason, changed_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);`,
        [
          `lth-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          leaseId,
          dto.startDate,
          dto.monthlyRentPaise,
          securityDepositPaise,
          billingFrequency,
          dueDay,
          billingTiming,
          'Initial lease terms',
          actorInfo.userId,
        ],
      );

      if (depositPaidPaise > 0) {
        await client.query(
          `INSERT INTO deposit_transactions (
            id, organization_id, lease_id, tenant_id, transaction_type,
            amount_paise, transaction_date, payment_method, notes, created_by
          )
          VALUES ($1, $2, $3, $4, 'received', $5, $6, 'UPI', 'Initial security deposit recorded with lease', $7);`,
          [
            `dep-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            leaseId,
            dto.tenantId,
            depositPaidPaise,
            dto.startDate,
            actorInfo.userId,
          ],
        );
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        leaseId,
        'created',
        actor,
        'Lease created',
        {
          tenantId: { from: null, to: dto.tenantId },
          leaseType: { from: null, to: leaseType },
          status: { from: null, to: status },
          startDate: { from: null, to: dto.startDate },
          endDate: { from: null, to: dto.endDate ?? null },
          spaceIds: { from: [], to: uniqueSpaceIds },
          monthlyRentPaise: { from: null, to: dto.monthlyRentPaise },
          securityDepositPaise: { from: null, to: securityDepositPaise },
          depositPaidPaise: { from: null, to: depositPaidPaise },
          billingFrequency: { from: null, to: billingFrequency },
          dueDay: { from: null, to: dueDay },
          billingTiming: { from: null, to: billingTiming },
        },
      );
    });

    await this.funnel.recordMilestone(orgId, 'first_tenant_or_lease_created', {
      actorUserId: actorInfo.userId,
      metadata: { leaseId },
    });

    return this.getLeaseById(orgId, leaseId);
  }

  async updateLease(
    orgId: string,
    id: string,
    dto: UpdateLeaseDto,
    actor?: LeaseActor,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (
      existing.status === 'terminated' ||
      existing.status === 'renewed' ||
      existing.status === 'void'
    ) {
      throw new ConflictException(`Cannot modify a ${existing.status} lease.`);
    }

    const actorInfo = this.normalizeActor(actor);
    const nextTenantId = dto.tenantId ?? existing.tenantId;
    const nextLeaseType = dto.leaseType ?? existing.leaseType;
    const nextStartDate = dto.startDate ?? existing.startDate;
    const nextEndDate =
      dto.endDate !== undefined ? dto.endDate : (existing.endDate ?? null);
    if (nextEndDate && nextEndDate < nextStartDate) {
      throw new BadRequestException(
        'endDate cannot be earlier than startDate.',
      );
    }

    const existingSpaceIds = (existing.spaces ?? [])
      .filter((s) => s.status === 'active')
      .map((s) => s.spaceId);
    const nextSpaceIds =
      dto.spaceIds !== undefined
        ? Array.from(new Set(dto.spaceIds))
        : existingSpaceIds;

    const sortedExistingSpaces = [...existingSpaceIds].sort();
    const sortedNextSpaces = [...nextSpaceIds].sort();
    const spacesChanged =
      dto.spaceIds !== undefined &&
      (sortedNextSpaces.length !== sortedExistingSpaces.length ||
        sortedNextSpaces.some((s, i) => s !== sortedExistingSpaces[i]));

    const tenantChanged = nextTenantId !== existing.tenantId;
    const startDateChanged = nextStartDate !== existing.startDate;
    const endDateChanged = (nextEndDate ?? null) !== (existing.endDate ?? null);

    const nextMonthlyRent = dto.monthlyRentPaise ?? existing.monthlyRentPaise;
    const nextDeposit =
      dto.securityDepositPaise ?? existing.securityDepositPaise;
    const nextFreq = dto.billingFrequency ?? existing.billingFrequency;
    const nextDueDay = dto.dueDay ?? existing.dueDay;
    const nextBillingTiming = dto.billingTiming ?? existing.billingTiming;
    const nextGracePeriod = dto.gracePeriodDays ?? existing.gracePeriodDays;
    const nextEscalationBps =
      dto.escalationPercentBps ?? existing.escalationPercentBps;
    const nextSacCode =
      dto.sacCode !== undefined
        ? dto.sacCode?.trim().toUpperCase() || null
        : (existing.sacCode ?? null);
    const nextGstRateBps = dto.gstRateBps ?? existing.gstRateBps ?? 0;
    const nextTaxInclusive = dto.taxInclusive ?? Boolean(existing.taxInclusive);
    const nextTdsRateBps = dto.tdsRateBps ?? existing.tdsRateBps ?? 0;
    const nextNotes =
      dto.notes !== undefined
        ? dto.notes?.trim() || null
        : (existing.notes ?? null);

    const termsChanged =
      nextMonthlyRent !== existing.monthlyRentPaise ||
      nextDeposit !== existing.securityDepositPaise ||
      nextFreq !== existing.billingFrequency ||
      nextDueDay !== existing.dueDay ||
      nextBillingTiming !== existing.billingTiming;

    const effectiveFrom = dto.effectiveFrom ?? getTodayKolkata();
    const allocationMap = new Map<string, number>();
    for (const alloc of dto.spaceAllocations ?? []) {
      if (alloc.allocatedRentPaise !== undefined) {
        allocationMap.set(alloc.spaceId, alloc.allocatedRentPaise);
      }
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      const hasFinancialActivity = await this.hasFinancialActivityInTx(
        client,
        orgId,
        id,
      );
      if (
        (tenantChanged || startDateChanged || spacesChanged) &&
        hasFinancialActivity
      ) {
        throw new ConflictException(
          'Cannot change tenant, start date, or spaces on a lease that already has rent charges, payments, or deposit transactions. Terminate this lease and create a new one instead.',
        );
      }

      if (tenantChanged) {
        const tenantCheck = await client.query(
          `SELECT id, status FROM tenants WHERE organization_id = $1 AND id = $2;`,
          [orgId, nextTenantId],
        );
        if (tenantCheck.rows.length === 0) {
          throw new NotFoundException(
            `Tenant with ID '${nextTenantId}' not found`,
          );
        }
        if (tenantCheck.rows[0].status !== 'active') {
          throw new ConflictException(
            'Cannot assign a lease to an inactive tenant.',
          );
        }
      }

      if (spacesChanged) {
        if (existing.status === 'active') {
          await this.validateSpacesAvailable(client, orgId, nextSpaceIds, id);
        } else {
          await this.validateSpacesExistInOrg(client, orgId, nextSpaceIds);
        }

        const removedSpaceIds = existingSpaceIds.filter(
          (spId) => !nextSpaceIds.includes(spId),
        );
        const addedSpaceIds = nextSpaceIds.filter(
          (spId) => !existingSpaceIds.includes(spId),
        );

        if (removedSpaceIds.length > 0) {
          await client.query(
            `DELETE FROM lease_spaces
             WHERE organization_id = $1 AND lease_id = $2 AND space_id = ANY($3::varchar[]);`,
            [orgId, id, removedSpaceIds],
          );
          if (existing.status === 'active') {
            await this.releaseUnleasedSpacesInTx(
              client,
              orgId,
              removedSpaceIds,
            );
          }
        }

        for (const spaceId of addedSpaceIds) {
          await client.query(
            `INSERT INTO lease_spaces (
              id, organization_id, lease_id, space_id, allocated_rent_paise, start_date, end_date, status
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'active');`,
            [
              `lsp-${crypto.randomUUID().slice(0, 12)}`,
              orgId,
              id,
              spaceId,
              allocationMap.get(spaceId) ?? null,
              nextStartDate,
              nextEndDate ?? null,
            ],
          );

          if (existing.status === 'active') {
            await client.query(
              `UPDATE spaces SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $1 AND id = $2;`,
              [orgId, spaceId],
            );
          }
        }
      }

      if (!hasFinancialActivity && (startDateChanged || endDateChanged)) {
        await client.query(
          `UPDATE lease_spaces
           SET start_date = $1, end_date = $2
           WHERE organization_id = $3 AND lease_id = $4 AND status = 'active';`,
          [nextStartDate, nextEndDate ?? null, orgId, id],
        );
      }

      await client.query(
        `UPDATE leases
         SET
           tenant_id = $1,
           lease_type = $2,
           start_date = $3,
           end_date = $4,
           monthly_rent_paise = $5,
           security_deposit_paise = $6,
           billing_frequency = $7,
           due_day = $8,
           billing_timing = $9,
           grace_period_days = $10,
           escalation_percent_bps = $11,
           sac_code = $12,
           gst_rate_bps = $13,
           tax_inclusive = $14,
           tds_rate_bps = $15,
           notes = $16,
           updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $17 AND id = $18;`,
        [
          nextTenantId,
          nextLeaseType,
          nextStartDate,
          nextEndDate ?? null,
          nextMonthlyRent,
          nextDeposit,
          nextFreq,
          nextDueDay,
          nextBillingTiming,
          nextGracePeriod,
          nextEscalationBps,
          nextSacCode,
          nextGstRateBps,
          nextTaxInclusive,
          nextTdsRateBps,
          nextNotes,
          orgId,
          id,
        ],
      );

      if (
        (existing.status === 'draft' || !hasFinancialActivity) &&
        (termsChanged || startDateChanged)
      ) {
        const historyRowsRes = await client.query<{ id: string }>(
          `SELECT id FROM lease_term_history
           WHERE organization_id = $1 AND lease_id = $2
           ORDER BY effective_from ASC, created_at ASC;`,
          [orgId, id],
        );
        if (historyRowsRes.rows.length === 1) {
          await client.query(
            `UPDATE lease_term_history
             SET
               effective_from = $1,
               monthly_rent_paise = $2,
               security_deposit_paise = $3,
               billing_frequency = $4,
               due_day = $5,
               billing_timing = $6,
               change_reason = $7,
               changed_by = $8
             WHERE organization_id = $9 AND id = $10;`,
            [
              nextStartDate,
              nextMonthlyRent,
              nextDeposit,
              nextFreq,
              nextDueDay,
              nextBillingTiming,
              dto.changeReason?.trim() ||
                (existing.status === 'draft'
                  ? 'Draft lease updated'
                  : 'Lease updated'),
              actorInfo.userId,
              orgId,
              historyRowsRes.rows[0].id,
            ],
          );
        } else {
          if (startDateChanged && historyRowsRes.rows.length > 0) {
            await client.query(
              `UPDATE lease_term_history
               SET effective_from = $1
               WHERE organization_id = $2 AND id = $3;`,
              [nextStartDate, orgId, historyRowsRes.rows[0].id],
            );
          }
          if (termsChanged) {
            await client.query(
              `UPDATE lease_term_history
               SET effective_to = $1
               WHERE organization_id = $2 AND lease_id = $3 AND effective_to IS NULL;`,
              [effectiveFrom, orgId, id],
            );
            await client.query(
              `INSERT INTO lease_term_history (
                id, organization_id, lease_id, effective_from,
                monthly_rent_paise, security_deposit_paise, billing_frequency, due_day, billing_timing,
                change_reason, changed_by
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);`,
              [
                `lth-${crypto.randomUUID().slice(0, 12)}`,
                orgId,
                id,
                effectiveFrom,
                nextMonthlyRent,
                nextDeposit,
                nextFreq,
                nextDueDay,
                nextBillingTiming,
                dto.changeReason?.trim() || 'Lease terms updated',
                actorInfo.userId,
              ],
            );
          }
        }
      } else if (termsChanged) {
        // Close previous open term history row without overwriting historical terms
        await client.query(
          `UPDATE lease_term_history
           SET effective_to = $1
           WHERE organization_id = $2 AND lease_id = $3 AND effective_to IS NULL;`,
          [effectiveFrom, orgId, id],
        );

        await client.query(
          `INSERT INTO lease_term_history (
            id, organization_id, lease_id, effective_from,
            monthly_rent_paise, security_deposit_paise, billing_frequency, due_day, billing_timing,
            change_reason, changed_by
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);`,
          [
            `lth-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            id,
            effectiveFrom,
            nextMonthlyRent,
            nextDeposit,
            nextFreq,
            nextDueDay,
            nextBillingTiming,
            dto.changeReason?.trim() || 'Lease terms updated',
            actorInfo.userId,
          ],
        );
      }

      const changes: Record<string, LeaseAuditDiffValue> = {};
      if (tenantChanged)
        changes.tenantId = { from: existing.tenantId, to: nextTenantId };
      if (nextLeaseType !== existing.leaseType) {
        changes.leaseType = { from: existing.leaseType, to: nextLeaseType };
      }
      if (startDateChanged)
        changes.startDate = { from: existing.startDate, to: nextStartDate };
      if (endDateChanged) {
        changes.endDate = {
          from: existing.endDate ?? null,
          to: nextEndDate ?? null,
        };
      }
      if (spacesChanged)
        changes.spaceIds = { from: existingSpaceIds, to: nextSpaceIds };
      if (nextMonthlyRent !== existing.monthlyRentPaise) {
        changes.monthlyRentPaise = {
          from: existing.monthlyRentPaise,
          to: nextMonthlyRent,
        };
      }
      if (nextDeposit !== existing.securityDepositPaise) {
        changes.securityDepositPaise = {
          from: existing.securityDepositPaise,
          to: nextDeposit,
        };
      }
      if (nextFreq !== existing.billingFrequency) {
        changes.billingFrequency = {
          from: existing.billingFrequency,
          to: nextFreq,
        };
      }
      if (nextDueDay !== existing.dueDay)
        changes.dueDay = { from: existing.dueDay, to: nextDueDay };
      if (nextBillingTiming !== existing.billingTiming) {
        changes.billingTiming = {
          from: existing.billingTiming,
          to: nextBillingTiming,
        };
      }
      if (nextGracePeriod !== existing.gracePeriodDays) {
        changes.gracePeriodDays = {
          from: existing.gracePeriodDays,
          to: nextGracePeriod,
        };
      }
      if (nextEscalationBps !== existing.escalationPercentBps) {
        changes.escalationPercentBps = {
          from: existing.escalationPercentBps,
          to: nextEscalationBps,
        };
      }
      if (nextNotes !== (existing.notes ?? null)) {
        changes.notes = { from: existing.notes ?? null, to: nextNotes };
      }

      if (Object.keys(changes).length > 0) {
        await this.recordAuditLogInTx(
          client,
          orgId,
          id,
          'updated',
          actor,
          dto.changeReason?.trim() || 'Lease updated',
          changes,
        );
      }
    });

    return this.getLeaseById(orgId, id);
  }

  async renewLease(
    orgId: string,
    id: string,
    dto: RenewLeaseDto,
    actor?: LeaseActor,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (existing.status !== 'active' && existing.status !== 'expired') {
      throw new ConflictException(
        `Only active or expired leases can be renewed (current: ${existing.status}).`,
      );
    }
    if (dto.endDate && dto.endDate < dto.startDate) {
      throw new BadRequestException(
        'Renewal endDate cannot be earlier than startDate.',
      );
    }

    const actorInfo = this.normalizeActor(actor);
    const targetSpaceIds =
      dto.spaceIds && dto.spaceIds.length > 0
        ? Array.from(new Set(dto.spaceIds))
        : (existing.spaces ?? []).map((s) => s.spaceId);

    if (targetSpaceIds.length === 0) {
      throw new BadRequestException(
        'Renewed lease must allocate at least one space.',
      );
    }

    const newLeaseId = `lse-${crypto.randomUUID().slice(0, 12)}`;

    await this.db.tenantTransaction(orgId, async (client) => {
      // Check spaces available excluding the lease being renewed
      await this.validateSpacesAvailable(
        client,
        orgId,
        targetSpaceIds,
        existing.id,
      );

      // Release old spaces & mark old lease as renewed (preserving all its terms/charges/payments)
      await client.query(
        `UPDATE lease_spaces
         SET status = 'released', end_date = $1
         WHERE organization_id = $2 AND lease_id = $3 AND status = 'active';`,
        [dto.startDate, orgId, existing.id],
      );

      for (const oldSpace of existing.spaces ?? []) {
        if (!targetSpaceIds.includes(oldSpace.spaceId)) {
          await client.query(
            `UPDATE spaces SET status = 'available', updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $1 AND id = $2;`,
            [orgId, oldSpace.spaceId],
          );
        }
      }

      await client.query(
        `UPDATE leases
         SET status = 'renewed', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, existing.id],
      );

      const leaseNumber = await this.generateLeaseNumber(client, orgId);
      const securityDepositPaise =
        dto.securityDepositPaise ?? existing.securityDepositPaise;
      const billingFrequency =
        dto.billingFrequency ?? existing.billingFrequency;
      const dueDay = dto.dueDay ?? existing.dueDay;
      const billingTiming = dto.billingTiming ?? existing.billingTiming;
      const gracePeriodDays = dto.gracePeriodDays ?? existing.gracePeriodDays;
      const escalationPercentBps =
        dto.escalationPercentBps ?? existing.escalationPercentBps;
      const sacCode =
        dto.sacCode !== undefined
          ? dto.sacCode?.trim().toUpperCase() || null
          : (existing.sacCode ?? null);
      const gstRateBps = dto.gstRateBps ?? existing.gstRateBps ?? 0;
      const taxInclusive = dto.taxInclusive ?? Boolean(existing.taxInclusive);
      const tdsRateBps = dto.tdsRateBps ?? existing.tdsRateBps ?? 0;

      await client.query(
        `INSERT INTO leases (
          id, organization_id, tenant_id, lease_number, lease_type, previous_lease_id,
          start_date, end_date, monthly_rent_paise, security_deposit_paise, deposit_paid_paise,
          billing_frequency, due_day, billing_timing, grace_period_days, escalation_percent_bps,
          sac_code, gst_rate_bps, tax_inclusive, tds_rate_bps,
          status, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 'active', $21);`,
        [
          newLeaseId,
          orgId,
          existing.tenantId,
          leaseNumber,
          existing.leaseType,
          existing.id,
          dto.startDate,
          dto.endDate ?? null,
          dto.monthlyRentPaise,
          securityDepositPaise,
          existing.depositPaidPaise,
          billingFrequency,
          dueDay,
          billingTiming,
          gracePeriodDays,
          escalationPercentBps,
          sacCode,
          gstRateBps,
          taxInclusive,
          tdsRateBps,
          dto.notes?.trim() || `Renewed from ${existing.leaseNumber}`,
        ],
      );

      for (const spaceId of targetSpaceIds) {
        await client.query(
          `INSERT INTO lease_spaces (
            id, organization_id, lease_id, space_id, start_date, end_date, status
          )
          VALUES ($1, $2, $3, $4, $5, $6, 'active');`,
          [
            `lsp-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            newLeaseId,
            spaceId,
            dto.startDate,
            dto.endDate ?? null,
          ],
        );

        await client.query(
          `UPDATE spaces SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, spaceId],
        );
      }

      await client.query(
        `INSERT INTO lease_term_history (
          id, organization_id, lease_id, effective_from,
          monthly_rent_paise, security_deposit_paise, billing_frequency, due_day, billing_timing,
          change_reason, changed_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);`,
        [
          `lth-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          newLeaseId,
          dto.startDate,
          dto.monthlyRentPaise,
          securityDepositPaise,
          billingFrequency,
          dueDay,
          billingTiming,
          `Renewed from lease ${existing.leaseNumber}`,
          actorInfo.userId,
        ],
      );

      await this.recordAuditLogInTx(
        client,
        orgId,
        existing.id,
        'renewed',
        actor,
        `Renewed into lease ${leaseNumber}`,
        {
          status: { from: existing.status, to: 'renewed' },
          renewedToLeaseId: { from: null, to: newLeaseId },
        },
      );

      await this.recordAuditLogInTx(
        client,
        orgId,
        newLeaseId,
        'created',
        actor,
        `Renewed from lease ${existing.leaseNumber}`,
        {
          previousLeaseId: { from: null, to: existing.id },
          startDate: { from: null, to: dto.startDate },
          endDate: { from: null, to: dto.endDate ?? null },
          monthlyRentPaise: { from: null, to: dto.monthlyRentPaise },
          spaceIds: { from: [], to: targetSpaceIds },
        },
      );
    });

    return this.getLeaseById(orgId, newLeaseId);
  }

  private async releaseUnleasedSpacesInTx(
    client: pg.PoolClient,
    orgId: string,
    spaceIds: string[],
  ): Promise<void> {
    for (const spaceId of spaceIds) {
      const stillOccupied = await client.query(
        `SELECT 1 FROM lease_spaces ls
         JOIN leases l ON l.id = ls.lease_id
         WHERE ls.organization_id = $1 AND ls.space_id = $2 AND ls.status = 'active' AND l.status = 'active'
         UNION ALL
         SELECT 1 FROM business_space_assignments bsa
         WHERE bsa.organization_id = $1 AND bsa.space_id = $2 AND bsa.status = 'active'
         LIMIT 1;`,
        [orgId, spaceId],
      );

      if (stillOccupied.rows.length === 0) {
        await client.query(
          `UPDATE spaces SET status = 'available', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2 AND status = 'occupied';`,
          [orgId, spaceId],
        );
      }
    }
  }

  private async releaseLeaseSpacesInTx(
    client: pg.PoolClient,
    orgId: string,
    leaseId: string,
    releaseDate: string,
  ): Promise<void> {
    const releasedRes = await client.query<{ space_id: string }>(
      `UPDATE lease_spaces
       SET status = 'released', end_date = $1
       WHERE organization_id = $2 AND lease_id = $3 AND status = 'active'
       RETURNING space_id;`,
      [releaseDate, orgId, leaseId],
    );

    await this.releaseUnleasedSpacesInTx(
      client,
      orgId,
      releasedRes.rows.map((r) => r.space_id),
    );
  }

  async activateLease(
    orgId: string,
    id: string,
    actor?: LeaseActor,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (existing.status !== 'draft') {
      throw new ConflictException(
        `Only draft leases can be activated (current: ${existing.status}).`,
      );
    }

    const spaceIds = (existing.spaces ?? [])
      .filter((s) => s.status === 'active')
      .map((s) => s.spaceId);
    if (spaceIds.length === 0) {
      throw new BadRequestException(
        'Cannot activate a lease with no allocated spaces.',
      );
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      await this.validateSpacesAvailable(client, orgId, spaceIds, existing.id);

      await client.query(
        `UPDATE leases
         SET status = 'active', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );

      for (const spaceId of spaceIds) {
        await client.query(
          `UPDATE spaces SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, spaceId],
        );
      }

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'activated',
        actor,
        'Draft lease activated',
        { status: { from: 'draft', to: 'active' } },
      );
    });

    return this.getLeaseById(orgId, id);
  }

  async expireLease(
    orgId: string,
    id: string,
    actor?: LeaseActor,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (existing.status !== 'active') {
      throw new ConflictException(
        `Only active leases can be marked expired (current: ${existing.status}).`,
      );
    }

    const releaseDate = existing.endDate ?? getTodayKolkata();

    await this.db.tenantTransaction(orgId, async (client) => {
      await this.releaseLeaseSpacesInTx(client, orgId, id, releaseDate);

      await client.query(
        `UPDATE leases
         SET status = 'expired', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, id],
      );

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'expired',
        actor,
        'Lease marked expired',
        { status: { from: 'active', to: 'expired' } },
      );
    });

    return this.getLeaseById(orgId, id);
  }

  async terminateLease(
    orgId: string,
    id: string,
    dto: TerminateLeaseDto,
    actor?: LeaseActor,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (
      existing.status === 'terminated' ||
      existing.status === 'renewed' ||
      existing.status === 'void'
    ) {
      throw new ConflictException(`Lease is already ${existing.status}.`);
    }

    const terminationDate = dto.terminationDate ?? getTodayKolkata();

    await this.db.tenantTransaction(orgId, async (client) => {
      await this.releaseLeaseSpacesInTx(client, orgId, id, terminationDate);

      await client.query(
        `UPDATE leases
         SET
           status = 'terminated',
           termination_date = $1,
           termination_reason = $2,
           updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
        [terminationDate, dto.terminationReason.trim(), orgId, id],
      );

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'terminated',
        actor,
        dto.terminationReason.trim(),
        {
          status: { from: existing.status, to: 'terminated' },
          terminationDate: {
            from: existing.terminationDate ?? null,
            to: terminationDate,
          },
        },
      );
    });

    return this.getLeaseById(orgId, id);
  }

  async voidLease(
    orgId: string,
    id: string,
    dto: VoidLeaseDto,
    actor?: LeaseActor,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (existing.status === 'void') {
      throw new ConflictException('Lease is already voided.');
    }
    if (existing.status === 'renewed') {
      throw new ConflictException('Cannot void a renewed lease.');
    }

    const actorInfo = this.normalizeActor(actor);
    const reason = dto.reason.trim();

    await this.db.tenantTransaction(orgId, async (client) => {
      const hasFinancialActivity = await this.hasFinancialActivityInTx(
        client,
        orgId,
        id,
      );
      if (hasFinancialActivity) {
        throw new ConflictException(
          'Cannot void a lease that already has rent charges, payments, or deposit transactions. Void or reverse those financial records first, or terminate the lease instead.',
        );
      }

      await this.releaseLeaseSpacesInTx(client, orgId, id, getTodayKolkata());

      await client.query(
        `UPDATE leases
         SET
           status = 'void',
           voided_at = CURRENT_TIMESTAMP,
           voided_by = $1,
           void_reason = $2,
           updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
        [actorInfo.userId, reason, orgId, id],
      );

      await this.recordAuditLogInTx(
        client,
        orgId,
        id,
        'voided',
        actor,
        reason,
        {
          status: { from: existing.status, to: 'void' },
        },
      );
    });

    return this.getLeaseById(orgId, id);
  }

  async recordDepositTransaction(
    orgId: string,
    leaseId: string,
    dto: RecordDepositDto,
    actor?: LeaseActor,
  ): Promise<Lease> {
    const lease = await this.getLeaseById(orgId, leaseId);
    if (lease.status === 'void') {
      throw new ConflictException(
        'Cannot record deposit transactions on a voided lease.',
      );
    }

    const actorInfo = this.normalizeActor(actor);
    const txDate = dto.transactionDate ?? getTodayKolkata();
    const method = dto.paymentMethod ?? 'UPI';

    const delta =
      dto.transactionType === 'received' ? dto.amountPaise : -dto.amountPaise;
    const nextDepositPaid = lease.depositPaidPaise + delta;
    if (nextDepositPaid < 0) {
      throw new BadRequestException(
        `Cannot ${dto.transactionType} more than currently held deposit (${lease.depositPaidPaise} paise).`,
      );
    }

    await this.db.tenantTransaction(orgId, async (client) => {
      await client.query(
        `INSERT INTO deposit_transactions (
          id, organization_id, lease_id, tenant_id, transaction_type,
          amount_paise, transaction_date, payment_method, reference_number, notes, created_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);`,
        [
          `dep-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          leaseId,
          lease.tenantId,
          dto.transactionType,
          dto.amountPaise,
          txDate,
          method,
          dto.referenceNumber?.trim() || null,
          dto.notes?.trim() || null,
          actorInfo.userId,
        ],
      );

      await client.query(
        `UPDATE leases
         SET deposit_paid_paise = $1, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
        [nextDepositPaid, orgId, leaseId],
      );

      await this.recordAuditLogInTx(
        client,
        orgId,
        leaseId,
        'deposit_recorded',
        actor,
        dto.notes?.trim() || `Deposit ${dto.transactionType}`,
        {
          depositPaidPaise: {
            from: lease.depositPaidPaise,
            to: nextDepositPaid,
          },
          depositTransactionType: { from: null, to: dto.transactionType },
          depositTransactionAmountPaise: { from: null, to: dto.amountPaise },
        },
      );
    });

    return this.getLeaseById(orgId, leaseId);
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

  async getPropertyIdsForSpaceIds(
    orgId: string,
    spaceIds: string[],
  ): Promise<string[]> {
    if (spaceIds.length === 0) return [];
    const res = await this.db.tenantQuery<{ property_id: string }>(
      orgId,
      `SELECT DISTINCT b.property_id
       FROM spaces sp
       JOIN floors f ON f.id = sp.floor_id
       JOIN buildings b ON b.id = f.building_id
       WHERE sp.organization_id = $1 AND sp.id = ANY($2::text[]);`,
      [orgId, spaceIds],
    );
    return res.rows.map((r) => r.property_id);
  }
}
