import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { getTodayKolkata } from '../common/date.util.js';
import type {
  UtilityMeter,
  UtilityMeterType,
  UtilityReading,
  UtilityReadingStatus,
  UtilityTargetType,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  BillUtilityReadingDto,
  CreateUtilityMeterDto,
  ListMetersQueryDto,
  ListReadingsQueryDto,
  RecordUtilityReadingDto,
  UpdateUtilityMeterDto,
} from './dto/utilities.dto.js';

/**
 * Exact integer-paise calculation for utility consumption:
 * `round_half_up((consumptionMilli * ratePerUnitPaise) / 1000) + fixedChargePaise`
 * using BigInt so large commercial readings never suffer IEEE-754 drift.
 */
export function calculateUtilityAmountPaise(
  consumptionMilli: number,
  ratePerUnitPaise: number,
  fixedChargePaise: number,
): number {
  const variable =
    (BigInt(consumptionMilli) * BigInt(ratePerUnitPaise) + 500n) / 1000n;
  return Number(variable + BigInt(fixedChargePaise));
}

interface MeterRow {
  id: string;
  organizationId: string;
  meterCode: string;
  meterType: UtilityMeterType;
  unitLabel: string;
  targetType: UtilityTargetType;
  spaceId: string | null;
  lodgeRoomId: string | null;
  dormBedId: string | null;
  targetLabel: string | null;
  ratePerUnitPaise: string | number;
  fixedChargePaise: string | number;
  initialReadingMilli: string | number;
  lastReadingMilli: string | number;
  isActive: boolean;
  notes: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

interface ReadingRow {
  id: string;
  organizationId: string;
  meterId: string;
  meterCode: string;
  meterType: UtilityMeterType;
  unitLabel: string;
  targetType: UtilityTargetType;
  targetLabel: string | null;
  periodStart: string;
  periodEnd: string;
  readingDate: string;
  previousReadingMilli: string | number;
  currentReadingMilli: string | number;
  consumptionMilli: string | number;
  ratePerUnitPaise: string | number;
  fixedChargePaise: string | number;
  amountPaise: string | number;
  status: UtilityReadingStatus;
  billedChargeType: 'rent_charge' | 'lodge_charge' | 'dorm_fee_charge' | null;
  billedChargeId: string | null;
  billedAt: Date | string | null;
  notes: string | null;
  recordedBy: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

@Injectable()
export class UtilitiesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private mapMeter(row: MeterRow): UtilityMeter {
    return {
      id: row.id,
      organizationId: row.organizationId,
      meterCode: row.meterCode,
      meterType: row.meterType,
      unitLabel: row.unitLabel,
      targetType: row.targetType,
      spaceId: row.spaceId,
      lodgeRoomId: row.lodgeRoomId,
      dormBedId: row.dormBedId,
      targetLabel: row.targetLabel,
      ratePerUnitPaise: Number(row.ratePerUnitPaise),
      fixedChargePaise: Number(row.fixedChargePaise),
      initialReadingMilli: Number(row.initialReadingMilli),
      lastReadingMilli: Number(row.lastReadingMilli),
      isActive: Boolean(row.isActive),
      notes: row.notes,
      createdAt: toIso(row.createdAt) ?? '',
      updatedAt: toIso(row.updatedAt) ?? '',
    };
  }

  private mapReading(row: ReadingRow): UtilityReading {
    return {
      id: row.id,
      organizationId: row.organizationId,
      meterId: row.meterId,
      meterCode: row.meterCode,
      meterType: row.meterType,
      unitLabel: row.unitLabel,
      targetType: row.targetType,
      targetLabel: row.targetLabel,
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      readingDate: row.readingDate,
      previousReadingMilli: Number(row.previousReadingMilli),
      currentReadingMilli: Number(row.currentReadingMilli),
      consumptionMilli: Number(row.consumptionMilli),
      ratePerUnitPaise: Number(row.ratePerUnitPaise),
      fixedChargePaise: Number(row.fixedChargePaise),
      amountPaise: Number(row.amountPaise),
      status: row.status,
      billedChargeType: row.billedChargeType,
      billedChargeId: row.billedChargeId,
      billedAt: toIso(row.billedAt),
      notes: row.notes,
      recordedBy: row.recordedBy,
      createdAt: toIso(row.createdAt) ?? '',
      updatedAt: toIso(row.updatedAt) ?? '',
    };
  }

