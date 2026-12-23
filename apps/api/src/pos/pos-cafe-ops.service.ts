import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getTodayKolkata } from '../common/date.util.js';
import {
  evaluateMoneyInvariants,
  type OrderInvariantRow,
  type ProductStockInvariantRow,
} from '../common/money-invariants.util.js';
import type {
  BusinessDaypart,
  DietType,
  KitchenTicket,
  KitchenTicketItem,
  KotStatus,
  MoneyInvariantReport,
  PosCashMovement,
  PosServiceSlot,
  PosSlotType,
} from '../common/types.js';
import { isInterStateSupply } from '../common/tax.util.js';
import { DatabaseService } from '../database/database.service.js';
import { splitBillByWeights, splitBillEvenly } from './bill-split.util.js';
import { computeDenominationTotalPaise } from './denomination.util.js';
import {
  DOCUMENT_NUMBER_TOKENS,
  formatDocumentNumber,
  getDocumentNumberTemplateError,
  indianFinancialYear,
} from './gst-invoice.util.js';
import type {
  BillSplitPreviewDto,
  ChargeOrderToLodgeFolioDto,
  CloseShiftDenominationsDto,
  CorrectOrderPaymentDto,
  CreateDaypartDto,
  CreateServiceSlotDto,
  FireKitchenTicketDto,
  RecordCashMovementDto,
  UpdateDaypartDto,
  UpdateMenuMetadataDto,
  UpdatePosCounterSettingsDto,
  UpdateServiceSlotDto,
} from './dto/pos-cafe-ops.dto.js';

