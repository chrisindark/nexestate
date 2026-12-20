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
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceReporterType,
  MaintenanceStatus,
  MaintenanceTicket,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  CreateMaintenanceTicketDto,
  ListMaintenanceTicketsQueryDto,
  PostMaintenanceExpenseDto,
  UpdateMaintenanceTicketDto,
} from './dto/maintenance.dto.js';

const ALLOWED_TRANSITIONS: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  open: ['open', 'assigned', 'in_progress', 'resolved', 'closed', 'cancelled'],
  assigned: ['assigned', 'in_progress', 'resolved', 'open', 'cancelled'],
  in_progress: ['in_progress', 'resolved', 'assigned', 'cancelled'],
  resolved: ['resolved', 'closed', 'in_progress'],
  closed: ['closed'],
  cancelled: ['cancelled', 'open'],
};

interface TicketRow {
  id: string;
  organizationId: string;
  ticketNumber: string;
  title: string;
  description: string | null;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  propertyId: string | null;
  propertyName: string | null;
  spaceId: string | null;
  spaceLabel: string | null;
  lodgeRoomId: string | null;
  dormBedId: string | null;
  businessId: string | null;
  businessName: string | null;
  reportedByType: MaintenanceReporterType;
  reportedById: string | null;
  reportedByName: string | null;
  vendorName: string | null;
  vendorPhone: string | null;
  estimatedCostPaise: string | number;
  actualCostPaise: string | number;
  financeTransactionId: string | null;
  expensePostedAt: Date | string | null;
  markCleanOnResolve: boolean;
  resolutionNotes: string | null;
  assignedAt: Date | string | null;
  startedAt: Date | string | null;
  resolvedAt: Date | string | null;
  closedAt: Date | string | null;
  cancelledAt: Date | string | null;
  createdBy: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

function toIsoOrNull(val: Date | string | null): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private mapRow(row: TicketRow): MaintenanceTicket {
    return {
      id: row.id,
      organizationId: row.organizationId,
      ticketNumber: row.ticketNumber,
      title: row.title,
      description: row.description,
      category: row.category,
      priority: row.priority,
      status: row.status,
      propertyId: row.propertyId,
      propertyName: row.propertyName,
      spaceId: row.spaceId,
      spaceLabel: row.spaceLabel,
      lodgeRoomId: row.lodgeRoomId,
      dormBedId: row.dormBedId,
      businessId: row.businessId,
      businessName: row.businessName,
      reportedByType: row.reportedByType,
      reportedById: row.reportedById,
      reportedByName: row.reportedByName,
      vendorName: row.vendorName,
      vendorPhone: row.vendorPhone,
      estimatedCostPaise: Number(row.estimatedCostPaise ?? 0),
      actualCostPaise: Number(row.actualCostPaise ?? 0),
      financeTransactionId: row.financeTransactionId,
      expensePostedAt: toIsoOrNull(row.expensePostedAt),
      markCleanOnResolve: Boolean(row.markCleanOnResolve),
      resolutionNotes: row.resolutionNotes,
      assignedAt: toIsoOrNull(row.assignedAt),
      startedAt: toIsoOrNull(row.startedAt),
      resolvedAt: toIsoOrNull(row.resolvedAt),
      closedAt: toIsoOrNull(row.closedAt),
      cancelledAt: toIsoOrNull(row.cancelledAt),
      createdBy: row.createdBy,
      createdAt: toIsoOrNull(row.createdAt) ?? '',
      updatedAt: toIsoOrNull(row.updatedAt) ?? '',
    };
  }

  private readonly selectSql = `
    SELECT
      mt.id,
      mt.organization_id AS "organizationId",
      mt.ticket_number AS "ticketNumber",
      mt.title,
      mt.description,
      mt.category,
      mt.priority,
      mt.status,
      mt.property_id AS "propertyId",
      p.name AS "propertyName",
      mt.space_id AS "spaceId",
      sp.display_name AS "spaceLabel",
      mt.lodge_room_id AS "lodgeRoomId",
      mt.dorm_bed_id AS "dormBedId",
      mt.business_id AS "businessId",
      b.name AS "businessName",
      mt.reported_by_type AS "reportedByType",
      mt.reported_by_id AS "reportedById",
      mt.reported_by_name AS "reportedByName",
      mt.vendor_name AS "vendorName",
      mt.vendor_phone AS "vendorPhone",
      mt.estimated_cost_paise AS "estimatedCostPaise",
      mt.actual_cost_paise AS "actualCostPaise",
      mt.finance_transaction_id AS "financeTransactionId",
      mt.expense_posted_at AS "expensePostedAt",
      mt.mark_clean_on_resolve AS "markCleanOnResolve",
      mt.resolution_notes AS "resolutionNotes",
      mt.assigned_at AS "assignedAt",
      mt.started_at AS "startedAt",
      mt.resolved_at AS "resolvedAt",
      mt.closed_at AS "closedAt",
      mt.cancelled_at AS "cancelledAt",
      mt.created_by AS "createdBy",
      mt.created_at AS "createdAt",
      mt.updated_at AS "updatedAt"
    FROM public.maintenance_tickets mt
    LEFT JOIN public.properties p ON p.id = mt.property_id
    LEFT JOIN public.spaces sp ON sp.id = mt.space_id
    LEFT JOIN public.businesses b ON b.id = mt.business_id
  `;