  private readonly meterSelectSql = `
    SELECT
      m.id,
      m.organization_id AS "organizationId",
      m.meter_code AS "meterCode",
      m.meter_type AS "meterType",
      m.unit_label AS "unitLabel",
      m.target_type AS "targetType",
      m.space_id AS "spaceId",
      m.lodge_room_id AS "lodgeRoomId",
      m.dorm_bed_id AS "dormBedId",
      COALESCE(sp.display_name, rsp.display_name, dsp.display_name) AS "targetLabel",
      m.rate_per_unit_paise AS "ratePerUnitPaise",
      m.fixed_charge_paise AS "fixedChargePaise",
      m.initial_reading_milli AS "initialReadingMilli",
      m.last_reading_milli AS "lastReadingMilli",
      m.is_active AS "isActive",
      m.notes,
      m.created_at AS "createdAt",
      m.updated_at AS "updatedAt"
    FROM public.utility_meters m
    LEFT JOIN public.spaces sp ON sp.id = m.space_id
    LEFT JOIN public.lodge_rooms lr ON lr.id = m.lodge_room_id
    LEFT JOIN public.spaces rsp ON rsp.id = lr.space_id
    LEFT JOIN public.dorm_beds db ON db.id = m.dorm_bed_id
    LEFT JOIN public.dorm_rooms dr ON dr.id = db.dorm_room_id
    LEFT JOIN public.spaces dsp ON dsp.id = dr.space_id
  `;

  private readonly readingSelectSql = `
    SELECT
      r.id,
      r.organization_id AS "organizationId",
      r.meter_id AS "meterId",
      m.meter_code AS "meterCode",
      m.meter_type AS "meterType",
      m.unit_label AS "unitLabel",
      m.target_type AS "targetType",
      COALESCE(sp.display_name, rsp.display_name, dsp.display_name) AS "targetLabel",
      r.period_start AS "periodStart",
      r.period_end AS "periodEnd",
      r.reading_date AS "readingDate",
      r.previous_reading_milli AS "previousReadingMilli",
      r.current_reading_milli AS "currentReadingMilli",
      r.consumption_milli AS "consumptionMilli",
      r.rate_per_unit_paise AS "ratePerUnitPaise",
      r.fixed_charge_paise AS "fixedChargePaise",
      r.amount_paise AS "amountPaise",
      r.status,
      r.billed_charge_type AS "billedChargeType",
      r.billed_charge_id AS "billedChargeId",
      r.billed_at AS "billedAt",
      r.notes,
      r.recorded_by AS "recordedBy",
      r.created_at AS "createdAt",
      r.updated_at AS "updatedAt"
    FROM public.utility_readings r
    JOIN public.utility_meters m ON m.id = r.meter_id
    LEFT JOIN public.spaces sp ON sp.id = m.space_id
    LEFT JOIN public.lodge_rooms lr ON lr.id = m.lodge_room_id
    LEFT JOIN public.spaces rsp ON rsp.id = lr.space_id
    LEFT JOIN public.dorm_beds db ON db.id = m.dorm_bed_id
    LEFT JOIN public.dorm_rooms dr ON dr.id = db.dorm_room_id
    LEFT JOIN public.spaces dsp ON dsp.id = dr.space_id
  `;

