import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import { runSequentially } from '../common/async.util.js';
import { addDaysYmd, getTodayKolkata, toYmdString } from '../common/date.util.js';
import type {
  DepositTransaction,
  Lease,
  LeaseBillingFrequency,
  LeaseSpace,
  LeaseStatus,
  LeaseTermHistory,
  LeaseType,
  RentPaymentMethod,
  SpaceType,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { CreateLeaseDto } from './dto/create-lease.dto.js';
import { RecordDepositDto } from './dto/record-deposit.dto.js';
import { RenewLeaseDto } from './dto/renew-lease.dto.js';
import { TerminateLeaseDto } from './dto/terminate-lease.dto.js';
import { UpdateLeaseDto } from './dto/update-lease.dto.js';

@Injectable()
export class LeasesService {
  constructor(private readonly db: DatabaseService) {}

  private asOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private mapLeaseRow(row: Record<string, unknown>): Lease {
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
      gracePeriodDays: Number(row.gracePeriodDays ?? 0),
      escalationPercentBps: Number(row.escalationPercentBps ?? 0),
      status: row.status as LeaseStatus,
      terminationDate: toYmdString(row.terminationDate as string | Date | null),
      terminationReason: (row.terminationReason as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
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
              s.allocatedRentPaise !== null && s.allocatedRentPaise !== undefined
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

  private async generateLeaseNumber(client: pg.PoolClient, orgId: string): Promise<string> {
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
    const spaceRes = await client.query<{ id: string; identifier: string; status: string }>(
      `SELECT id, identifier, status
       FROM spaces
       WHERE organization_id = $1 AND id = ANY($2::varchar[]);`,
      [orgId, uniqueSpaceIds],
    );

    if (spaceRes.rows.length !== uniqueSpaceIds.length) {
      throw new NotFoundException('One or more selected spaces do not exist in this organization.');
    }

    for (const s of spaceRes.rows) {
      if (s.status === 'inactive') {
        throw new ConflictException(`Space '${s.identifier}' is inactive and cannot be leased.`);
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
      excludeLeaseId ? [orgId, uniqueSpaceIds, excludeLeaseId] : [orgId, uniqueSpaceIds],
    );
    if (activeLeaseRes.rows.length > 0) {
      throw new ConflictException(
        `Space '${activeLeaseRes.rows[0].identifier}' is already allocated to an active lease.`,
      );
    }

    // Check overlapping active business_space_assignments
    const activeBizRes = await client.query<{ identifier: string }>(
      `SELECT sp.identifier
       FROM business_space_assignments bsa
       JOIN spaces sp ON sp.id = bsa.space_id
       WHERE bsa.organization_id = $1
         AND bsa.space_id = ANY($2::varchar[])
         AND bsa.status = 'active'
       LIMIT 1;`,
      [orgId, uniqueSpaceIds],
    );
    if (activeBizRes.rows.length > 0) {
      throw new ConflictException(
        `Space '${activeBizRes.rows[0].identifier}' is already assigned to an active business.`,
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
    },
  ): Promise<Lease[]> {
    const where: string[] = ['l.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (filters?.status) {
      where.push(`l.status = $${idx++}`);
      params.push(filters.status);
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
      where.push(`l.status = 'active' AND l.end_date IS NOT NULL AND l.end_date BETWEEN $${idx++} AND $${idx++}`);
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
        l.grace_period_days AS "gracePeriodDays",
        l.escalation_percent_bps AS "escalationPercentBps",
        l.status,
        l.termination_date AS "terminationDate",
        l.termination_reason AS "terminationReason",
        l.notes,
        l.created_at AS "createdAt",
        l.updated_at AS "updatedAt",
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
        l.grace_period_days AS "gracePeriodDays",
        l.escalation_percent_bps AS "escalationPercentBps",
        l.status,
        l.termination_date AS "terminationDate",
        l.termination_reason AS "terminationReason",
        l.notes,
        l.created_at AS "createdAt",
        l.updated_at AS "updatedAt",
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

    const [historyRes, depositRes] = await this.db.tenantTransaction(orgId, async (client) =>
      runSequentially([
      () => client.query(
        `SELECT
          id,
          lease_id AS "leaseId",
          effective_from AS "effectiveFrom",
          effective_to AS "effectiveTo",
          monthly_rent_paise AS "monthlyRentPaise",
          security_deposit_paise AS "securityDepositPaise",
          billing_frequency AS "billingFrequency",
          due_day AS "dueDay",
          change_reason AS "changeReason",
          changed_by AS "changedBy",
          created_at AS "createdAt"
        FROM lease_term_history
        WHERE organization_id = $1 AND lease_id = $2
        ORDER BY effective_from ASC, created_at ASC;`,
        [orgId, id],
      ),
      () => client.query(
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
      changeReason: (h.changeReason as string | null) ?? null,
      changedBy: (h.changedBy as string | null) ?? null,
      createdAt: String(h.createdAt),
    }));

    lease.depositTransactions = depositRes.rows.map((d): DepositTransaction => ({
      id: String(d.id),
      organizationId: String(d.organizationId),
      leaseId: String(d.leaseId),
      tenantId: String(d.tenantId),
      transactionType: d.transactionType as DepositTransaction['transactionType'],
      amountPaise: Number(d.amountPaise),
      transactionDate: toYmdString(d.transactionDate as string | Date) ?? '',
      paymentMethod: d.paymentMethod as RentPaymentMethod,
      referenceNumber: (d.referenceNumber as string | null) ?? null,
      notes: (d.notes as string | null) ?? null,
      createdBy: (d.createdBy as string | null) ?? null,
      createdAt: String(d.createdAt),
    }));

    return lease;
  }

  async createLease(orgId: string, dto: CreateLeaseDto, actorId?: string): Promise<Lease> {
    if (dto.endDate && dto.endDate < dto.startDate) {
      throw new BadRequestException('endDate cannot be earlier than startDate.');
    }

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
    const gracePeriodDays = dto.gracePeriodDays ?? 0;
    const escalationPercentBps = dto.escalationPercentBps ?? 0;

    await this.db.tenantTransaction(orgId, async (client) => {
      const tenantCheck = await client.query(
        `SELECT id, status FROM tenants WHERE organization_id = $1 AND id = $2;`,
        [orgId, dto.tenantId],
      );
      if (tenantCheck.rows.length === 0) {
        throw new NotFoundException(`Tenant with ID '${dto.tenantId}' not found`);
      }
      if (tenantCheck.rows[0].status !== 'active') {
        throw new ConflictException('Cannot create a lease for an inactive tenant.');
      }

      if (status === 'active') {
        await this.validateSpacesAvailable(client, orgId, uniqueSpaceIds);
      }

      const leaseNumber = dto.leaseNumber?.trim() || (await this.generateLeaseNumber(client, orgId));

      await client.query(
        `INSERT INTO leases (
          id, organization_id, tenant_id, lease_number, lease_type,
          start_date, end_date, monthly_rent_paise, security_deposit_paise, deposit_paid_paise,
          billing_frequency, due_day, grace_period_days, escalation_percent_bps,
          status, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16);`,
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
          gracePeriodDays,
          escalationPercentBps,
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
          monthly_rent_paise, security_deposit_paise, billing_frequency, due_day,
          change_reason, changed_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          `lth-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          leaseId,
          dto.startDate,
          dto.monthlyRentPaise,
          securityDepositPaise,
          billingFrequency,
          dueDay,
          'Initial lease terms',
          actorId ?? null,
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
            actorId ?? null,
          ],
        );
      }
    });

    return this.getLeaseById(orgId, leaseId);
  }

  async updateLease(
    orgId: string,
    id: string,
    dto: UpdateLeaseDto,
    actorId?: string,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (existing.status === 'terminated' || existing.status === 'renewed') {
      throw new ConflictException(`Cannot modify terms of a ${existing.status} lease.`);
    }

    const nextEndDate = dto.endDate !== undefined ? dto.endDate : existing.endDate;
    if (nextEndDate && nextEndDate < existing.startDate) {
      throw new BadRequestException('endDate cannot be earlier than startDate.');
    }

    const nextMonthlyRent = dto.monthlyRentPaise ?? existing.monthlyRentPaise;
    const nextDeposit = dto.securityDepositPaise ?? existing.securityDepositPaise;
    const nextFreq = dto.billingFrequency ?? existing.billingFrequency;
    const nextDueDay = dto.dueDay ?? existing.dueDay;

    const termsChanged =
      nextMonthlyRent !== existing.monthlyRentPaise ||
      nextDeposit !== existing.securityDepositPaise ||
      nextFreq !== existing.billingFrequency ||
      nextDueDay !== existing.dueDay;

    const effectiveFrom = dto.effectiveFrom ?? getTodayKolkata();

    await this.db.tenantTransaction(orgId, async (client) => {
      await client.query(
        `UPDATE leases
         SET
           lease_type = $1,
           end_date = $2,
           monthly_rent_paise = $3,
           security_deposit_paise = $4,
           billing_frequency = $5,
           due_day = $6,
           grace_period_days = $7,
           escalation_percent_bps = $8,
           notes = $9,
           updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $10 AND id = $11;`,
        [
          dto.leaseType ?? existing.leaseType,
          nextEndDate ?? null,
          nextMonthlyRent,
          nextDeposit,
          nextFreq,
          nextDueDay,
          dto.gracePeriodDays ?? existing.gracePeriodDays,
          dto.escalationPercentBps ?? existing.escalationPercentBps,
          dto.notes !== undefined ? dto.notes?.trim() || null : existing.notes ?? null,
          orgId,
          id,
        ],
      );

      if (termsChanged) {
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
            monthly_rent_paise, security_deposit_paise, billing_frequency, due_day,
            change_reason, changed_by
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
          [
            `lth-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            id,
            effectiveFrom,
            nextMonthlyRent,
            nextDeposit,
            nextFreq,
            nextDueDay,
            dto.changeReason?.trim() || 'Lease terms updated',
            actorId ?? null,
          ],
        );
      }
    });

    return this.getLeaseById(orgId, id);
  }

  async renewLease(
    orgId: string,
    id: string,
    dto: RenewLeaseDto,
    actorId?: string,
  ): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (existing.status !== 'active' && existing.status !== 'expired') {
      throw new ConflictException(`Only active or expired leases can be renewed (current: ${existing.status}).`);
    }
    if (dto.endDate && dto.endDate < dto.startDate) {
      throw new BadRequestException('Renewal endDate cannot be earlier than startDate.');
    }

    const targetSpaceIds =
      dto.spaceIds && dto.spaceIds.length > 0
        ? Array.from(new Set(dto.spaceIds))
        : (existing.spaces ?? []).map((s) => s.spaceId);

    if (targetSpaceIds.length === 0) {
      throw new BadRequestException('Renewed lease must allocate at least one space.');
    }

    const newLeaseId = `lse-${crypto.randomUUID().slice(0, 12)}`;

    await this.db.tenantTransaction(orgId, async (client) => {
      // Check spaces available excluding the lease being renewed
      await this.validateSpacesAvailable(client, orgId, targetSpaceIds, existing.id);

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
      const securityDepositPaise = dto.securityDepositPaise ?? existing.securityDepositPaise;
      const billingFrequency = dto.billingFrequency ?? existing.billingFrequency;
      const dueDay = dto.dueDay ?? existing.dueDay;
      const gracePeriodDays = dto.gracePeriodDays ?? existing.gracePeriodDays;
      const escalationPercentBps = dto.escalationPercentBps ?? existing.escalationPercentBps;

      await client.query(
        `INSERT INTO leases (
          id, organization_id, tenant_id, lease_number, lease_type, previous_lease_id,
          start_date, end_date, monthly_rent_paise, security_deposit_paise, deposit_paid_paise,
          billing_frequency, due_day, grace_period_days, escalation_percent_bps,
          status, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'active', $16);`,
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
          gracePeriodDays,
          escalationPercentBps,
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
          monthly_rent_paise, security_deposit_paise, billing_frequency, due_day,
          change_reason, changed_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          `lth-${crypto.randomUUID().slice(0, 12)}`,
          orgId,
          newLeaseId,
          dto.startDate,
          dto.monthlyRentPaise,
          securityDepositPaise,
          billingFrequency,
          dueDay,
          `Renewed from lease ${existing.leaseNumber}`,
          actorId ?? null,
        ],
      );
    });

    return this.getLeaseById(orgId, newLeaseId);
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

    for (const row of releasedRes.rows) {
      const stillOccupied = await client.query(
        `SELECT 1 FROM lease_spaces ls
         JOIN leases l ON l.id = ls.lease_id
         WHERE ls.organization_id = $1 AND ls.space_id = $2 AND ls.status = 'active' AND l.status = 'active'
         UNION ALL
         SELECT 1 FROM business_space_assignments bsa
         WHERE bsa.organization_id = $1 AND bsa.space_id = $2 AND bsa.status = 'active'
         LIMIT 1;`,
        [orgId, row.space_id],
      );

      if (stillOccupied.rows.length === 0) {
        await client.query(
          `UPDATE spaces SET status = 'available', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2 AND status = 'occupied';`,
          [orgId, row.space_id],
        );
      }
    }
  }

  async activateLease(orgId: string, id: string): Promise<Lease> {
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
      throw new BadRequestException('Cannot activate a lease with no allocated spaces.');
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
    });

    return this.getLeaseById(orgId, id);
  }

  async expireLease(orgId: string, id: string): Promise<Lease> {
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
    });

    return this.getLeaseById(orgId, id);
  }

  async terminateLease(orgId: string, id: string, dto: TerminateLeaseDto): Promise<Lease> {
    const existing = await this.getLeaseById(orgId, id);
    if (existing.status === 'terminated' || existing.status === 'renewed') {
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
    });

    return this.getLeaseById(orgId, id);
  }

  async recordDepositTransaction(
    orgId: string,
    leaseId: string,
    dto: RecordDepositDto,
    actorId?: string,
  ): Promise<Lease> {
    const lease = await this.getLeaseById(orgId, leaseId);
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
          actorId ?? null,
        ],
      );

      await client.query(
        `UPDATE leases
         SET deposit_paid_paise = $1, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
        [nextDepositPaid, orgId, leaseId],
      );
    });

    return this.getLeaseById(orgId, leaseId);
  }

  async getPropertyIdsForLease(orgId: string, leaseId: string): Promise<string[]> {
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

  async getPropertyIdsForSpaceIds(orgId: string, spaceIds: string[]): Promise<string[]> {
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