function toIso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function getCurrentHhMmInTimezone(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone || 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
    const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${h}:${m}`;
  } catch {
    return '12:00';
  }
}

export function isDaypartActive(
  startTime: string,
  endTime: string,
  nowHhMm: string,
): boolean {
  const s = startTime.slice(0, 5);
  const e = endTime.slice(0, 5);
  if (s <= e) {
    return nowHhMm >= s && nowHhMm <= e;
  }
  // Overnight daypart (e.g. 22:00 - 02:00)
  return nowHhMm >= s || nowHhMm <= e;
}

@Injectable()
export class PosCafeOpsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // --- POSNIC-01: Shift Cash Movements & Denomination Z-Close ---
  async listCashMovements(
    orgId: string,
    businessId: string,
    shiftId: string,
  ): Promise<PosCashMovement[]> {
    const res = await this.db.tenantQuery<PosCashMovement>(
      orgId,
      `SELECT id, shift_id AS "shiftId", direction,
              amount_paise AS "amountPaise", reason,
              cashier_id AS "cashierId", cashier_name AS "cashierName",
              created_by AS "createdBy", created_at AS "createdAt"
       FROM public.pos_cash_movements
       WHERE organization_id = $1 AND business_id = $2 AND shift_id = $3
       ORDER BY created_at ASC;`,
      [orgId, businessId, shiftId],
    );
    return res.rows.map((r) => ({
      ...r,
      amountPaise: Number(r.amountPaise),
      createdAt: toIso(r.createdAt) ?? '',
    }));
  }

  async recordCashMovement(
    orgId: string,
    businessId: string,
    shiftId: string,
    dto: RecordCashMovementDto,
    user?: AuthenticatedUser,
  ): Promise<PosCashMovement> {
    const id = `pcm-${crypto.randomUUID().slice(0, 12)}`;
    return this.db.tenantTransaction(orgId, async (client) => {
      const sRes = await client.query<{
        status: string;
        expected_cash_paise: string | number;
      }>(
        `SELECT status, expected_cash_paise FROM public.pos_shifts
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE;`,
        [orgId, businessId, shiftId],
      );
      if (!sRes.rows[0]) {
        throw new NotFoundException(`Shift '${shiftId}' not found.`);
      }
      if (sRes.rows[0].status !== 'OPEN') {
        throw new ConflictException(
          'Cash movements can only be recorded against an OPEN shift.',
        );
      }
      if (
        dto.direction === 'out' &&
        dto.amountPaise > Number(sRes.rows[0].expected_cash_paise)
      ) {
        throw new ConflictException(
          'Cash out amount exceeds expected drawer cash.',
        );
      }

      const col = dto.direction === 'in' ? 'cash_in_paise' : 'cash_out_paise';
      const delta = dto.direction === 'in' ? dto.amountPaise : -dto.amountPaise;

      await client.query(
        `UPDATE public.pos_shifts
         SET ${col} = ${col} + $1,
             expected_cash_paise = expected_cash_paise + $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3;`,
        [dto.amountPaise, delta, shiftId],
      );

      const ins = await client.query<PosCashMovement>(
        `INSERT INTO public.pos_cash_movements (
           id, organization_id, business_id, shift_id, direction,
           amount_paise, reason, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id, shift_id AS "shiftId", direction,
                   amount_paise AS "amountPaise", reason,
                   cashier_id AS "cashierId", cashier_name AS "cashierName",
                   created_by AS "createdBy", created_at AS "createdAt";`,
        [
          id,
          orgId,
          businessId,
          shiftId,
          dto.direction,
          dto.amountPaise,
          dto.reason.trim(),
          user?.userId ?? null,
        ],
      );
      await this.audit.record({
        client,
        category: 'pos',
        action: `pos.shift.cash_${dto.direction}`,
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'pos_shift',
        resourceId: shiftId,
        metadata: {
          businessId,
          amountPaise: dto.amountPaise,
          reason: dto.reason.trim(),
        },
      });
      return {
        ...ins.rows[0],
        amountPaise: Number(ins.rows[0].amountPaise),
        createdAt: toIso(ins.rows[0].createdAt) ?? '',
      };
    });
  }

  async closeShiftWithDenominations(
    orgId: string,
    businessId: string,
    shiftId: string,
    dto: CloseShiftDenominationsDto,
    user?: AuthenticatedUser,
  ) {
    const breakdown = computeDenominationTotalPaise(dto.counts);
    return this.db.tenantTransaction(orgId, async (client) => {
      const sRes = await client.query<{
        status: string;
        expected_cash_paise: string | number;
      }>(
        `SELECT status, expected_cash_paise FROM public.pos_shifts
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE;`,
        [orgId, businessId, shiftId],
      );
      const shift = sRes.rows[0];
      if (!shift) {
        throw new NotFoundException(`Shift '${shiftId}' not found.`);
      }
      if (shift.status !== 'OPEN') {
        throw new ConflictException('Shift is already closed.');
      }

      const expected = Number(shift.expected_cash_paise);
      const counted = breakdown.totalPaise;
      const variance = counted - expected;

      await client.query(
        `UPDATE public.pos_shifts
         SET status = 'CLOSED',
             counted_cash_paise = $1,
             variance_paise = $2,
             denomination_breakdown_jsonb = $3::jsonb,
             closing_notes = COALESCE($4, closing_notes),
             closed_by_user_id = $5,
             closed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $6;`,
        [
          counted,
          variance,
          JSON.stringify(breakdown),
          dto.closingNotes?.trim() || null,
          user?.userId ?? null,
          shiftId,
        ],
      );

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.shift.closed_denominated',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'pos_shift',
        resourceId: shiftId,
        metadata: {
          businessId,
          expectedCashPaise: expected,
          countedCashPaise: counted,
          variancePaise: variance,
        },
      });

      return {
        shiftId,
        status: 'CLOSED' as const,
        expectedCashPaise: expected,
        countedCashPaise: counted,
        variancePaise: variance,
        denominationBreakdown: breakdown,
      };
    });
  }

  // --- POSNIC-02: Dayparts & Menu Metadata ---
  async listDayparts(
    orgId: string,
    businessId: string,
  ): Promise<BusinessDaypart[]> {
    const res = await this.db.tenantQuery<BusinessDaypart>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              name, start_time::text AS "startTime", end_time::text AS "endTime",
              sort_order AS "sortOrder", is_active AS "isActive"
       FROM public.business_dayparts
       WHERE organization_id = $1 AND business_id = $2
       ORDER BY sort_order ASC, start_time ASC;`,
      [orgId, businessId],
    );
    return res.rows;
  }

  async createDaypart(
    orgId: string,
    businessId: string,
    dto: CreateDaypartDto,
  ): Promise<BusinessDaypart> {
    const id = `dp-${crypto.randomUUID().slice(0, 12)}`;
    const res = await this.db.tenantQuery<BusinessDaypart>(
      orgId,
      `INSERT INTO public.business_dayparts (
         id, organization_id, business_id, name, start_time, end_time, sort_order, is_active
       ) VALUES ($1,$2,$3,$4,$5::time,$6::time,$7,TRUE)
       RETURNING id, organization_id AS "organizationId", business_id AS "businessId",
                 name, start_time::text AS "startTime", end_time::text AS "endTime",
                 sort_order AS "sortOrder", is_active AS "isActive";`,
      [
        id,
        orgId,
        businessId,
        dto.name.trim(),
        dto.startTime,
        dto.endTime,
        dto.sortOrder ?? 0,
      ],
    );
    return res.rows[0];
  }

  async updateDaypart(
    orgId: string,
    businessId: string,
    daypartId: string,
    dto: UpdateDaypartDto,
  ): Promise<BusinessDaypart> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      params.push(dto.name.trim());
    }
    if (dto.startTime !== undefined) {
      fields.push(`start_time = $${idx++}::time`);
      params.push(dto.startTime);
    }
    if (dto.endTime !== undefined) {
      fields.push(`end_time = $${idx++}::time`);
      params.push(dto.endTime);
    }
    if (dto.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      params.push(dto.isActive);
    }
    if (fields.length === 0) {
      throw new BadRequestException('No fields provided to update.');
    }
    params.push(orgId, businessId, daypartId);
    const res = await this.db.tenantQuery<BusinessDaypart>(
      orgId,
      `UPDATE public.business_dayparts SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND business_id = $${idx++} AND id = $${idx}
       RETURNING id, organization_id AS "organizationId", business_id AS "businessId",
                 name, start_time::text AS "startTime", end_time::text AS "endTime",
                 sort_order AS "sortOrder", is_active AS "isActive";`,
      params,
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Daypart '${daypartId}' not found.`);
    }
    return res.rows[0];
  }

  async deleteDaypart(
    orgId: string,
    businessId: string,
    daypartId: string,
  ): Promise<{ deleted: boolean }> {
    const res = await this.db.tenantQuery(
      orgId,
      `DELETE FROM public.business_dayparts
       WHERE organization_id = $1 AND business_id = $2 AND id = $3;`,
      [orgId, businessId, daypartId],
    );
    return { deleted: (res.rowCount ?? 0) > 0 };
  }

  async updateMenuMetadata(
    orgId: string,
    businessId: string,
    itemType: 'product' | 'otc_item',
    itemId: string,
    dto: UpdateMenuMetadataDto,
  ) {
    const table =
      itemType === 'product' ? 'public.products' : 'public.otc_items';
    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (dto.diet !== undefined) {
      fields.push(`diet = $${idx++}`);
      params.push(dto.diet);
    }
    if (dto.prepNote !== undefined) {
      fields.push(`prep_note = $${idx++}`);
      params.push(dto.prepNote?.trim() || null);
    }
    if (dto.prepMinutes !== undefined) {
      fields.push(`prep_minutes = $${idx++}`);
      params.push(dto.prepMinutes);
    }
    if (dto.showOnMenu !== undefined) {
      fields.push(`show_on_menu = $${idx++}`);
      params.push(dto.showOnMenu);
    }
    if (dto.spiceChoiceEnabled !== undefined) {
      fields.push(`spice_choice_enabled = $${idx++}`);
      params.push(dto.spiceChoiceEnabled);
    }
    if (dto.daypartIds !== undefined) {
      fields.push(`daypart_ids = $${idx++}`);
      params.push(dto.daypartIds);
    }
    if (dto.foodTags !== undefined) {
      fields.push(`food_tags = $${idx++}`);
      params.push(dto.foodTags);
    }
    if (fields.length === 0) {
      throw new BadRequestException('No metadata fields provided.');
    }
    fields.push('updated_at = CURRENT_TIMESTAMP');
    params.push(orgId, businessId, itemId);

    const res = await this.db.tenantQuery(
      orgId,
      `UPDATE ${table} SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND business_id = $${idx++} AND id = $${idx}
       RETURNING id, diet, prep_note AS "prepNote", prep_minutes AS "prepMinutes",
                 show_on_menu AS "showOnMenu", spice_choice_enabled AS "spiceChoiceEnabled",
                 daypart_ids AS "daypartIds", food_tags AS "foodTags";`,
      params,
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`${itemType} '${itemId}' not found.`);
    }
    return res.rows[0];
  }

  // --- OSPOS-03: Service Slots (Tables / Takeaway / Room Service) ---
  async listServiceSlots(
    orgId: string,
    businessId: string,
  ): Promise<PosServiceSlot[]> {
    const res = await this.db.tenantQuery<PosServiceSlot>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              name, slot_type AS "slotType", capacity, status,
              sort_order AS "sortOrder", is_active AS "isActive"
       FROM public.pos_service_slots
       WHERE organization_id = $1 AND business_id = $2
       ORDER BY sort_order ASC, name ASC;`,
      [orgId, businessId],
    );
    return res.rows;
  }

  async createServiceSlot(
    orgId: string,
    businessId: string,
    dto: CreateServiceSlotDto,
  ): Promise<PosServiceSlot> {
    const id = `slt-${crypto.randomUUID().slice(0, 12)}`;
    const res = await this.db.tenantQuery<PosServiceSlot>(
      orgId,
      `INSERT INTO public.pos_service_slots (
         id, organization_id, business_id, name, slot_type, capacity, status, sort_order, is_active
       ) VALUES ($1,$2,$3,$4,$5,$6,'available',$7,TRUE)
       RETURNING id, organization_id AS "organizationId", business_id AS "businessId",
                 name, slot_type AS "slotType", capacity, status,
                 sort_order AS "sortOrder", is_active AS "isActive";`,
      [
        id,
        orgId,
        businessId,
        dto.name.trim(),
        dto.slotType ?? 'dine_in',
        dto.capacity ?? 4,
        dto.sortOrder ?? 0,
      ],
    );
    return res.rows[0];
  }

  async updateServiceSlot(
    orgId: string,
    businessId: string,
    slotId: string,
    dto: UpdateServiceSlotDto,
  ): Promise<PosServiceSlot> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;
    if (dto.name !== undefined) {
      fields.push(`name = $${idx++}`);
      params.push(dto.name.trim());
    }
    if (dto.status !== undefined) {
      fields.push(`status = $${idx++}`);
      params.push(dto.status);
    }
    if (dto.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      params.push(dto.isActive);
    }
    fields.push('updated_at = CURRENT_TIMESTAMP');
    params.push(orgId, businessId, slotId);

    const res = await this.db.tenantQuery<PosServiceSlot>(
      orgId,
      `UPDATE public.pos_service_slots SET ${fields.join(', ')}
       WHERE organization_id = $${idx++} AND business_id = $${idx++} AND id = $${idx}
       RETURNING id, organization_id AS "organizationId", business_id AS "businessId",
                 name, slot_type AS "slotType", capacity, status,
                 sort_order AS "sortOrder", is_active AS "isActive";`,
      params,
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Service slot '${slotId}' not found.`);
    }
    return res.rows[0];
  }

  // --- POSNIC-03: Kitchen Order Tickets (KOT) & KDS ---
  async listKitchenTickets(
    orgId: string,
    businessId: string,
    statuses?: KotStatus[],
  ): Promise<KitchenTicket[]> {
    const activeStatuses =
      statuses && statuses.length > 0
        ? statuses
        : ['queued', 'preparing', 'ready'];
    const tRes = await this.db.tenantQuery<Omit<KitchenTicket, 'items'>>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              sales_order_id AS "salesOrderId", held_order_id AS "heldOrderId",
              slot_id AS "slotId", slot_label AS "slotLabel",
              trading_date AS "tradingDate", kot_number AS "kotNumber",
              token_number AS "tokenNumber", service_type AS "serviceType",
              status, notes, created_by AS "createdBy", created_at AS "createdAt",
              preparing_at AS "preparingAt", ready_at AS "readyAt",
              served_at AS "servedAt", cancelled_at AS "cancelledAt"
       FROM public.kitchen_tickets
       WHERE organization_id = $1 AND business_id = $2
         AND status = ANY($3::varchar[])
       ORDER BY created_at ASC
       LIMIT 100;`,
      [orgId, businessId, activeStatuses],
    );
    if (tRes.rows.length === 0) return [];

    const ids = tRes.rows.map((t) => t.id);
    const iRes = await this.db.tenantQuery<KitchenTicketItem>(
      orgId,
      `SELECT id, ticket_id AS "ticketId", product_id AS "productId",
              otc_item_id AS "otcItemId", item_name AS "itemName",
              quantity, prep_note AS "prepNote", prep_minutes AS "prepMinutes",
              spice_level AS "spiceLevel", customer_note AS "customerNote", status
       FROM public.kitchen_ticket_items
       WHERE ticket_id = ANY($1::varchar[]);`,
      [ids],
    );

    const itemsByTicket = new Map<string, KitchenTicketItem[]>();
    for (const item of iRes.rows) {
      const list = itemsByTicket.get(item.ticketId) ?? [];
      list.push(item);
      itemsByTicket.set(item.ticketId, list);
    }

    return tRes.rows.map((t) => ({
      ...t,
      createdAt: toIso(t.createdAt) ?? '',
      preparingAt: toIso(t.preparingAt),
      readyAt: toIso(t.readyAt),
      servedAt: toIso(t.servedAt),
      cancelledAt: toIso(t.cancelledAt),
      items: itemsByTicket.get(t.id) ?? [],
    }));
  }

  async fireKitchenTicket(
    orgId: string,
    businessId: string,
    dto: FireKitchenTicketDto,
    user?: AuthenticatedUser,
  ): Promise<KitchenTicket> {
    const tradingDate = getTodayKolkata();
    const ticketId = `kot-${crypto.randomUUID().slice(0, 12)}`;

    await this.db.tenantTransaction(orgId, async (client) => {
      // Serialize daily KOT numbering per business (MAX+1 races otherwise).
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1));`, [
        `${orgId}|${businessId}|${tradingDate}`,
      ]);
      const seqRes = await client.query<{ next_num: number }>(
        `SELECT COALESCE(MAX(kot_number), 0)::int + 1 AS next_num
         FROM public.kitchen_tickets
         WHERE organization_id = $1 AND business_id = $2 AND trading_date = $3::date;`,
        [orgId, businessId, tradingDate],
      );
      const kotNumber = Number(seqRes.rows[0]?.next_num ?? 1);
      const tokenNumber = `T-${String(kotNumber).padStart(3, '0')}`;

      await client.query(
        `INSERT INTO public.kitchen_tickets (
           id, organization_id, business_id, sales_order_id, held_order_id,
           slot_id, slot_label, trading_date, kot_number, token_number,
           service_type, status, notes, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,'queued',$12,$13);`,
        [
          ticketId,
          orgId,
          businessId,
          dto.salesOrderId ?? null,
          dto.heldOrderId ?? null,
          dto.slotId ?? null,
          dto.slotLabel?.trim() || null,
          tradingDate,
          kotNumber,
          tokenNumber,
          (dto.serviceType ?? 'takeaway') as PosSlotType,
          dto.notes?.trim() || null,
          user?.userId ?? null,
        ],
      );

      for (const item of dto.items) {
        await client.query(
          `INSERT INTO public.kitchen_ticket_items (
             id, organization_id, ticket_id, product_id, otc_item_id,
             item_name, quantity, prep_note, prep_minutes, spice_level,
             customer_note, status
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'queued');`,
          [
            `koti-${crypto.randomUUID().slice(0, 12)}`,
            orgId,
            ticketId,
            item.productId ?? null,
            item.otcItemId ?? null,
            item.itemName.trim(),
            item.quantity,
            item.prepNote?.trim() || null,
            item.prepMinutes ?? null,
            item.spiceLevel?.trim() || null,
            item.customerNote?.trim() || null,
          ],
        );
      }

      if (dto.slotId) {
        await client.query(
          `UPDATE public.pos_service_slots
           SET status = 'occupied', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND business_id = $2 AND id = $3;`,
          [orgId, businessId, dto.slotId],
        );
      }
    });

    return this.getKitchenTicketById(orgId, businessId, ticketId);
  }

  private async getKitchenTicketById(
    orgId: string,
    businessId: string,
    ticketId: string,
  ): Promise<KitchenTicket> {
    const tRes = await this.db.tenantQuery<Omit<KitchenTicket, 'items'>>(
      orgId,
      `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
              sales_order_id AS "salesOrderId", held_order_id AS "heldOrderId",
              slot_id AS "slotId", slot_label AS "slotLabel",
              trading_date AS "tradingDate", kot_number AS "kotNumber",
              token_number AS "tokenNumber", service_type AS "serviceType",
              status, notes, created_by AS "createdBy", created_at AS "createdAt",
              preparing_at AS "preparingAt", ready_at AS "readyAt",
              served_at AS "servedAt", cancelled_at AS "cancelledAt"
       FROM public.kitchen_tickets
       WHERE organization_id = $1 AND business_id = $2 AND id = $3 LIMIT 1;`,
      [orgId, businessId, ticketId],
    );
    const ticket = tRes.rows[0];
    if (!ticket) {
      throw new NotFoundException(`Kitchen ticket '${ticketId}' not found.`);
    }
    const iRes = await this.db.tenantQuery<KitchenTicketItem>(
      orgId,
      `SELECT id, ticket_id AS "ticketId", product_id AS "productId",
              otc_item_id AS "otcItemId", item_name AS "itemName",
              quantity, prep_note AS "prepNote", prep_minutes AS "prepMinutes",
              spice_level AS "spiceLevel", customer_note AS "customerNote", status
       FROM public.kitchen_ticket_items
       WHERE organization_id = $1 AND ticket_id = $2;`,
      [orgId, ticketId],
    );
    return {
      ...ticket,
      createdAt: toIso(ticket.createdAt) ?? '',
      preparingAt: toIso(ticket.preparingAt),
      readyAt: toIso(ticket.readyAt),
      servedAt: toIso(ticket.servedAt),
      cancelledAt: toIso(ticket.cancelledAt),
      items: iRes.rows,
    };
  }

  async updateKitchenTicketStatus(
    orgId: string,
    businessId: string,
    ticketId: string,
    status: KotStatus,
  ): Promise<KitchenTicket> {
    const ALLOWED_TRANSITIONS: Record<KotStatus, KotStatus[]> = {
      queued: ['preparing', 'cancelled'],
      preparing: ['ready', 'cancelled'],
      ready: ['served'],
      served: [],
      cancelled: [],
    };
    const tsCol =
      status === 'preparing'
        ? ', preparing_at = COALESCE(preparing_at, CURRENT_TIMESTAMP)'
        : status === 'ready'
          ? ', ready_at = CURRENT_TIMESTAMP'
          : status === 'served'
            ? ', served_at = CURRENT_TIMESTAMP'
            : status === 'cancelled'
              ? ', cancelled_at = CURRENT_TIMESTAMP'
              : '';

    await this.db.tenantTransaction(orgId, async (client) => {
      const curRes = await client.query<{
        status: KotStatus;
        slot_id: string | null;
      }>(
        `SELECT status, slot_id FROM public.kitchen_tickets
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE;`,
        [orgId, businessId, ticketId],
      );
      const current = curRes.rows[0];
      if (!current) {
        throw new NotFoundException(`Kitchen ticket '${ticketId}' not found.`);
      }
      if (!ALLOWED_TRANSITIONS[current.status].includes(status)) {
        throw new ConflictException(
          `Cannot move kitchen ticket from ${current.status} to ${status}.`,
        );
      }

      await client.query(
        `UPDATE public.kitchen_tickets
         SET status = $1 ${tsCol}
         WHERE organization_id = $2 AND business_id = $3 AND id = $4;`,
        [status, orgId, businessId, ticketId],
      );
      await client.query(
        `UPDATE public.kitchen_ticket_items SET status = $1 WHERE organization_id = $2 AND ticket_id = $3;`,
        [status, orgId, businessId, ticketId],
      );
      if ((status === 'served' || status === 'cancelled') && current.slot_id) {
        await client.query(
          `UPDATE public.pos_service_slots
           SET status = 'available', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND business_id = $2 AND id = $3 AND status = 'occupied';`,
          [orgId, businessId, current.slot_id],
        );
      }
    });
    return this.getKitchenTicketById(orgId, businessId, ticketId);
  }

  // --- POSNIC-06: Guest Bill Split Preview ---
  previewBillSplit(dto: BillSplitPreviewDto) {
    if (dto.weights && dto.weights.length >= 2) {
      return splitBillByWeights({
        subtotalPaise: dto.subtotalPaise,
        taxPaise: dto.taxPaise,
        discountPaise: dto.discountPaise,
        weights: dto.weights,
        labels: dto.labels,
      });
    }
    if (!dto.sharesCount || dto.sharesCount < 2) {
      throw new BadRequestException(
        'Provide either sharesCount >= 2 or weights array with >= 2 items.',
      );
    }
    return splitBillEvenly({
      subtotalPaise: dto.subtotalPaise,
      taxPaise: dto.taxPaise,
      discountPaise: dto.discountPaise,
      sharesCount: dto.sharesCount,
    });
  }

  // --- POSNIC-07: Public QR Cafe Menu & Room-Service Folio Charge ---
  async getPublicMenu(businessId: string) {
    const bizRes = await this.db.userContextQuery<{
      id: string;
      organization_id: string;
      name: string;
      business_type: string;
      default_currency: string;
      timezone: string;
      locale: string;
    }>(
      {},
      `SELECT id, organization_id, name, business_type,
              default_currency, timezone, locale
       FROM public.lookup_public_cafe_business($1);`,
      [businessId],
    );
    const biz = bizRes.rows[0];
    if (!biz) {
      throw new NotFoundException('Menu not found or business is inactive.');
    }

    const orgId = biz.organization_id;
    const nowHhMm = getCurrentHhMmInTimezone(biz.timezone);

    const [dpRes, otcRes, prodRes] = await Promise.all([
      this.db.tenantQuery<BusinessDaypart>(
        orgId,
        `SELECT id, organization_id AS "organizationId", business_id AS "businessId",
                name, start_time::text AS "startTime", end_time::text AS "endTime",
                sort_order AS "sortOrder", is_active AS "isActive"
         FROM public.business_dayparts
         WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE
         ORDER BY sort_order ASC, start_time ASC;`,
        [orgId, businessId],
      ),
      this.db.tenantQuery<{
        id: string;
        name: string;
        category: string;
        pricePaise: number;
        diet: DietType;
        prepNote: string | null;
        prepMinutes: number | null;
        spiceChoiceEnabled: boolean;
        daypartIds: string[];
        foodTags: string[];
      }>(
        orgId,
        `SELECT id, name, category, default_price_paise AS "pricePaise",
                diet, prep_note AS "prepNote", prep_minutes AS "prepMinutes",
                spice_choice_enabled AS "spiceChoiceEnabled",
                daypart_ids AS "daypartIds", food_tags AS "foodTags"
         FROM public.otc_items
         WHERE organization_id = $1 AND business_id = $2
           AND is_active = TRUE AND show_on_menu = TRUE
         ORDER BY sort_order ASC, LOWER(name) ASC;`,
        [orgId, businessId],
      ),
      this.db.tenantQuery<{
        id: string;
        name: string;
        category: string;
        pricePaise: number;
        diet: DietType;
        prepNote: string | null;
        prepMinutes: number | null;
        spiceChoiceEnabled: boolean;
        daypartIds: string[];
        foodTags: string[];
      }>(
        orgId,
        `SELECT id, name, category, selling_price_paise AS "pricePaise",
                diet, prep_note AS "prepNote", prep_minutes AS "prepMinutes",
                spice_choice_enabled AS "spiceChoiceEnabled",
                daypart_ids AS "daypartIds", food_tags AS "foodTags"
         FROM public.products
         WHERE organization_id = $1 AND business_id = $2
           AND is_active = TRUE AND show_on_menu = TRUE
         ORDER BY LOWER(category) ASC, LOWER(name) ASC;`,
        [orgId, businessId],
      ),
    ]);

    const dayparts = dpRes.rows.map((dp) => ({
      ...dp,
      activeNow: isDaypartActive(dp.startTime, dp.endTime, nowHhMm),
    }));
    const activeDaypartIds = new Set(
      dayparts.filter((d) => d.activeNow).map((d) => d.id),
    );

    const items = [
      ...otcRes.rows.map((i) => ({ ...i, source: 'menu_item' as const })),
      ...prodRes.rows.map((i) => ({ ...i, source: 'product' as const })),
    ].map((i) => ({
      ...i,
      pricePaise: Number(i.pricePaise),
      availableNow:
        !i.daypartIds?.length ||
        i.daypartIds.some((id) => activeDaypartIds.has(id)),
    }));

    return {
      businessId: biz.id,
      businessName: biz.name,
      businessType: biz.business_type,
      currency: biz.default_currency,
      timezone: biz.timezone,
      locale: biz.locale,
      currentTimeLocal: nowHhMm,
      dayparts,
      items,
    };
  }

  async chargeOrderToLodgeFolio(
    orgId: string,
    businessId: string,
    orderId: string,
    dto: ChargeOrderToLodgeFolioDto,
    user?: AuthenticatedUser,
  ) {
    return this.db.tenantTransaction(orgId, async (client) => {
      const oRes = await client.query<{
        id: string;
        order_number: string;
        total_paise: string | number;
        tax_paise: string | number;
        status: string;
        lodge_charge_id: string | null;
      }>(
        `SELECT id, order_number, total_paise, tax_paise, status, lodge_charge_id
         FROM public.sales_orders
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE;`,
        [orgId, businessId, orderId],
      );
      const order = oRes.rows[0];
      if (!order) throw new NotFoundException(`Order '${orderId}' not found.`);
      if (order.status !== 'COMPLETED') {
        throw new ConflictException(
          'Only completed orders can be charged to a Lodge folio.',
        );
      }
      if (order.lodge_charge_id) {
        throw new ConflictException(
          'Order is already charged to a Lodge room folio.',
        );
      }

      const rsvRes = await client.query<{
        id: string;
        guest_id: string;
        reservation_number: string;
        status: string;
      }>(
        `SELECT id, guest_id, reservation_number, status
         FROM public.lodge_reservations
         WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, dto.reservationId],
      );
      const rsv = rsvRes.rows[0];
      if (!rsv || rsv.status !== 'checked_in') {
        throw new BadRequestException(
          'Target lodge reservation must be checked in.',
        );
      }

      const totalPaise = Number(order.total_paise);
      const taxPaise = Math.max(0, Number(order.tax_paise ?? 0));
      const taxablePaise = Math.max(0, totalPaise - taxPaise);
      const [guestTaxRes, orgTaxRes] = await Promise.all([
        client.query<{ tax_id: string | null; tax_state_name: string | null }>(
          `SELECT tax_id, tax_state_name FROM public.lodge_guests
           WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
          [orgId, rsv.guest_id],
        ),
        client.query<{
          tax_registration_number: string | null;
          tax_state_name: string | null;
        }>(
          `SELECT tax_registration_number, tax_state_name
           FROM public.organizations WHERE id = $1 LIMIT 1;`,
          [orgId],
        ),
      ]);
      const interState = isInterStateSupply({
        supplierState: orgTaxRes.rows[0]?.tax_state_name ?? null,
        supplierTaxId: orgTaxRes.rows[0]?.tax_registration_number ?? null,
        recipientState: guestTaxRes.rows[0]?.tax_state_name ?? null,
        recipientTaxId: guestTaxRes.rows[0]?.tax_id ?? null,
      });
      const cgstPaise = interState ? 0 : Math.round(taxPaise / 2);
      const sgstPaise = interState ? 0 : taxPaise - cgstPaise;
      const igstPaise = interState ? taxPaise : 0;
      const gstRateBps =
        taxablePaise > 0 ? Math.round((taxPaise * 10000) / taxablePaise) : 0;
      const chargeId = `lchg-${crypto.randomUUID().slice(0, 12)}`;
      const desc =
        dto.description?.trim() || `Room service order ${order.order_number}`;

      await client.query(
        `INSERT INTO public.lodge_charges (
           id, organization_id, reservation_id, guest_id, charge_date,
           charge_type, description, quantity, unit_amount_paise,
           total_paise, taxable_paise, gst_rate_bps,
           cgst_paise, sgst_paise, igst_paise, tax_paise,
           status, created_by
         ) VALUES ($1,$2,$3,$4,$5::date,'food_beverage',$6,1,$7,$7,$8,$9,$10,$11,$12,$13,'posted',$14);`,
        [
          chargeId,
          orgId,
          rsv.id,
          rsv.guest_id,
          getTodayKolkata(),
          desc.slice(0, 255),
          totalPaise,
          taxablePaise,
          gstRateBps,
          cgstPaise,
          sgstPaise,
          igstPaise,
          taxPaise,
          user?.userId ?? null,
        ],
      );

      await client.query(
        `UPDATE public.sales_orders
         SET lodge_reservation_id = $1, lodge_charge_id = $2
         WHERE id = $3;`,
        [rsv.id, chargeId, orderId],
      );

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.order.charged_to_lodge_folio',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'sales_order',
        resourceId: orderId,
        metadata: {
          businessId,
          reservationId: rsv.id,
          lodgeChargeId: chargeId,
          totalPaise,
        },
      });

      return {
        orderId,
        reservationId: rsv.id,
        reservationNumber: rsv.reservation_number,
        lodgeChargeId: chargeId,
        amountPaise: totalPaise,
      };
    });
  }

  // --- POSNIC-08: Paid-Bill Payment Method Correction ---
  async correctOrderPayment(
    orgId: string,
    businessId: string,
    orderId: string,
    dto: CorrectOrderPaymentDto,
    user?: AuthenticatedUser,
  ) {
    return this.db.tenantTransaction(orgId, async (client) => {
      const oRes = await client.query<{
        id: string;
        order_number: string;
        payment_method: string;
        total_paise: string | number;
        status: string;
      }>(
        `SELECT id, order_number, payment_method, total_paise, status
         FROM public.sales_orders
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE;`,
        [orgId, businessId, orderId],
      );
      const order = oRes.rows[0];
      if (!order) throw new NotFoundException(`Order '${orderId}' not found.`);
      if (order.status !== 'COMPLETED') {
        throw new ConflictException(
          'Only completed orders can have their payment method corrected.',
        );
      }
      if (order.payment_method === dto.newPaymentMethod) {
        throw new BadRequestException(
          `Order payment method is already ${dto.newPaymentMethod}.`,
        );
      }

      const oldMethod = order.payment_method;
      const amountPaise = Number(order.total_paise);

      // Reverse existing posted Finance transaction for this order (if any) and repost under new method
      const finRes = await client.query<{
        id: string;
        account_id: string;
        category_id: string | null;
        transaction_date: string;
        counterparty: string | null;
      }>(
        `SELECT id, account_id, category_id, transaction_date, counterparty
         FROM public.finance_transactions
         WHERE organization_id = $1 AND source_type = 'pos_sale'
           AND source_id = $2 AND status = 'posted'
         LIMIT 1;`,
        [orgId, orderId],
      );

      let reversalTxId: string | null = null;
      let repostTxId: string | null = null;
      const existingFin = finRes.rows[0];
      if (existingFin) {
        reversalTxId = existingFin.id;
        await client.query(
          `UPDATE public.finance_transactions
           SET status = 'reversed', reversed_at = CURRENT_TIMESTAMP,
               reversal_reason = $1, reversed_by = $2
           WHERE id = $3;`,
          [
            `Payment correction: ${dto.reason.trim()}`,
            user?.userId ?? null,
            existingFin.id,
          ],
        );

        const nextAccountId = dto.newFinanceAccountId ?? existingFin.account_id;
        repostTxId = `fin-${crypto.randomUUID().slice(0, 12)}`;
        const txNumber = `FIN-${getTodayKolkata().replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        await client.query(
          `INSERT INTO public.finance_transactions (
             id, organization_id, transaction_number, transaction_date, transaction_type,
             account_id, category_id, amount_paise, payment_method, counterparty,
             reference_number, business_id, source_type, source_id,
             related_transaction_id, status, recorded_by, notes
           ) VALUES ($1,$2,$3,$4,'income',$5,$6,$7,$8,$9,$10,$11,'correction',$12,$13,'posted',$14,$15);`,
          [
            repostTxId,
            orgId,
            txNumber,
            existingFin.transaction_date,
            nextAccountId,
            existingFin.category_id,
            amountPaise,
            dto.newPaymentMethod,
            existingFin.counterparty,
            dto.referenceCode?.trim() || order.order_number,
            businessId,
            orderId,
            existingFin.id,
            user?.userId ?? null,
            `Corrected ${oldMethod} -> ${dto.newPaymentMethod}: ${dto.reason.trim()}`,
          ],
        );
      }

      await client.query(
        `UPDATE public.sales_orders SET payment_method = $1 WHERE id = $2;`,
        [dto.newPaymentMethod, orderId],
      );
      await client.query(
        `UPDATE public.sales_order_payments
         SET payment_method = $1, reference_code = COALESCE($2, reference_code)
         WHERE organization_id = $3 AND sales_order_id = $4 AND payment_method = $5;`,
        [
          dto.newPaymentMethod,
          dto.referenceCode?.trim() || null,
          orgId,
          orderId,
          oldMethod,
        ],
      );

      const correctionId = `pcor-${crypto.randomUUID().slice(0, 12)}`;
      await client.query(
        `INSERT INTO public.pos_payment_corrections (
           id, organization_id, business_id, sales_order_id,
           old_payment_method, new_payment_method, amount_paise,
           reference_code, reason, reversal_finance_tx_id, repost_finance_tx_id, corrected_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12);`,
        [
          correctionId,
          orgId,
          businessId,
          orderId,
          oldMethod,
          dto.newPaymentMethod,
          amountPaise,
          dto.referenceCode?.trim() || null,
          dto.reason.trim(),
          reversalTxId,
          repostTxId,
          user?.userId ?? null,
        ],
      );

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.order.payment_corrected',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'sales_order',
        resourceId: orderId,
        metadata: {
          businessId,
          oldMethod,
          newMethod: dto.newPaymentMethod,
          reason: dto.reason.trim(),
        },
      });

      return {
        correctionId,
        orderId,
        oldPaymentMethod: oldMethod,
        newPaymentMethod: dto.newPaymentMethod,
        reversalFinanceTxId: reversalTxId,
        repostFinanceTxId: repostTxId,
      };
    });
  }

  // --- POSNIC-10: Read-Only Financial Invariant Checker ---
  async checkMoneyInvariants(
    orgId: string,
    businessId: string,
  ): Promise<MoneyInvariantReport> {
    const [orderRes, prodRes] = await Promise.all([
      this.db.tenantQuery<OrderInvariantRow>(
        orgId,
        `SELECT
           so.id,
           so.order_number AS "orderNumber",
           so.subtotal_paise AS "subtotalPaise",
           so.tax_paise AS "taxPaise",
           so.discount_paise AS "discountPaise",
           COALESCE(so.round_off_paise, 0) AS "roundOffPaise",
           so.total_paise AS "totalPaise",
           COALESCE((SELECT SUM(soi.total_paise) FROM public.sales_order_items soi WHERE soi.sales_order_id = so.id), 0) AS "itemsSubtotalPaise",
           COALESCE((SELECT SUM(sop.amount_paise) FROM public.sales_order_payments sop WHERE sop.sales_order_id = so.id), 0) AS "paymentsSumPaise",
           so.status,
           (SELECT COUNT(*)::int FROM public.finance_transactions ft
            WHERE ft.organization_id = so.organization_id
              AND ft.source_type = 'pos_sale' AND ft.source_id = so.id
              AND ft.status = 'posted') AS "postedFinanceTxCount"
         FROM public.sales_orders so
         WHERE so.organization_id = $1 AND so.business_id = $2
         ORDER BY so.created_at DESC
         LIMIT 500;`,
        [orgId, businessId],
      ),
      this.db.tenantQuery<ProductStockInvariantRow>(
        orgId,
        `SELECT
           p.id,
           p.sku,
           p.current_stock AS "currentStock",
           COALESCE((SELECT SUM(it.quantity)::int FROM public.inventory_transactions it WHERE it.product_id = p.id), 0) AS "ledgerSum"
         FROM public.products p
         WHERE p.organization_id = $1 AND p.business_id = $2 AND p.is_active = TRUE;`,
        [orgId, businessId],
      ),
    ]);

    return evaluateMoneyInvariants(
      businessId,
      orderRes.rows.map((o) => ({
        ...o,
        subtotalPaise: Number(o.subtotalPaise),
        taxPaise: Number(o.taxPaise),
        discountPaise: Number(o.discountPaise),
        roundOffPaise: Number(o.roundOffPaise),
        totalPaise: Number(o.totalPaise),
        itemsSubtotalPaise: Number(o.itemsSubtotalPaise),
        paymentsSumPaise: Number(o.paymentsSumPaise),
        postedFinanceTxCount: Number(o.postedFinanceTxCount),
      })),
      prodRes.rows.map((p) => ({
        ...p,
        currentStock: Number(p.currentStock),
        ledgerSum: Number(p.ledgerSum),
      })),
    );
  }

  // --- OSPOS-11: Configurable POS Counter Settings (Bill Sequence & Hotkeys) ---
  static normalizeHotkeyBinding(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parts = trimmed.split('+').map((p) => p.trim());
    const keyToken = parts.pop() ?? '';
    if (!keyToken) return null;

    let key: string;
    if (/^F([1-9]|1[0-2])$/i.test(keyToken)) {
      key = keyToken.toUpperCase();
    } else if (
      keyToken.length === 1 &&
      /[\x21-\x7e]/.test(keyToken) &&
      keyToken !== '+'
    ) {
      key = /[a-z]/i.test(keyToken) ? keyToken.toUpperCase() : keyToken;
    } else if (
      [
        'Escape',
        'Enter',
        'Tab',
        'Space',
        'Backspace',
        'Delete',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
      ].some((name) => name.toLowerCase() === keyToken.toLowerCase())
    ) {
      key = keyToken.charAt(0).toUpperCase() + keyToken.slice(1).toLowerCase();
    } else {
      return null;
    }

    const modifiers = new Set<string>();
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower === 'ctrl' || lower === 'control') modifiers.add('Ctrl');
      else if (lower === 'alt' || lower === 'option') modifiers.add('Alt');
      else if (lower === 'shift') modifiers.add('Shift');
      else if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
        modifiers.add('Meta');
      } else {
        return null;
      }
    }
    const ordered = ['Ctrl', 'Alt', 'Shift', 'Meta'].filter((m) =>
      modifiers.has(m),
    );
    return [...ordered, key].join('+');
  }

  private readonly defaultHotkeys: Record<string, string> = {
    focusSearch: 'F2',
    holdOrder: 'F4',
    clearCart: 'F7',
    checkout: 'F8',
    showHelp: '?',
  };

  async getCounterSettings(orgId: string, businessId: string) {
    const res = await this.db.tenantQuery<{
      pos_invoice_prefix: string | null;
      pos_invoice_format: string | null;
      pos_invoice_padding: number | null;
      pos_hotkeys_jsonb: Record<string, string> | null;
    }>(
      orgId,
      `SELECT pos_invoice_prefix, pos_invoice_format, pos_invoice_padding, pos_hotkeys_jsonb
       FROM public.businesses
       WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
      [orgId, businessId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`Business '${businessId}' not found.`);
    }
    const invoicePrefix = row.pos_invoice_prefix ?? null;
    const invoiceFormat = row.pos_invoice_format ?? null;
    const invoicePadding = Number(row.pos_invoice_padding ?? 6);
    const hotkeys = { ...this.defaultHotkeys, ...row.pos_hotkeys_jsonb };
    const now = new Date();
    const fy = indianFinancialYear(now);
    return {
      businessId,
      invoicePrefix,
      invoiceFormat,
      invoicePadding,
      hotkeys,
      sampleNumber: formatDocumentNumber('TAX_INVOICE', fy, 1, 'ONLINE', {
        customPrefix: invoicePrefix,
        formatTemplate: invoiceFormat,
        padding: invoicePadding,
        date: now,
      }),
      availableTokens: [...DOCUMENT_NUMBER_TOKENS],
    };
  }

  async updateCounterSettings(
    orgId: string,
    businessId: string,
    dto: UpdatePosCounterSettingsDto,
    user?: AuthenticatedUser,
  ) {
    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    const nextPrefix =
      dto.invoicePrefix !== undefined
        ? dto.invoicePrefix?.trim().toUpperCase() || null
        : undefined;
    let nextFormat =
      dto.invoiceFormat !== undefined
        ? dto.invoiceFormat?.trim() || null
        : undefined;

    if (dto.invoiceFormat !== undefined || dto.invoicePrefix !== undefined) {
      const current = await this.db.tenantQuery<{
        pos_invoice_prefix: string | null;
        pos_invoice_format: string | null;
      }>(
        orgId,
        `SELECT pos_invoice_prefix, pos_invoice_format
         FROM public.businesses
         WHERE organization_id = $1 AND id = $2 LIMIT 1;`,
        [orgId, businessId],
      );
      if (!current.rows[0]) {
        throw new NotFoundException(`Business '${businessId}' not found.`);
      }
      const effectivePrefix =
        nextPrefix !== undefined
          ? nextPrefix
          : (current.rows[0].pos_invoice_prefix ?? null);
      const effectiveFormat =
        nextFormat !== undefined
          ? nextFormat
          : (current.rows[0].pos_invoice_format ?? null);
      const templateError = getDocumentNumberTemplateError(
        effectiveFormat,
        effectivePrefix,
      );
      if (templateError) {
        throw new BadRequestException(templateError);
      }
      nextFormat = effectiveFormat;
    }

    if (dto.invoicePrefix !== undefined) {
      fields.push(`pos_invoice_prefix = $${idx++}`);
      params.push(nextPrefix ?? null);
    }
    if (dto.invoiceFormat !== undefined) {
      fields.push(`pos_invoice_format = $${idx++}`);
      params.push(nextFormat ?? null);
    }
    if (dto.invoicePadding !== undefined) {
      fields.push(`pos_invoice_padding = $${idx++}`);
      params.push(dto.invoicePadding);
    }
    if (dto.hotkeys !== undefined) {
      const sanitized: Record<string, string> = {};
      if (dto.hotkeys) {
        for (const [k, v] of Object.entries(dto.hotkeys)) {
          if (!(k in this.defaultHotkeys)) continue;
          if (typeof v !== 'string' || !v.trim()) continue;
          const normalized = PosCafeOpsService.normalizeHotkeyBinding(v);
          if (!normalized) {
            throw new BadRequestException(
              `Invalid hotkey binding "${v}" for ${k}. Use F1-F12, a single printable key, or modifiers like Ctrl+K.`,
            );
          }
          sanitized[k] = normalized;
        }
      }
      fields.push(`pos_hotkeys_jsonb = $${idx++}::jsonb`);
      params.push(JSON.stringify(sanitized));
    }
    if (fields.length > 0) {
      params.push(orgId, businessId);
      const upd = await this.db.tenantQuery(
        orgId,
        `UPDATE public.businesses SET ${fields.join(', ')}
         WHERE organization_id = $${idx++} AND id = $${idx};`,
        params,
      );
      if ((upd.rowCount ?? 0) === 0) {
        throw new NotFoundException(`Business '${businessId}' not found.`);
      }
      await this.audit.record({
        category: 'pos',
        action: 'pos.counter_settings.updated',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'business',
        resourceId: businessId,
        metadata: {
          invoicePrefix: dto.invoicePrefix ?? undefined,
          invoiceFormat: dto.invoiceFormat ?? undefined,
          invoicePadding: dto.invoicePadding ?? undefined,
        },
      });
    }
    return this.getCounterSettings(orgId, businessId);
  }
}