  async listMeters(
    orgId: string,
    query: ListMetersQueryDto,
  ): Promise<UtilityMeter[]> {
    const conds = ['m.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;
    if (query.meterType) {
      conds.push(`m.meter_type = $${idx++}`);
      params.push(query.meterType);
    }
    if (query.targetType) {
      conds.push(`m.target_type = $${idx++}`);
      params.push(query.targetType);
    }
    const res = await this.db.tenantQuery<MeterRow>(
      orgId,
      `${this.meterSelectSql} WHERE ${conds.join(' AND ')} ORDER BY m.meter_code ASC;`,
      params,
    );
    return res.rows.map((r) => this.mapMeter(r));
  }

  async getMeterById(orgId: string, id: string): Promise<UtilityMeter> {
    const res = await this.db.tenantQuery<MeterRow>(
      orgId,
      `${this.meterSelectSql} WHERE m.organization_id = $1 AND m.id = $2 LIMIT 1;`,
      [orgId, id],
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Utility meter '${id}' not found.`);
    }
    return this.mapMeter(res.rows[0]);
  }

  async createMeter(
    orgId: string,
    dto: CreateUtilityMeterDto,
    actorId?: string,
  ): Promise<UtilityMeter> {
    if (dto.targetType === 'space' && !dto.spaceId) {
      throw new BadRequestException(
        'spaceId is required when targetType is space.',
      );
    }
    if (dto.targetType === 'lodge_room' && !dto.lodgeRoomId) {
      throw new BadRequestException(
        'lodgeRoomId is required when targetType is lodge_room.',
      );
    }
    if (dto.targetType === 'dorm_bed' && !dto.dormBedId) {
      throw new BadRequestException(
        'dormBedId is required when targetType is dorm_bed.',
      );
    }

    const defaultUnit =
      dto.meterType === 'electricity'
        ? 'kWh'
        : dto.meterType === 'water'
          ? 'kL'
          : dto.meterType === 'gas'
            ? 'scm'
            : 'unit';

    const id = `mtr-${crypto.randomUUID().slice(0, 12)}`;
    const initial = dto.initialReadingMilli ?? 0;

    try {
      await this.db.tenantQuery(
        orgId,
        `INSERT INTO public.utility_meters (
           id, organization_id, meter_code, meter_type, unit_label,
           target_type, space_id, lodge_room_id, dorm_bed_id,
           rate_per_unit_paise, fixed_charge_paise,
           initial_reading_milli, last_reading_milli, is_active, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,TRUE,$13);`,
        [
          id,
          orgId,
          dto.meterCode.trim().toUpperCase(),
          dto.meterType,
          dto.unitLabel?.trim() || defaultUnit,
          dto.targetType,
          dto.targetType === 'space' ? dto.spaceId : null,
          dto.targetType === 'lodge_room' ? dto.lodgeRoomId : null,
          dto.targetType === 'dorm_bed' ? dto.dormBedId : null,
          dto.ratePerUnitPaise,
          dto.fixedChargePaise ?? 0,
          initial,
          dto.notes?.trim() || null,
        ],
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException(
          `Meter code '${dto.meterCode.trim().toUpperCase()}' already exists.`,
        );
      }
      throw err;
    }

    await this.audit.record({
      category: 'operations',
      action: 'utilities.meter_created',
      organizationId: orgId,
      actorUserId: actorId ?? null,
      resourceType: 'utility_meter',
      resourceId: id,
      metadata: {
        meterCode: dto.meterCode.trim().toUpperCase(),
        meterType: dto.meterType,
        targetType: dto.targetType,
      },
    });

    return this.getMeterById(orgId, id);
  }

  async updateMeter(
    orgId: string,
    id: string,
    dto: UpdateUtilityMeterDto,
  ): Promise<UtilityMeter> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;
    if (dto.ratePerUnitPaise !== undefined) {
      fields.push(`rate_per_unit_paise = $${idx++}`);
      values.push(dto.ratePerUnitPaise);
    }
    if (dto.fixedChargePaise !== undefined) {
      fields.push(`fixed_charge_paise = $${idx++}`);
      values.push(dto.fixedChargePaise);
    }
    if (dto.unitLabel !== undefined) {
      fields.push(`unit_label = $${idx++}`);
      values.push(dto.unitLabel.trim());
    }
    if (dto.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      values.push(dto.isActive);
    }
    if (dto.notes !== undefined) {
      fields.push(`notes = $${idx++}`);
      values.push(dto.notes?.trim() || null);
    }
    if (fields.length > 0) {
      fields.push('updated_at = CURRENT_TIMESTAMP');
      values.push(orgId, id);
      const res = await this.db.tenantQuery(
        orgId,
        `UPDATE public.utility_meters
         SET ${fields.join(', ')}
         WHERE organization_id = $${idx++} AND id = $${idx};`,
        values,
      );
      if ((res.rowCount ?? 0) === 0) {
        throw new NotFoundException(`Utility meter '${id}' not found.`);
      }
    }
    return this.getMeterById(orgId, id);
  }

  async listReadings(
    orgId: string,
    query: ListReadingsQueryDto,
  ): Promise<UtilityReading[]> {
    const conds = ['r.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;
    if (query.meterId) {
      conds.push(`r.meter_id = $${idx++}`);
      params.push(query.meterId);
    }
    if (query.status) {
      conds.push(`r.status = $${idx++}`);
      params.push(query.status);
    }
    const res = await this.db.tenantQuery<ReadingRow>(
      orgId,
      `${this.readingSelectSql} WHERE ${conds.join(' AND ')} ORDER BY r.period_end DESC, r.created_at DESC LIMIT 200;`,
      params,
    );
    return res.rows.map((r) => this.mapReading(r));
  }

  async getReadingById(orgId: string, id: string): Promise<UtilityReading> {
    const res = await this.db.tenantQuery<ReadingRow>(
      orgId,
      `${this.readingSelectSql} WHERE r.organization_id = $1 AND r.id = $2 LIMIT 1;`,
      [orgId, id],
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Utility reading '${id}' not found.`);
    }
    return this.mapReading(res.rows[0]);
  }