  private makeTicketNumber(seq: number): string {
    const day = getTodayKolkata().replaceAll('-', '');
    return `MNT-${day}-${String(seq).padStart(4, '0')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  }

  async listTickets(
    orgId: string,
    query: ListMaintenanceTicketsQueryDto,
  ): Promise<MaintenanceTicket[]> {
    const conditions: string[] = ['mt.organization_id = $1'];
    const params: unknown[] = [orgId];
    let idx = 2;

    if (query.status) {
      conditions.push(`mt.status = $${idx++}`);
      params.push(query.status);
    }
    if (query.priority) {
      conditions.push(`mt.priority = $${idx++}`);
      params.push(query.priority);
    }
    if (query.category) {
      conditions.push(`mt.category = $${idx++}`);
      params.push(query.category);
    }
    if (query.propertyId) {
      conditions.push(`mt.property_id = $${idx++}`);
      params.push(query.propertyId);
    }
    if (query.spaceId) {
      conditions.push(`mt.space_id = $${idx++}`);
      params.push(query.spaceId);
    }
    if (query.search?.trim()) {
      conditions.push(
        `(mt.title ILIKE $${idx} OR mt.ticket_number ILIKE $${idx} OR COALESCE(mt.vendor_name, '') ILIKE $${idx})`,
      );
      params.push(`%${query.search.trim()}%`);
      idx++;
    }

    const res = await this.db.tenantQuery<TicketRow>(
      orgId,
      `${this.selectSql}
       WHERE ${conditions.join(' AND ')}
       ORDER BY
         CASE mt.priority
           WHEN 'urgent' THEN 0
           WHEN 'high' THEN 1
           WHEN 'medium' THEN 2
           ELSE 3
         END,
         mt.created_at DESC
       LIMIT 200;`,
      params,
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  async getById(orgId: string, id: string): Promise<MaintenanceTicket> {
    const res = await this.db.tenantQuery<TicketRow>(
      orgId,
      `${this.selectSql}
       WHERE mt.organization_id = $1 AND mt.id = $2
       LIMIT 1;`,
      [orgId, id],
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Maintenance ticket '${id}' not found.`);
    }
    return this.mapRow(res.rows[0]);
  }

  async createTicket(
    orgId: string,
    dto: CreateMaintenanceTicketDto,
    actorId?: string,
    reporter?: {
      type: MaintenanceReporterType;
      id: string;
      name: string;
    },
  ): Promise<MaintenanceTicket> {
    const id = `mnt-${crypto.randomUUID().slice(0, 12)}`;

    await this.db.tenantTransaction(orgId, async (client) => {
      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.maintenance_tickets WHERE organization_id = $1;`,
        [orgId],
      );
      const ticketNumber = this.makeTicketNumber(
        (countRes.rows[0]?.cnt ?? 0) + 1,
      );
      const initialStatus: MaintenanceStatus = dto.vendorName?.trim()
        ? 'assigned'
        : 'open';

      await client.query(
        `INSERT INTO public.maintenance_tickets (
           id, organization_id, ticket_number, title, description,
           category, priority, status,
           property_id, space_id, lodge_room_id, dorm_bed_id, business_id,
           reported_by_type, reported_by_id, reported_by_name,
           vendor_name, vendor_phone, estimated_cost_paise,
           mark_clean_on_resolve, assigned_at, created_by
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8,
           $9, $10, $11, $12, $13,
           $14, $15, $16,
           $17, $18, $19,
           $20, $21, $22
         );`,
        [
          id,
          orgId,
          ticketNumber,
          dto.title.trim(),
          dto.description?.trim() || null,
          dto.category ?? 'general',
          dto.priority ?? 'medium',
          initialStatus,
          dto.propertyId ?? null,
          dto.spaceId ?? null,
          dto.lodgeRoomId ?? null,
          dto.dormBedId ?? null,
          dto.businessId ?? null,
          reporter?.type ?? 'staff',
          reporter?.id ?? null,
          reporter?.name ?? null,
          dto.vendorName?.trim() || null,
          dto.vendorPhone?.trim() || null,
          dto.estimatedCostPaise ?? 0,
          Boolean(dto.markCleanOnResolve),
          initialStatus === 'assigned' ? new Date().toISOString() : null,
          actorId ?? null,
        ],
      );

      await this.audit.record({
        client,
        category: 'operations',
        action: 'maintenance.ticket_created',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'maintenance_ticket',
        resourceId: id,
        metadata: {
          ticketNumber,
          category: dto.category ?? 'general',
          priority: dto.priority ?? 'medium',
          reportedByType: reporter?.type ?? 'staff',
        },
      });
    });

    return this.getById(orgId, id);
  }

  async updateTicket(
    orgId: string,
    id: string,
    dto: UpdateMaintenanceTicketDto,
    actorId?: string,
  ): Promise<MaintenanceTicket> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const existingRes = await client.query<{
        id: string;
        status: MaintenanceStatus;
        lodge_room_id: string | null;
        dorm_bed_id: string | null;
        mark_clean_on_resolve: boolean;
      }>(
        `SELECT id, status, lodge_room_id, dorm_bed_id, mark_clean_on_resolve
         FROM public.maintenance_tickets
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundException(`Maintenance ticket '${id}' not found.`);
      }

      if (dto.status && dto.status !== existing.status) {
        const allowed = ALLOWED_TRANSITIONS[existing.status] ?? [];
        if (!allowed.includes(dto.status)) {
          throw new ConflictException(
            `Cannot transition maintenance ticket from '${existing.status}' to '${dto.status}'.`,
          );
        }
      }

      const fields: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      if (dto.title !== undefined) {
        fields.push(`title = $${idx++}`);
        values.push(dto.title.trim());
      }
      if (dto.description !== undefined) {
        fields.push(`description = $${idx++}`);
        values.push(dto.description?.trim() || null);
      }
      if (dto.category !== undefined) {
        fields.push(`category = $${idx++}`);
        values.push(dto.category);
      }
      if (dto.priority !== undefined) {
        fields.push(`priority = $${idx++}`);
        values.push(dto.priority);
      }
      if (dto.vendorName !== undefined) {
        fields.push(`vendor_name = $${idx++}`);
        values.push(dto.vendorName?.trim() || null);
      }
      if (dto.vendorPhone !== undefined) {
        fields.push(`vendor_phone = $${idx++}`);
        values.push(dto.vendorPhone?.trim() || null);
      }
      if (dto.estimatedCostPaise !== undefined) {
        fields.push(`estimated_cost_paise = $${idx++}`);
        values.push(dto.estimatedCostPaise);
      }
      if (dto.actualCostPaise !== undefined) {
        fields.push(`actual_cost_paise = $${idx++}`);
        values.push(dto.actualCostPaise);
      }
      if (dto.markCleanOnResolve !== undefined) {
        fields.push(`mark_clean_on_resolve = $${idx++}`);
        values.push(dto.markCleanOnResolve);
      }
      if (dto.resolutionNotes !== undefined) {
        fields.push(`resolution_notes = $${idx++}`);
        values.push(dto.resolutionNotes?.trim() || null);
      }
      if (dto.status !== undefined) {
        fields.push(`status = $${idx++}`);
        values.push(dto.status);
        if (dto.status === 'assigned') {
          fields.push('assigned_at = COALESCE(assigned_at, CURRENT_TIMESTAMP)');
        } else if (dto.status === 'in_progress') {
          fields.push('started_at = COALESCE(started_at, CURRENT_TIMESTAMP)');
        } else if (dto.status === 'resolved') {
          fields.push('resolved_at = CURRENT_TIMESTAMP');
        } else if (dto.status === 'closed') {
          fields.push('closed_at = CURRENT_TIMESTAMP');
        } else if (dto.status === 'cancelled') {
          fields.push('cancelled_at = CURRENT_TIMESTAMP');
        }
      }

      if (fields.length > 0) {
        fields.push('updated_at = CURRENT_TIMESTAMP');
        values.push(orgId, id);
        await client.query(
          `UPDATE public.maintenance_tickets
           SET ${fields.join(', ')}
           WHERE organization_id = $${idx++} AND id = $${idx};`,
          values,
        );
      }

      const shouldMarkClean =
        (dto.status === 'resolved' || dto.status === 'closed') &&
        (dto.markCleanOnResolve ?? existing.mark_clean_on_resolve);

      if (shouldMarkClean && existing.lodge_room_id) {
        await client.query(
          `UPDATE public.lodge_rooms
           SET housekeeping_status = 'clean', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, existing.lodge_room_id],
        );
      }
      if (shouldMarkClean && existing.dorm_bed_id) {
        await client.query(
          `UPDATE public.dorm_beds
           SET housekeeping_status = 'clean', updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND id = $2;`,
          [orgId, existing.dorm_bed_id],
        );
      }

      await this.audit.record({
        client,
        category: 'operations',
        action: 'maintenance.ticket_updated',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'maintenance_ticket',
        resourceId: id,
        metadata: {
          status: dto.status ?? existing.status,
          markClean: shouldMarkClean,
        },
      });
    });

    return this.getById(orgId, id);
  }

  async postExpenseToFinance(
    orgId: string,
    id: string,
    dto: PostMaintenanceExpenseDto,
    actorId?: string,
  ): Promise<MaintenanceTicket> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const ticketRes = await client.query<{
        id: string;
        ticket_number: string;
        title: string;
        property_id: string | null;
        business_id: string | null;
        vendor_name: string | null;
        actual_cost_paise: string | number;
        finance_transaction_id: string | null;
      }>(
        `SELECT id, ticket_number, title, property_id, business_id,
                vendor_name, actual_cost_paise, finance_transaction_id
         FROM public.maintenance_tickets
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
        [orgId, id],
      );
      const ticket = ticketRes.rows[0];
      if (!ticket) {
        throw new NotFoundException(`Maintenance ticket '${id}' not found.`);
      }
      if (ticket.finance_transaction_id) {
        throw new ConflictException(
          'Repair expense has already been posted to Finance for this ticket.',
        );
      }

      const amountPaise = dto.amountPaise ?? Number(ticket.actual_cost_paise);
      if (!amountPaise || amountPaise <= 0) {
        throw new BadRequestException(
          'Provide a positive amountPaise (or set actualCostPaise on the ticket) before posting to Finance.',
        );
      }

      const accRes = await client.query<{ id: string }>(
        `SELECT id FROM public.finance_accounts
         WHERE organization_id = $1 AND id = $2 AND status = 'active'
         LIMIT 1;`,
        [orgId, dto.financeAccountId],
      );
      if (!accRes.rows[0]) {
        throw new BadRequestException(
          `Finance account '${dto.financeAccountId}' is invalid or archived.`,
        );
      }

      await client.query(
        `INSERT INTO public.finance_categories (id, organization_id, name, kind, is_system)
         VALUES ($1, $2, 'Maintenance & Repairs', 'expense', TRUE)
         ON CONFLICT (organization_id, kind, name) DO NOTHING;`,
        [`fcat-${crypto.randomUUID().slice(0, 12)}`, orgId],
      );
      const catRes = await client.query<{ id: string }>(
        `SELECT id FROM public.finance_categories
         WHERE organization_id = $1 AND kind = 'expense' AND name = 'Maintenance & Repairs'
         LIMIT 1;`,
        [orgId],
      );
      const categoryId = catRes.rows[0]?.id;

      const txDate = dto.transactionDate ?? getTodayKolkata();
      const finCountRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.finance_transactions WHERE organization_id = $1;`,
        [orgId],
      );
      const finSeq = (finCountRes.rows[0]?.cnt ?? 0) + 1;
      const txNumber = `FIN-${txDate.replaceAll('-', '')}-${String(finSeq).padStart(4, '0')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const txId = `fin-${crypto.randomUUID().slice(0, 12)}`;

      await client.query(
        `INSERT INTO public.finance_transactions (
           id, organization_id, transaction_number, transaction_date,
           transaction_type, account_id, category_id, amount_paise,
           payment_method, counterparty, reference_number,
           property_id, business_id, source_type, source_id,
           status, recorded_by, notes
         ) VALUES (
           $1, $2, $3, $4,
           'expense', $5, $6, $7,
           $8, $9, $10,
           $11, $12, 'maintenance_ticket', $13,
           'posted', $14, $15
         );`,
        [
          txId,
          orgId,
          txNumber,
          txDate,
          dto.financeAccountId,
          categoryId,
          amountPaise,
          dto.paymentMethod ?? 'UPI',
          ticket.vendor_name ?? 'Maintenance Vendor',
          dto.referenceNumber?.trim() || ticket.ticket_number,
          ticket.property_id,
          ticket.business_id,
          ticket.id,
          actorId ?? null,
          dto.notes?.trim() || `Maintenance: ${ticket.title}`,
        ],
      );

      await client.query(
        `UPDATE public.maintenance_tickets
         SET actual_cost_paise = $1,
             finance_transaction_id = $2,
             expense_posted_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4;`,
        [amountPaise, txId, orgId, id],
      );

      await this.audit.record({
        client,
        category: 'operations',
        action: 'maintenance.expense_posted',
        organizationId: orgId,
        actorUserId: actorId ?? null,
        resourceType: 'maintenance_ticket',
        resourceId: id,
        metadata: {
          financeTransactionId: txId,
          amountPaise,
          financeAccountId: dto.financeAccountId,
        },
      });
    });

    return this.getById(orgId, id);
  }
}