  async recordReading(
    orgId: string,
    dto: RecordUtilityReadingDto,
    actorId?: string,
  ): Promise<UtilityReading> {
    if (dto.periodEnd < dto.periodStart) {
      throw new BadRequestException(
        'periodEnd cannot be earlier than periodStart.',
      );
    }
    const id = `utr-${crypto.randomUUID().slice(0, 12)}`;

    try {
      await this.db.tenantTransaction(orgId, async (client) => {
        const mRes = await client.query<{
          id: string;
          last_reading_milli: string | number;
          rate_per_unit_paise: string | number;
          fixed_charge_paise: string | number;
          is_active: boolean;
        }>(
          `SELECT id, last_reading_milli, rate_per_unit_paise, fixed_charge_paise, is_active
           FROM public.utility_meters
           WHERE organization_id = $1 AND id = $2
           FOR UPDATE;`,
          [orgId, dto.meterId],
        );
        const meter = mRes.rows[0];
        if (!meter) {
          throw new NotFoundException(
            `Utility meter '${dto.meterId}' not found.`,
          );
        }
        if (!meter.is_active) {
          throw new ConflictException(
            'Cannot record readings on an inactive meter.',
          );
        }

        const prevMilli = Number(meter.last_reading_milli);
        if (dto.currentReadingMilli < prevMilli) {
          throw new BadRequestException(
            `Current reading (${dto.currentReadingMilli / 1000}) cannot be less than previous reading (${prevMilli / 1000}).`,
          );
        }

        const consumptionMilli = dto.currentReadingMilli - prevMilli;
        const ratePaise = Number(meter.rate_per_unit_paise);
        const fixedPaise = Number(meter.fixed_charge_paise);
        const amountPaise = calculateUtilityAmountPaise(
          consumptionMilli,
          ratePaise,
          fixedPaise,
        );

        await client.query(
          `INSERT INTO public.utility_readings (
             id, organization_id, meter_id, period_start, period_end,
             reading_date, previous_reading_milli, current_reading_milli,
             consumption_milli, rate_per_unit_paise, fixed_charge_paise,
             amount_paise, status, notes, recorded_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'recorded',$13,$14);`,
          [
            id,
            orgId,
            dto.meterId,
            dto.periodStart,
            dto.periodEnd,
            dto.readingDate ?? getTodayKolkata(),
            prevMilli,
            dto.currentReadingMilli,
            consumptionMilli,
            ratePaise,
            fixedPaise,
            amountPaise,
            dto.notes?.trim() || null,
            actorId ?? null,
          ],
        );

        await client.query(
          `UPDATE public.utility_meters
           SET last_reading_milli = $1, updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $2 AND id = $3;`,
          [dto.currentReadingMilli, orgId, dto.meterId],
        );
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException(
          'A reading already exists for this meter and billing period.',
        );
      }
      throw err;
    }

    return this.getReadingById(orgId, id);
  }

  async billReading(
    orgId: string,
    readingId: string,
    dto: BillUtilityReadingDto,
    actorId?: string,
  ): Promise<UtilityReading> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const rRes = await client.query<{
        id: string;
        meter_id: string;
        meter_code: string;
        meter_type: UtilityMeterType;
        unit_label: string;
        target_type: UtilityTargetType;
        space_id: string | null;
        lodge_room_id: string | null;
        dorm_bed_id: string | null;
        period_start: string;
        period_end: string;
        consumption_milli: string | number;
        amount_paise: string | number;
        status: UtilityReadingStatus;
      }>(
        `SELECT r.id, r.meter_id, m.meter_code, m.meter_type, m.unit_label,
                m.target_type, m.space_id, m.lodge_room_id, m.dorm_bed_id,
                r.period_start, r.period_end, r.consumption_milli,
                r.amount_paise, r.status
         FROM public.utility_readings r
         JOIN public.utility_meters m ON m.id = r.meter_id
         WHERE r.organization_id = $1 AND r.id = $2
         FOR UPDATE OF r;`,
        [orgId, readingId],
      );
      const reading = rRes.rows[0];
      if (!reading) {
        throw new NotFoundException(
          `Utility reading '${readingId}' not found.`,
        );
      }
      if (reading.status !== 'recorded') {
        throw new ConflictException(
          `Only recorded readings can be billed (current status: ${reading.status}).`,
        );
      }

      const amountPaise = Number(reading.amount_paise);
      const unitsStr = (Number(reading.consumption_milli) / 1000).toFixed(3);
      const desc = `${reading.meter_type.toUpperCase()} meter ${reading.meter_code}: ${unitsStr} ${reading.unit_label} (${reading.period_start} to ${reading.period_end})`;
      const dueDate = dto.dueDate ?? reading.period_end;
      const dayToken = getTodayKolkata().replaceAll('-', '');

      let billedChargeType: 'rent_charge' | 'lodge_charge' | 'dorm_fee_charge';
      let billedChargeId: string;

      if (reading.target_type === 'space') {
        let leaseId = dto.leaseId;
        let tenantId: string | undefined;

        if (leaseId) {
          const lRes = await client.query<{ id: string; tenant_id: string }>(
            `SELECT id, tenant_id FROM public.leases
             WHERE organization_id = $1 AND id = $2 AND status = 'active' LIMIT 1;`,
            [orgId, leaseId],
          );
          if (!lRes.rows[0]) {
            throw new BadRequestException('Selected lease is not active.');
          }
          tenantId = lRes.rows[0].tenant_id;
        } else {
          const lRes = await client.query<{ id: string; tenant_id: string }>(
            `SELECT l.id, l.tenant_id
             FROM public.lease_spaces ls
             JOIN public.leases l ON l.id = ls.lease_id
             WHERE ls.organization_id = $1
               AND ls.space_id = $2
               AND ls.status = 'active'
               AND l.status = 'active'
             LIMIT 1;`,
            [orgId, reading.space_id],
          );
          if (!lRes.rows[0]) {
            throw new BadRequestException(
              'No active lease found on this space; pass leaseId explicitly.',
            );
          }
          leaseId = lRes.rows[0].id;
          tenantId = lRes.rows[0].tenant_id;
        }

        billedChargeType = 'rent_charge';
        billedChargeId = `chg-${crypto.randomUUID().slice(0, 12)}`;
        const chargeNumber = `UTIL-${dayToken}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        await client.query(
          `INSERT INTO public.rent_charges (
             id, organization_id, lease_id, tenant_id, charge_number,
             charge_type, period_start, period_end, due_date,
             base_amount_paise, adjustment_paise, net_amount_paise,
             taxable_paise, paid_amount_paise, status, notes
           ) VALUES (
             $1,$2,$3,$4,$5,
             'utility',$6,$7,$8,
             $9,0,$9,
             $9,0,'pending',$10
           );`,
          [
            billedChargeId,
            orgId,
            leaseId,
            tenantId,
            chargeNumber,
            reading.period_start,
            reading.period_end,
            dueDate,
            amountPaise,
            desc,
          ],
        );
      } else if (reading.target_type === 'lodge_room') {
        let reservationId = dto.reservationId;
        let guestId: string | undefined;

        if (reservationId) {
          const rsvRes = await client.query<{ id: string; guest_id: string }>(
            `SELECT id, guest_id FROM public.lodge_reservations
             WHERE organization_id = $1 AND id = $2
               AND status NOT IN ('cancelled', 'no_show')
             LIMIT 1;`,
            [orgId, reservationId],
          );
          if (!rsvRes.rows[0]) {
            throw new BadRequestException(
              'Selected lodge reservation is invalid.',
            );
          }
          guestId = rsvRes.rows[0].guest_id;
        } else {
          const rsvRes = await client.query<{ id: string; guest_id: string }>(
            `SELECT id, guest_id FROM public.lodge_reservations
             WHERE organization_id = $1 AND room_id = $2
               AND status = 'checked_in'
             LIMIT 1;`,
            [orgId, reading.lodge_room_id],
          );
          if (!rsvRes.rows[0]) {
            throw new BadRequestException(
              'No checked-in guest found for this room; pass reservationId explicitly.',
            );
          }
          reservationId = rsvRes.rows[0].id;
          guestId = rsvRes.rows[0].guest_id;
        }

        billedChargeType = 'lodge_charge';
        billedChargeId = `lchg-${crypto.randomUUID().slice(0, 12)}`;

        await client.query(
          `INSERT INTO public.lodge_charges (
             id, organization_id, reservation_id, guest_id, charge_date,
             charge_type, description, quantity, unit_amount_paise,
             total_paise, taxable_paise, status, created_by
           ) VALUES (
             $1,$2,$3,$4,$5,
             'other',$6,1,$7,
             $7,$7,'posted',$8
           );`,
          [
            billedChargeId,
            orgId,
            reservationId,
            guestId,
            reading.period_end,
            desc.slice(0, 255),
            amountPaise,
            actorId ?? null,
          ],
        );
      } else {
        let allocationId = dto.allocationId;
        let residentId: string | undefined;

        if (allocationId) {
          const aRes = await client.query<{ id: string; resident_id: string }>(
            `SELECT id, resident_id FROM public.dorm_allocations
             WHERE organization_id = $1 AND id = $2
               AND status IN ('active', 'reserved')
             LIMIT 1;`,
            [orgId, allocationId],
          );
          if (!aRes.rows[0]) {
            throw new BadRequestException(
              'Selected dorm allocation is invalid.',
            );
          }
          residentId = aRes.rows[0].resident_id;
        } else {
          const aRes = await client.query<{ id: string; resident_id: string }>(
            `SELECT id, resident_id FROM public.dorm_allocations
             WHERE organization_id = $1 AND bed_id = $2
               AND status = 'active'
             LIMIT 1;`,
            [orgId, reading.dorm_bed_id],
          );
          if (!aRes.rows[0]) {
            throw new BadRequestException(
              'No active resident allocation found for this bed; pass allocationId explicitly.',
            );
          }
          allocationId = aRes.rows[0].id;
          residentId = aRes.rows[0].resident_id;
        }

        billedChargeType = 'dorm_fee_charge';
        billedChargeId = `dchg-${crypto.randomUUID().slice(0, 12)}`;
        const chargeNumber = `DUTIL-${dayToken}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        await client.query(
          `INSERT INTO public.dorm_fee_charges (
             id, organization_id, allocation_id, resident_id, charge_number,
             charge_type, period_start, period_end, due_date,
             base_amount_paise, adjustment_paise, net_amount_paise,
             taxable_paise, paid_amount_paise, status, notes, created_by
           ) VALUES (
             $1,$2,$3,$4,$5,
             'mess_utility',$6,$7,$8,
             $9,0,$9,
             $9,0,'pending',$10,$11
           );`,
          [
            billedChargeId,
            orgId,
            allocationId,
            residentId,
            chargeNumber,
            reading.period_start,
            reading.period_end,
            dueDate,
            amountPaise,
            desc,
            actorId ?? null,
          ],
        );
      }

      await client.query(
        `UPDATE public.utility_readings
         SET status = 'billed',
             billed_charge_type = $1,
             billed_charge_id = $2,
             billed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
        [billedChargeType, billedChargeId, orgId, readingId],
      );

      await this.audit.record({
        client,
        category: 'operations',
        action: 'utilities.reading_billed',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'utility_reading',
        resourceId: readingId,
        metadata: {
          billedChargeType,
          billedChargeId,
          amountPaise,
        },
      });
    });

    return this.getReadingById(orgId, readingId);
  }

  async voidReading(orgId: string, readingId: string): Promise<UtilityReading> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const rRes = await client.query<{
        id: string;
        meter_id: string;
        status: UtilityReadingStatus;
      }>(
        `SELECT id, meter_id, status FROM public.utility_readings
         WHERE organization_id = $1 AND id = $2 FOR UPDATE;`,
        [orgId, readingId],
      );
      const reading = rRes.rows[0];
      if (!reading) {
        throw new NotFoundException(
          `Utility reading '${readingId}' not found.`,
        );
      }
      if (reading.status !== 'recorded') {
        throw new ConflictException(
          'Only unbilled recorded readings can be voided.',
        );
      }

      await client.query(
        `UPDATE public.utility_readings
         SET status = 'void', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2;`,
        [orgId, readingId],
      );

      const latestRes = await client.query<{ max_val: string | number | null }>(
        `SELECT MAX(current_reading_milli) AS max_val
         FROM public.utility_readings
         WHERE organization_id = $1 AND meter_id = $2 AND status != 'void';`,
        [orgId, reading.meter_id],
      );
      const meterRes = await client.query<{
        initial_reading_milli: string | number;
      }>(
        `SELECT initial_reading_milli FROM public.utility_meters
         WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, reading.meter_id],
      );
      const nextLast =
        latestRes.rows[0]?.max_val !== null &&
        latestRes.rows[0]?.max_val !== undefined
          ? Number(latestRes.rows[0].max_val)
          : Number(meterRes.rows[0]?.initial_reading_milli ?? 0);

      await client.query(
        `UPDATE public.utility_meters
         SET last_reading_milli = $1, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
        [nextLast, orgId, reading.meter_id],
      );
    });

    return this.getReadingById(orgId, readingId);
  }
}
