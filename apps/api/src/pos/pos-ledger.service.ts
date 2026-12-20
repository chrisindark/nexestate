import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getTodayKolkata, parseYmd, toYmdString } from '../common/date.util.js';
import type {
  OrderPaymentStatus,
  PaymentState,
  PosCustomer,
  PosCustomerLedgerResponse,
  PosCustomerPayment,
  PosHeldOrder,
  PosHeldOrderItem,
  PosPaymentAllocation,
  SalesOrder,
  SalesOrderPayment,
  SalesReturn,
  SalesReturnItem,
  SplitTenderMethod,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import {
  CreateHeldOrderDto,
  CreatePosCustomerDto,
  CreateSalesReturnDto,
  RecordCustomerPaymentDto,
  UpdatePaymentStateDto,
  UpdatePosCustomerDto,
} from './dto/payments-redesign.dto.js';
import {
  allocateDocumentNumberInTx,
  computeRoundOffPaise,
} from './gst-invoice.util.js';
import {
  PosCashiersService,
  type VerifiedCashierActor,
} from './pos-cashiers.service.js';
import {
  postPosFinanceTxInTx,
  syncCustomerAdvanceBalanceInTx,
  syncCustomerCreditBalanceInTx,
} from './pos-finance.util.js';

function shortId(prefix: string, hexLength: number): string {
  return `${prefix}${randomUUID().replace(/-/g, '').slice(0, hexLength)}`;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

interface CustomerRow {
  id: string;
  organization_id: string;
  business_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  tax_state_name?: string | null;
  address: string | null;
  credit_limit_paise: string | number | null;
  outstanding_credit_paise: string | number;
  advance_balance_paise: string | number;
  notes: string | null;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

interface HeldOrderRow {
  id: string;
  business_id: string;
  organization_id: string;
  cashier_id: string | null;
  cashier_name: string | null;
  customer_id: string | null;
  customer_name?: string | null;
  hold_label: string | null;
  items_json: PosHeldOrderItem[] | string;
  discount_paise: string | number;
  tax_paise: string | number;
  customer_notes: string | null;
  status: 'HELD' | 'RESUMED' | 'CANCELLED';
  resumed_order_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface CustomerPaymentRow {
  id: string;
  organization_id: string;
  business_id: string;
  customer_id: string;
  receipt_number: string;
  document_type: 'ADVANCE_RECEIPT';
  terminal_prefix: string;
  payment_date: string | Date;
  amount_paise: string | number;
  allocated_paise: string | number;
  unallocated_paise: string | number;
  payment_method: PosCustomerPayment['paymentMethod'];
  payment_state: PaymentState;
  external_reference: string | null;
  finance_account_id: string | null;
  finance_transaction_id: string | null;
  cashier_id: string | null;
  cashier_name: string | null;
  status: 'POSTED' | 'REVERSED';
  captured_at: Date | string | null;
  failed_reason: string | null;
  notes: string | null;
  created_at: Date | string;
}

function mapCustomer(row: CustomerRow): PosCustomer {
  return {
    id: row.id,
    organizationId: row.organization_id,
    businessId: row.business_id,
    name: row.name,
    phone: row.phone ?? null,
    email: row.email ?? null,
    gstin: row.gstin ?? null,
    taxStateName: row.tax_state_name ?? null,
    address: row.address ?? null,
    creditLimitPaise:
      row.credit_limit_paise !== null && row.credit_limit_paise !== undefined
        ? Number(row.credit_limit_paise)
        : null,
    outstandingCreditPaise: Number(row.outstanding_credit_paise ?? 0),
    advanceBalancePaise: Number(row.advance_balance_paise ?? 0),
    notes: row.notes ?? null,
    isActive: row.is_active,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapHeldOrder(row: HeldOrderRow): PosHeldOrder {
  const items = Array.isArray(row.items_json)
    ? row.items_json
    : (JSON.parse(row.items_json || '[]') as PosHeldOrderItem[]);
  return {
    id: row.id,
    businessId: row.business_id,
    organizationId: row.organization_id,
    cashierId: row.cashier_id ?? null,
    cashierName: row.cashier_name ?? null,
    customerId: row.customer_id ?? null,
    customerName: row.customer_name ?? null,
    holdLabel: row.hold_label ?? null,
    items,
    discountPaise: Number(row.discount_paise ?? 0),
    taxPaise: Number(row.tax_paise ?? 0),
    customerNotes: row.customer_notes ?? null,
    status: row.status,
    resumedOrderId: row.resumed_order_id ?? null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapCustomerPayment(
  row: CustomerPaymentRow,
  allocations?: PosPaymentAllocation[],
): PosCustomerPayment {
  return {
    id: row.id,
    organizationId: row.organization_id,
    businessId: row.business_id,
    customerId: row.customer_id,
    receiptNumber: row.receipt_number,
    documentType: row.document_type,
    terminalPrefix: row.terminal_prefix,
    paymentDate: toYmdString(row.payment_date) ?? getTodayKolkata(),
    amountPaise: Number(row.amount_paise),
    allocatedPaise: Number(row.allocated_paise ?? 0),
    unallocatedPaise: Number(row.unallocated_paise ?? 0),
    paymentMethod: row.payment_method,
    paymentState: row.payment_state,
    externalReference: row.external_reference ?? null,
    financeAccountId: row.finance_account_id ?? null,
    financeTransactionId: row.finance_transaction_id ?? null,
    cashierId: row.cashier_id ?? null,
    cashierName: row.cashier_name ?? null,
    status: row.status,
    capturedAt: row.captured_at ? toIsoString(row.captured_at) : null,
    failedReason: row.failed_reason ?? null,
    notes: row.notes ?? null,
    createdAt: toIsoString(row.created_at),
    allocations,
  };
}

export function deriveOrderPaymentStatus(params: {
  orderStatus: 'COMPLETED' | 'VOIDED';
  totalPaise: number;
  paidPaise: number;
  amountDuePaise: number;
  returnedPaise: number;
}): OrderPaymentStatus {
  if (params.orderStatus === 'VOIDED') return 'VOIDED';
  if (params.totalPaise > 0 && params.returnedPaise >= params.totalPaise) {
    return 'REFUNDED';
  }
  if (params.amountDuePaise <= 0) return 'PAID';
  if (params.paidPaise > 0) return 'PARTIALLY_PAID';
  return 'UNPAID';
}

@Injectable()
export class PosLedgerService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cashiers: PosCashiersService,
    private readonly audit: AuditService,
  ) {}

  // =========================================================================
  // Held / Parked Orders
  // =========================================================================

  async listHeldOrders(
    orgId: string,
    businessId: string,
  ): Promise<PosHeldOrder[]> {
    const res = await this.db.tenantQuery<HeldOrderRow>(
      orgId,
      `SELECT h.*, c.name AS customer_name
       FROM pos_held_orders h
       LEFT JOIN pos_customers c ON c.id = h.customer_id
       WHERE h.organization_id = $1 AND h.business_id = $2 AND h.status = 'HELD'
       ORDER BY h.created_at DESC`,
      [orgId, businessId],
    );
    return res.rows.map(mapHeldOrder);
  }

  async createHeldOrder(
    orgId: string,
    businessId: string,
    dto: CreateHeldOrderDto,
    cashierToken?: string,
    user?: AuthenticatedUser,
  ): Promise<PosHeldOrder> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const bizRes = await client.query<{ id: string }>(
        `SELECT id FROM businesses WHERE organization_id = $1 AND id = $2`,
        [orgId, businessId],
      );
      if (!bizRes.rows[0]) {
        throw new NotFoundException(`Business '${businessId}' not found`);
      }

      const cashierCtx = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        cashierToken,
        false,
      );

      if (dto.customerId) {
        const custRes = await client.query<{ id: string }>(
          `SELECT id FROM pos_customers
           WHERE organization_id = $1 AND business_id = $2 AND id = $3`,
          [orgId, businessId, dto.customerId],
        );
        if (!custRes.rows[0]) {
          throw new BadRequestException('Selected customer was not found.');
        }
      }

      const id = shortId('hold-', 31);
      const res = await client.query<HeldOrderRow>(
        `INSERT INTO pos_held_orders (
           id, organization_id, business_id, cashier_id, cashier_name,
           customer_id, hold_label, items_json, discount_paise, tax_paise, customer_notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11)
         RETURNING *`,
        [
          id,
          orgId,
          businessId,
          cashierCtx.cashier?.cashierId ?? null,
          cashierCtx.cashier?.displayName ?? null,
          dto.customerId ?? null,
          dto.holdLabel?.trim() || null,
          JSON.stringify(dto.items),
          dto.discountPaise ?? 0,
          dto.taxPaise ?? 0,
          dto.customerNotes?.trim() || null,
        ],
      );

      const mapped = mapHeldOrder(res.rows[0]);
      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.order.held',
        organizationId: orgId,
        user,
        resourceType: 'pos_held_order',
        resourceId: mapped.id,
        metadata: {
          businessId,
          holdLabel: mapped.holdLabel,
          itemCount: mapped.items.length,
          cashierId: cashierCtx.cashier?.cashierId ?? null,
        },
      });
      return mapped;
    });
  }

  async resumeHeldOrder(
    orgId: string,
    businessId: string,
    holdId: string,
  ): Promise<PosHeldOrder> {
    const res = await this.db.tenantQuery<HeldOrderRow>(
      orgId,
      `SELECT h.*, c.name AS customer_name
       FROM pos_held_orders h
       LEFT JOIN pos_customers c ON c.id = h.customer_id
       WHERE h.organization_id = $1 AND h.business_id = $2 AND h.id = $3 AND h.status = 'HELD'`,
      [orgId, businessId, holdId],
    );
    if (!res.rows[0]) {
      throw new NotFoundException('Held bill not found or already resumed.');
    }
    return mapHeldOrder(res.rows[0]);
  }

  async cancelHeldOrder(
    orgId: string,
    businessId: string,
    holdId: string,
    user?: AuthenticatedUser,
  ): Promise<PosHeldOrder> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const res = await client.query<HeldOrderRow>(
        `UPDATE pos_held_orders
         SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 AND status = 'HELD'
         RETURNING *`,
        [orgId, businessId, holdId],
      );
      if (!res.rows[0]) {
        throw new NotFoundException('Held bill not found or already closed.');
      }
      const mapped = mapHeldOrder(res.rows[0]);
      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.held_order.cancelled',
        organizationId: orgId,
        user,
        resourceType: 'pos_held_order',
        resourceId: mapped.id,
        metadata: { businessId, holdLabel: mapped.holdLabel },
      });
      return mapped;
    });
  }

  // =========================================================================
  // Customers (Advances & Credit Ledger)
  // =========================================================================

  async listCustomers(
    orgId: string,
    businessId: string,
    search?: string,
  ): Promise<PosCustomer[]> {
    const params: unknown[] = [orgId, businessId];
    let filterSql = '';
    if (search?.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      filterSql = ` AND (LOWER(name) LIKE $3 OR COALESCE(phone, '') LIKE $3)`;
    }
    const res = await this.db.tenantQuery<CustomerRow>(
      orgId,
      `SELECT * FROM pos_customers
       WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE${filterSql}
       ORDER BY (outstanding_credit_paise > 0 OR advance_balance_paise > 0) DESC, LOWER(name) ASC`,
      params,
    );
    return res.rows.map(mapCustomer);
  }

  async createCustomer(
    orgId: string,
    businessId: string,
    dto: CreatePosCustomerDto,
    user?: AuthenticatedUser,
  ): Promise<PosCustomer> {
    try {
      return await this.db.tenantTransaction(orgId, async (client) => {
        const bizRes = await client.query<{ id: string }>(
          `SELECT id FROM businesses WHERE organization_id = $1 AND id = $2`,
          [orgId, businessId],
        );
        if (!bizRes.rows[0]) {
          throw new NotFoundException(`Business '${businessId}' not found`);
        }
        const id = shortId('cust-', 31);
        const res = await client.query<CustomerRow>(
          `INSERT INTO pos_customers (
             id, organization_id, business_id, name, phone, email, gstin, tax_state_name, address,
             credit_limit_paise, notes
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING *`,
          [
            id,
            orgId,
            businessId,
            dto.name.trim(),
            dto.phone?.trim() || null,
            dto.email?.trim() || null,
            dto.gstin?.trim().toUpperCase() || null,
            dto.taxStateName?.trim() || null,
            dto.address?.trim() || null,
            dto.creditLimitPaise ?? null,
            dto.notes?.trim() || null,
          ],
        );
        const customer = mapCustomer(res.rows[0]);
        await this.audit.record({
          client,
          category: 'pos',
          action: 'pos.customer.created',
          organizationId: orgId,
          user,
          resourceType: 'pos_customer',
          resourceId: customer.id,
          metadata: { businessId, name: customer.name },
        });
        return customer;
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException(
          'Another customer on this shop already uses that phone number.',
        );
      }
      throw err;
    }
  }

  async updateCustomer(
    orgId: string,
    businessId: string,
    customerId: string,
    dto: UpdatePosCustomerDto,
    user?: AuthenticatedUser,
  ): Promise<PosCustomer> {
    try {
      return await this.db.tenantTransaction(orgId, async (client) => {
        const curRes = await client.query<CustomerRow>(
          `SELECT * FROM pos_customers
           WHERE organization_id = $1 AND business_id = $2 AND id = $3 FOR UPDATE`,
          [orgId, businessId, customerId],
        );
        const cur = curRes.rows[0];
        if (!cur) {
          throw new NotFoundException(`Customer '${customerId}' not found`);
        }

        const res = await client.query<CustomerRow>(
          `UPDATE pos_customers
           SET name = $1,
               phone = $2,
               email = $3,
               gstin = $4,
               tax_state_name = $5,
               address = $6,
               credit_limit_paise = $7,
               notes = $8,
               is_active = $9,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $10 AND id = $11
           RETURNING *`,
          [
            dto.name?.trim() ?? cur.name,
            dto.phone !== undefined ? dto.phone.trim() || null : cur.phone,
            dto.email !== undefined ? dto.email.trim() || null : cur.email,
            dto.gstin !== undefined
              ? dto.gstin.trim().toUpperCase() || null
              : cur.gstin,
            dto.taxStateName !== undefined
              ? dto.taxStateName.trim() || null
              : (cur.tax_state_name ?? null),
            dto.address !== undefined
              ? dto.address.trim() || null
              : cur.address,
            dto.creditLimitPaise !== undefined
              ? dto.creditLimitPaise
              : cur.credit_limit_paise,
            dto.notes !== undefined ? dto.notes.trim() || null : cur.notes,
            dto.isActive !== undefined ? dto.isActive : cur.is_active,
            orgId,
            customerId,
          ],
        );
        const updated = mapCustomer(res.rows[0]);
        await this.audit.record({
          client,
          category: 'pos',
          action: 'pos.customer.updated',
          organizationId: orgId,
          user,
          resourceType: 'pos_customer',
          resourceId: updated.id,
          metadata: {
            businessId,
            name: updated.name,
            isActive: updated.isActive,
          },
        });
        return updated;
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException(
          'Another customer on this shop already uses that phone number.',
        );
      }
      throw err;
    }
  }

  async getCustomerLedger(
    orgId: string,
    businessId: string,
    customerId: string,
  ): Promise<PosCustomerLedgerResponse> {
    const custRes = await this.db.tenantQuery<CustomerRow>(
      orgId,
      `SELECT * FROM pos_customers WHERE organization_id = $1 AND business_id = $2 AND id = $3`,
      [orgId, businessId, customerId],
    );
    if (!custRes.rows[0]) {
      throw new NotFoundException(`Customer '${customerId}' not found`);
    }

    const openRes = await this.db.tenantQuery<Record<string, unknown>>(
      orgId,
      `SELECT id, business_id, organization_id, order_number, invoice_number, document_type,
              terminal_prefix, subtotal_paise, tax_paise, discount_paise, round_off_paise,
              total_paise, paid_paise, amount_due_paise, returned_paise, payment_status,
              payment_method, status, customer_id, customer_notes, created_at
       FROM sales_orders
       WHERE organization_id = $1 AND business_id = $2 AND customer_id = $3
         AND status = 'COMPLETED' AND payment_status IN ('UNPAID', 'PARTIALLY_PAID')
         AND document_type <> 'ESTIMATE'
       ORDER BY created_at ASC`,
      [orgId, businessId, customerId],
    );

    const payRes = await this.db.tenantQuery<CustomerPaymentRow>(
      orgId,
      `SELECT * FROM pos_customer_payments
       WHERE organization_id = $1 AND business_id = $2 AND customer_id = $3
       ORDER BY created_at DESC LIMIT 100`,
      [orgId, businessId, customerId],
    );

    const paymentIds = payRes.rows.map((r) => r.id);
    const allocMap = new Map<string, PosPaymentAllocation[]>();
    if (paymentIds.length > 0) {
      const allocRes = await this.db.tenantQuery<{
        id: string;
        customer_payment_id: string;
        sales_order_id: string;
        order_number: string;
        invoice_number: string | null;
        amount_paise: string | number;
        status: 'ACTIVE' | 'REVERSED';
        created_at: Date | string;
      }>(
        orgId,
        `SELECT a.id, a.customer_payment_id, a.sales_order_id, so.order_number,
                so.invoice_number, a.amount_paise, a.status, a.created_at
         FROM pos_payment_allocations a
         JOIN sales_orders so ON so.id = a.sales_order_id
         WHERE a.organization_id = $1 AND a.customer_payment_id = ANY($2::text[])
         ORDER BY a.created_at ASC`,
        [orgId, paymentIds],
      );
      for (const a of allocRes.rows) {
        const list = allocMap.get(a.customer_payment_id) ?? [];
        list.push({
          id: a.id,
          customerPaymentId: a.customer_payment_id,
          salesOrderId: a.sales_order_id,
          orderNumber: a.order_number,
          invoiceNumber: a.invoice_number ?? null,
          amountPaise: Number(a.amount_paise),
          status: a.status,
          createdAt: toIsoString(a.created_at),
        });
        allocMap.set(a.customer_payment_id, list);
      }
    }

    const openOrders: SalesOrder[] = openRes.rows.map((r) => ({
      id: String(r.id),
      businessId: String(r.business_id),
      organizationId: String(r.organization_id),
      orderNumber: String(r.order_number),
      invoiceNumber: (r.invoice_number as string | null) ?? null,
      documentType:
        (r.document_type as SalesOrder['documentType']) ?? 'TAX_INVOICE',
      terminalPrefix: (r.terminal_prefix as string | null) ?? 'ONLINE',
      subtotalPaise: Number(r.subtotal_paise),
      taxPaise: Number(r.tax_paise),
      discountPaise: Number(r.discount_paise),
      roundOffPaise: Number(r.round_off_paise ?? 0),
      totalPaise: Number(r.total_paise),
      paidPaise: Number(r.paid_paise ?? 0),
      amountDuePaise: Number(r.amount_due_paise ?? 0),
      returnedPaise: Number(r.returned_paise ?? 0),
      paymentStatus: (r.payment_status as OrderPaymentStatus) ?? 'UNPAID',
      paymentMethod:
        (r.payment_method as SalesOrder['paymentMethod']) ?? 'CREDIT',
      status: (r.status as 'COMPLETED' | 'VOIDED') ?? 'COMPLETED',
      customerId: (r.customer_id as string | null) ?? null,
      customerNotes: (r.customer_notes as string | null) ?? undefined,
      createdAt: toIsoString(r.created_at as Date | string),
      items: [],
    }));

    return {
      customer: mapCustomer(custRes.rows[0]),
      openOrders,
      payments: payRes.rows.map((p) =>
        mapCustomerPayment(p, allocMap.get(p.id) ?? []),
      ),
    };
  }

  /**
   * Record either an unallocated customer advance deposit OR a lump-sum
   * credit settlement allocated across multiple open POS invoices.
   */
  async recordCustomerPayment(
    orgId: string,
    businessId: string,
    customerId: string,
    dto: RecordCustomerPaymentDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<PosCustomerLedgerResponse> {
    const paymentDate = dto.paymentDate?.trim() || getTodayKolkata();
    parseYmd(paymentDate);
    const paymentState: PaymentState = dto.paymentState ?? 'CAPTURED';

    await this.db.tenantTransaction(orgId, async (client) => {
      const custRes = await client.query<
        CustomerRow & { business_name: string }
      >(
        `SELECT c.*, b.name AS business_name
         FROM pos_customers c
         JOIN businesses b ON b.id = c.business_id
         WHERE c.organization_id = $1 AND c.business_id = $2 AND c.id = $3
         FOR UPDATE`,
        [orgId, businessId, customerId],
      );
      const customer = custRes.rows[0];
      if (!customer) {
        throw new NotFoundException(`Customer '${customerId}' not found`);
      }

      const cashierCtx = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        options?.cashierToken,
        true,
      );

      const now = new Date();
      const seq = await allocateDocumentNumberInTx(
        client,
        orgId,
        businessId,
        'ADVANCE_RECEIPT',
        now,
        dto.terminalPrefix,
      );
      const paymentId = shortId('cpay-', 31);

      let financeTxId: string | null = null;
      if (paymentState === 'CAPTURED') {
        financeTxId = await postPosFinanceTxInTx(client, orgId, {
          transactionType: 'income',
          categoryKind: 'income',
          preferredCategoryNames: ['Retail & Cafe Sales', 'Other Income'],
          amountPaise: dto.amountPaise,
          paymentMethod: dto.paymentMethod,
          counterparty: customer.name,
          referenceNumber: seq.number,
          businessId,
          sourceType: 'pos_customer_payment',
          sourceId: paymentId,
          financeAccountId: dto.financeAccountId,
          actorId,
          transactionDate: paymentDate,
          notes: `POS customer collection ${seq.number} (${customer.name})`,
        });
      }

      await client.query(
        `INSERT INTO pos_customer_payments (
           id, organization_id, business_id, customer_id, receipt_number,
           document_type, terminal_prefix, payment_date, amount_paise,
           allocated_paise, unallocated_paise, payment_method, payment_state,
           external_reference, finance_account_id, finance_transaction_id,
           cashier_id, cashier_name, status, captured_at, notes
         ) VALUES (
           $1, $2, $3, $4, $5,
           'ADVANCE_RECEIPT', $6, $7, $8,
           0, $8, $9, $10,
           $11, $12, $13,
           $14, $15, 'POSTED', $16, $17
         )`,
        [
          paymentId,
          orgId,
          businessId,
          customerId,
          seq.number,
          seq.terminalPrefix,
          paymentDate,
          dto.amountPaise,
          dto.paymentMethod,
          paymentState,
          dto.externalReference?.trim() || null,
          dto.financeAccountId?.trim() || null,
          financeTxId,
          cashierCtx.cashier?.cashierId ?? null,
          cashierCtx.cashier?.displayName ?? null,
          paymentState === 'CAPTURED' ? now.toISOString() : null,
          dto.notes?.trim() || null,
        ],
      );

      let remainingToAllocate = dto.amountPaise;
      let totalAllocated = 0;

      if (paymentState === 'CAPTURED') {
        const allocationsToApply: Array<{
          salesOrderId: string;
          amountPaise: number;
        }> = [];

        if (dto.allocations && dto.allocations.length > 0) {
          const requestedSum = dto.allocations.reduce(
            (s, a) => s + a.amountPaise,
            0,
          );
          if (requestedSum > dto.amountPaise) {
            throw new BadRequestException(
              'Allocated invoice total exceeds customer payment amount.',
            );
          }
          allocationsToApply.push(...dto.allocations);
        } else if (dto.autoAllocateOldest) {
          const openRes = await client.query<{
            id: string;
            amount_due_paise: string | number;
          }>(
            `SELECT id, amount_due_paise
             FROM sales_orders
             WHERE organization_id = $1 AND business_id = $2 AND customer_id = $3
               AND status = 'COMPLETED' AND payment_status IN ('UNPAID', 'PARTIALLY_PAID')
               AND document_type <> 'ESTIMATE'
             ORDER BY created_at ASC, id ASC
             FOR UPDATE`,
            [orgId, businessId, customerId],
          );
          for (const openOrder of openRes.rows) {
            if (remainingToAllocate <= 0) break;
            const due = Number(openOrder.amount_due_paise);
            if (due <= 0) continue;
            const take = Math.min(remainingToAllocate, due);
            allocationsToApply.push({
              salesOrderId: openOrder.id,
              amountPaise: take,
            });
            remainingToAllocate -= take;
          }
        }

        for (const alloc of allocationsToApply) {
          const ordRes = await client.query<{
            id: string;
            total_paise: string | number;
            paid_paise: string | number;
            amount_due_paise: string | number;
            returned_paise: string | number;
            document_type: string | null;
            status: 'COMPLETED' | 'VOIDED';
          }>(
            `SELECT id, total_paise, paid_paise, amount_due_paise, returned_paise, document_type, status
             FROM sales_orders
             WHERE organization_id = $1 AND business_id = $2 AND id = $3
             FOR UPDATE`,
            [orgId, businessId, alloc.salesOrderId],
          );
          const ord = ordRes.rows[0];
          if (!ord || ord.status === 'VOIDED') {
            throw new BadRequestException(
              `Order '${alloc.salesOrderId}' is missing or voided.`,
            );
          }
          if (ord.document_type === 'ESTIMATE') {
            throw new BadRequestException(
              `Order '${alloc.salesOrderId}' is an estimate and cannot receive settlement allocations.`,
            );
          }
          const openDue = Number(ord.amount_due_paise);
          if (alloc.amountPaise > openDue) {
            throw new BadRequestException(
              `Allocation exceeds open balance due (${openDue} paise) on invoice ${alloc.salesOrderId}.`,
            );
          }

          await client.query(
            `INSERT INTO pos_payment_allocations (
               id, organization_id, business_id, customer_payment_id,
               sales_order_id, amount_paise, status, created_by
             ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7)`,
            [
              shortId('calloc-', 29),
              orgId,
              businessId,
              paymentId,
              ord.id,
              alloc.amountPaise,
              actorId ?? null,
            ],
          );

          const nextPaid = Number(ord.paid_paise) + alloc.amountPaise;
          const nextDue = openDue - alloc.amountPaise;
          const nextStatus = deriveOrderPaymentStatus({
            orderStatus: ord.status,
            totalPaise: Number(ord.total_paise),
            paidPaise: nextPaid,
            amountDuePaise: nextDue,
            returnedPaise: Number(ord.returned_paise ?? 0),
          });

          await client.query(
            `UPDATE sales_orders
             SET paid_paise = $1,
                 amount_due_paise = $2,
                 payment_status = $3
             WHERE organization_id = $4 AND id = $5`,
            [nextPaid, nextDue, nextStatus, orgId, ord.id],
          );
          totalAllocated += alloc.amountPaise;
        }

        const unallocated = dto.amountPaise - totalAllocated;
        await client.query(
          `UPDATE pos_customer_payments
           SET allocated_paise = $1,
               unallocated_paise = $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4`,
          [totalAllocated, unallocated, orgId, paymentId],
        );

        await syncCustomerCreditBalanceInTx(client, orgId, customerId);
        await syncCustomerAdvanceBalanceInTx(client, orgId, customerId);
      }

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.customer_payment.recorded',
        organizationId: orgId,
        user: options?.user,
        actorUserId: actorId,
        resourceType: 'pos_customer_payment',
        resourceId: paymentId,
        metadata: {
          businessId,
          customerId,
          receiptNumber: seq.number,
          amountPaise: dto.amountPaise,
          allocatedPaise: totalAllocated,
          unallocatedPaise: dto.amountPaise - totalAllocated,
          paymentMethod: dto.paymentMethod,
          paymentState,
        },
      });
    });

    return this.getCustomerLedger(orgId, businessId, customerId);
  }

  /**
   * Transition a PENDING customer advance/settlement receipt to CAPTURED or
   * FAILED. Capturing posts the Finance income leg and activates the amount
   * as unallocated advance balance (allocations chosen at record time only
   * apply when recorded directly as CAPTURED).
   */
  async updateCustomerPaymentState(
    orgId: string,
    businessId: string,
    customerId: string,
    paymentId: string,
    dto: UpdatePaymentStateDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<PosCustomerPayment> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const payRes = await client.query<
        CustomerPaymentRow & { customer_name: string }
      >(
        `SELECT p.*, c.name AS customer_name
         FROM pos_customer_payments p
         JOIN pos_customers c ON c.id = p.customer_id
         WHERE p.organization_id = $1 AND p.business_id = $2 AND p.customer_id = $3 AND p.id = $4
         FOR UPDATE`,
        [orgId, businessId, customerId, paymentId],
      );
      const payment = payRes.rows[0];
      if (!payment) {
        throw new NotFoundException('Customer payment not found.');
      }
      if (payment.payment_state !== 'PENDING') {
        throw new ConflictException(
          `Only PENDING customer payments can transition to ${dto.paymentState}.`,
        );
      }

      const cashierCtx = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        options?.cashierToken,
        true,
      );

      const amountPaise = Number(payment.amount_paise);
      let financeTxId: string | null = payment.finance_transaction_id;

      if (dto.paymentState === 'CAPTURED') {
        financeTxId = await postPosFinanceTxInTx(client, orgId, {
          transactionType: 'income',
          categoryKind: 'income',
          preferredCategoryNames: ['Retail & Cafe Sales', 'Other Income'],
          amountPaise,
          paymentMethod: payment.payment_method,
          counterparty: payment.customer_name,
          referenceNumber: payment.receipt_number,
          businessId,
          sourceType: 'pos_customer_payment',
          sourceId: payment.id,
          financeAccountId: dto.financeAccountId ?? payment.finance_account_id,
          actorId,
          transactionDate:
            toYmdString(payment.payment_date) ?? getTodayKolkata(),
          notes: `POS customer collection ${payment.receipt_number} (${payment.customer_name}) captured`,
        });
      }

      const updatedRes = await client.query<CustomerPaymentRow>(
        `UPDATE pos_customer_payments
         SET payment_state = $1,
             external_reference = COALESCE($2, external_reference),
             failed_reason = $3,
             finance_account_id = COALESCE($4, finance_account_id),
             finance_transaction_id = COALESCE($5, finance_transaction_id),
             captured_at = CASE WHEN $1::varchar = 'CAPTURED' THEN CURRENT_TIMESTAMP ELSE captured_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $6 AND id = $7
         RETURNING *`,
        [
          dto.paymentState,
          dto.externalReference?.trim() || null,
          dto.paymentState === 'FAILED'
            ? dto.failedReason?.trim() || 'Payment declined or timed out'
            : null,
          dto.financeAccountId?.trim() || null,
          financeTxId,
          orgId,
          paymentId,
        ],
      );

      if (dto.paymentState === 'CAPTURED') {
        await syncCustomerAdvanceBalanceInTx(client, orgId, customerId);
      }

      await this.audit.record({
        client,
        category: 'pos',
        action:
          dto.paymentState === 'CAPTURED'
            ? 'pos.customer_payment.captured'
            : 'pos.customer_payment.failed',
        organizationId: orgId,
        user: options?.user,
        actorUserId: actorId,
        resourceType: 'pos_customer_payment',
        resourceId: paymentId,
        metadata: {
          businessId,
          customerId,
          receiptNumber: payment.receipt_number,
          amountPaise,
          paymentMethod: payment.payment_method,
          externalReference:
            dto.externalReference ?? payment.external_reference,
          cashierId: cashierCtx.cashier?.cashierId ?? null,
        },
      });

      return mapCustomerPayment(updatedRes.rows[0]);
    });
  }

  // =========================================================================
  // Async Digital Payment State Transitions (PENDING -> CAPTURED / FAILED)
  // =========================================================================

  async updateOrderPaymentState(
    orgId: string,
    orderId: string,
    paymentId: string,
    dto: UpdatePaymentStateDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<SalesOrderPayment> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const legRes = await client.query<{
        id: string;
        business_id: string;
        sales_order_id: string;
        payment_method: SplitTenderMethod;
        amount_paise: string | number;
        tendered_paise: string | number | null;
        change_returned_paise: string | number;
        payment_state: PaymentState;
        external_reference: string | null;
        finance_account_id: string | null;
        finance_transaction_id: string | null;
        customer_payment_id: string | null;
        cashier_id: string | null;
        cashier_name: string | null;
        captured_at: Date | string | null;
        failed_reason: string | null;
        created_at: Date | string;
        order_number: string;
        business_name: string;
        customer_id: string | null;
        order_status: 'COMPLETED' | 'VOIDED';
        total_paise: string | number;
        paid_paise: string | number;
        amount_due_paise: string | number;
        returned_paise: string | number;
      }>(
        `SELECT p.*, so.order_number, b.name AS business_name, so.customer_id,
                so.status AS order_status, so.total_paise, so.paid_paise,
                so.amount_due_paise, so.returned_paise
         FROM sales_order_payments p
         JOIN sales_orders so ON so.id = p.sales_order_id
         JOIN businesses b ON b.id = so.business_id
         WHERE p.organization_id = $1 AND p.sales_order_id = $2 AND p.id = $3
         FOR UPDATE`,
        [orgId, orderId, paymentId],
      );
      const leg = legRes.rows[0];
      if (!leg) {
        throw new NotFoundException('Order payment leg not found.');
      }
      if (leg.order_status === 'VOIDED') {
        throw new ConflictException(
          'Cannot modify payments on a voided order.',
        );
      }
      if (leg.payment_state === dto.paymentState) {
        throw new ConflictException(
          `Payment leg is already marked ${dto.paymentState}.`,
        );
      }
      if (leg.payment_state !== 'PENDING') {
        throw new ConflictException(
          `Only PENDING payment legs can transition to ${dto.paymentState}.`,
        );
      }

      const cashierCtx = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        leg.business_id,
        options?.cashierToken,
        true,
      );

      const amountPaise = Number(leg.amount_paise);
      let financeTxId = leg.finance_transaction_id;

      if (dto.paymentState === 'CAPTURED') {
        if (
          leg.payment_method !== 'CREDIT' &&
          leg.payment_method !== 'ADVANCE'
        ) {
          financeTxId = await postPosFinanceTxInTx(client, orgId, {
            transactionType: 'income',
            categoryKind: 'income',
            preferredCategoryNames: ['Retail & Cafe Sales', 'Other Income'],
            amountPaise,
            paymentMethod: leg.payment_method,
            counterparty: leg.business_name,
            referenceNumber: leg.order_number,
            businessId: leg.business_id,
            sourceType: 'pos_payment',
            sourceId: leg.id,
            financeAccountId: dto.financeAccountId ?? leg.finance_account_id,
            actorId,
            notes: `POS ${leg.payment_method} payment captured for ${leg.order_number}`,
          });
        }

        const nextPaid = Number(leg.paid_paise) + amountPaise;
        const nextDue = Math.max(0, Number(leg.amount_due_paise) - amountPaise);
        const nextStatus = deriveOrderPaymentStatus({
          orderStatus: leg.order_status,
          totalPaise: Number(leg.total_paise),
          paidPaise: nextPaid,
          amountDuePaise: nextDue,
          returnedPaise: Number(leg.returned_paise ?? 0),
        });
        await client.query(
          `UPDATE sales_orders
           SET paid_paise = $1,
               amount_due_paise = $2,
               payment_status = $3,
               finance_transaction_id = COALESCE(finance_transaction_id, $4)
           WHERE organization_id = $5 AND id = $6`,
          [nextPaid, nextDue, nextStatus, financeTxId, orgId, orderId],
        );

        if (leg.customer_id) {
          await syncCustomerCreditBalanceInTx(client, orgId, leg.customer_id);
        }
      }

      const updatedRes = await client.query<{
        id: string;
        sales_order_id: string;
        payment_method: SplitTenderMethod;
        amount_paise: string | number;
        tendered_paise: string | number | null;
        change_returned_paise: string | number;
        payment_state: PaymentState;
        external_reference: string | null;
        finance_account_id: string | null;
        finance_transaction_id: string | null;
        customer_payment_id: string | null;
        cashier_id: string | null;
        cashier_name: string | null;
        captured_at: Date | string | null;
        failed_reason: string | null;
        created_at: Date | string;
      }>(
        `UPDATE sales_order_payments
         SET payment_state = $1,
             external_reference = COALESCE($2, external_reference),
             failed_reason = $3,
             finance_account_id = COALESCE($4, finance_account_id),
             finance_transaction_id = COALESCE($5, finance_transaction_id),
             captured_at = CASE WHEN $1::varchar = 'CAPTURED' THEN CURRENT_TIMESTAMP ELSE captured_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $6 AND id = $7
         RETURNING *`,
        [
          dto.paymentState,
          dto.externalReference?.trim() || null,
          dto.paymentState === 'FAILED'
            ? dto.failedReason?.trim() || 'Payment declined or timed out'
            : null,
          dto.financeAccountId?.trim() || null,
          financeTxId,
          orgId,
          paymentId,
        ],
      );

      await this.audit.record({
        client,
        category: 'pos',
        action:
          dto.paymentState === 'CAPTURED'
            ? 'pos.payment.captured'
            : 'pos.payment.failed',
        organizationId: orgId,
        user: options?.user,
        actorUserId: actorId,
        resourceType: 'sales_order_payment',
        resourceId: paymentId,
        metadata: {
          businessId: leg.business_id,
          orderId,
          paymentMethod: leg.payment_method,
          amountPaise,
          externalReference: dto.externalReference ?? leg.external_reference,
          cashierId: cashierCtx.cashier?.cashierId ?? null,
        },
      });

      const u = updatedRes.rows[0];
      return {
        id: u.id,
        salesOrderId: u.sales_order_id,
        paymentMethod: u.payment_method,
        amountPaise: Number(u.amount_paise),
        tenderedPaise:
          u.tendered_paise !== null ? Number(u.tendered_paise) : null,
        changeReturnedPaise: Number(u.change_returned_paise ?? 0),
        paymentState: u.payment_state,
        externalReference: u.external_reference ?? null,
        financeAccountId: u.finance_account_id ?? null,
        financeTransactionId: u.finance_transaction_id ?? null,
        customerPaymentId: u.customer_payment_id ?? null,
        cashierId: u.cashier_id ?? null,
        cashierName: u.cashier_name ?? null,
        capturedAt: u.captured_at ? toIsoString(u.captured_at) : null,
        failedReason: u.failed_reason ?? null,
        createdAt: toIsoString(u.created_at),
      };
    });
  }

  // =========================================================================
  // Partial Line-Item Returns & Credit Notes
  // =========================================================================

  async createPartialReturn(
    orgId: string,
    orderId: string,
    dto: CreateSalesReturnDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<SalesReturn> {
    let rejectedBizId: string | null = null;
    let rejectedContext: Record<string, unknown> | null = null;

    try {
      return await this.db.tenantTransaction(orgId, async (client) => {
        const orderRes = await client.query<{
          id: string;
          business_id: string;
          order_number: string;
          status: 'COMPLETED' | 'VOIDED';
          total_paise: string | number;
          subtotal_paise: string | number;
          discount_paise: string | number;
          document_type: string | null;
          paid_paise: string | number;
          amount_due_paise: string | number;
          returned_paise: string | number;
          customer_id: string | null;
          business_name: string;
        }>(
          `SELECT so.id, so.business_id, so.order_number, so.status,
                  so.total_paise, so.subtotal_paise, so.discount_paise, so.document_type,
                  so.paid_paise, so.amount_due_paise,
                  so.returned_paise, so.customer_id, b.name AS business_name
           FROM sales_orders so
           JOIN businesses b ON b.id = so.business_id
           WHERE so.organization_id = $1 AND so.id = $2
           FOR UPDATE`,
          [orgId, orderId],
        );
        const order = orderRes.rows[0];
        if (!order) {
          throw new NotFoundException(`Order '${orderId}' not found`);
        }
        if (order.status === 'VOIDED') {
          throw new ConflictException('Cannot return items on a voided order.');
        }
        if (order.document_type === 'ESTIMATE') {
          throw new ConflictException(
            'Estimates are quotations and cannot be returned or credited.',
          );
        }

        const cashierCtx = await this.cashiers.resolveOptionalCashierInTx(
          client,
          orgId,
          order.business_id,
          options?.cashierToken,
          true,
        );

        let overrideManager: VerifiedCashierActor | null = null;
        const managerExists = await this.cashiers.hasActiveManagerInTx(
          client,
          orgId,
          order.business_id,
        );
        if (managerExists) {
          if (cashierCtx.cashier?.role === 'manager') {
            overrideManager = cashierCtx.cashier;
          } else if (!dto.managerOverrideCashierId || !dto.managerOverridePin) {
            rejectedBizId = order.business_id;
            rejectedContext = {
              operation: 'partial_return',
              orderId,
              orderNumber: order.order_number,
              cashierId: cashierCtx.cashier?.cashierId ?? null,
              failureKind: 'missing',
            };
            throw new ForbiddenException(
              'Shift Manager PIN approval is required to process a return or credit note.',
            );
          } else {
            const verifyRes = await this.cashiers.verifyManagerOverridePinInTx(
              client,
              orgId,
              order.business_id,
              dto.managerOverrideCashierId,
              dto.managerOverridePin,
            );
            if (!verifyRes.ok) {
              rejectedBizId = order.business_id;
              rejectedContext = {
                operation: 'partial_return',
                orderId,
                orderNumber: order.order_number,
                cashierId: cashierCtx.cashier?.cashierId ?? null,
                managerCashierId: dto.managerOverrideCashierId,
                failureKind: verifyRes.kind,
              };
              throw new ForbiddenException(
                verifyRes.kind === 'locked'
                  ? 'Selected manager profile is temporarily locked.'
                  : 'Invalid Shift Manager PIN for partial return.',
              );
            }
            overrideManager = verifyRes.manager;
          }
        }

        const itemRes = await client.query<{
          id: string;
          product_id: string | null;
          product_name: string;
          unit_price_paise: string | number;
          tax_paise: string | number | null;
          tax_inclusive: boolean | null;
          quantity: number;
          returned_quantity: number;
          total_paise: string | number;
        }>(
          `SELECT id, product_id, product_name, unit_price_paise, tax_paise,
                  tax_inclusive, quantity, COALESCE(returned_quantity, 0) AS returned_quantity,
                  total_paise
           FROM sales_order_items
           WHERE sales_order_id = $1
           FOR UPDATE`,
          [orderId],
        );
        const itemMap = new Map(itemRes.rows.map((r) => [r.id, r]));

        const now = new Date();
        const returnId = shortId('ret-', 32);
        const seq = await allocateDocumentNumberInTx(
          client,
          orgId,
          order.business_id,
          'CREDIT_NOTE',
          now,
          dto.terminalPrefix,
        );

        // Discount is order-level (never allocated to lines at checkout), so
        // refunds are prorated by (subtotal - discount) / subtotal. Refund
        // amounts are computed cumulatively per line (after-qty minus
        // before-qty) so repeated partial returns cannot drift from the
        // line's tax/discount totals through per-return rounding.
        const orderSubtotalPaise = Number(order.subtotal_paise ?? 0);
        const orderDiscountPaise = Number(order.discount_paise ?? 0);
        const discountFactor =
          orderSubtotalPaise > 0
            ? Math.max(0, orderSubtotalPaise - orderDiscountPaise) /
              orderSubtotalPaise
            : 1;

        let subtotalPaise = 0;
        let exclusiveTaxPaise = 0;
        const returnItems: SalesReturnItem[] = [];
        const seenLineIds = new Set<string>();

        for (const reqItem of dto.items) {
          if (seenLineIds.has(reqItem.salesOrderItemId)) {
            throw new BadRequestException(
              'Duplicate order item inside the same return request.',
            );
          }
          seenLineIds.add(reqItem.salesOrderItemId);

          const line = itemMap.get(reqItem.salesOrderItemId);
          if (!line) {
            throw new BadRequestException(
              `Order line '${reqItem.salesOrderItemId}' does not belong to order '${order.order_number}'.`,
            );
          }
          const remainingQty = line.quantity - line.returned_quantity;
          if (reqItem.quantity > remainingQty) {
            throw new BadRequestException(
              `Cannot return ${reqItem.quantity} of ${line.product_name}; only ${remainingQty} remaining.`,
            );
          }

          const unitPricePaise = Number(line.unit_price_paise);
          const lineTaxTotalPaise = Number(line.tax_paise ?? 0);
          const cumBeforeQty = line.returned_quantity;
          const cumAfterQty = cumBeforeQty + reqItem.quantity;
          const grossCumPaise = (qty: number): number =>
            Math.round(unitPricePaise * qty * discountFactor);
          const taxCumPaise = (qty: number): number =>
            line.tax_inclusive === false && line.quantity > 0
              ? Math.round((lineTaxTotalPaise * qty) / line.quantity)
              : 0;
          const netSubtotalDeltaPaise =
            grossCumPaise(cumAfterQty) - grossCumPaise(cumBeforeQty);
          const taxDeltaPaise =
            taxCumPaise(cumAfterQty) - taxCumPaise(cumBeforeQty);
          const lineRefundTotal = netSubtotalDeltaPaise + taxDeltaPaise;

          subtotalPaise += netSubtotalDeltaPaise;
          exclusiveTaxPaise += taxDeltaPaise;

          await client.query(
            `UPDATE sales_order_items
             SET returned_quantity = returned_quantity + $1
             WHERE id = $2`,
            [reqItem.quantity, line.id],
          );

          const restock = reqItem.restock !== false;
          if (restock && line.product_id) {
            const prodRes = await client.query<{
              id: string;
              current_stock: number;
            }>(
              `SELECT id, current_stock FROM products
               WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
              [orgId, line.product_id],
            );
            if (prodRes.rows[0]) {
              const nextStock =
                Number(prodRes.rows[0].current_stock) + reqItem.quantity;
              await client.query(
                `UPDATE products SET current_stock = $1, updated_at = $2
                 WHERE organization_id = $3 AND id = $4`,
                [nextStock, now.toISOString(), orgId, line.product_id],
              );
              await client.query(
                `INSERT INTO inventory_transactions (
                   id, business_id, product_id, type, quantity, balance_after,
                   reference_id, notes, created_at
                 ) VALUES ($1, $2, $3, 'STOCK_IN', $4, $5, $6, $7, $8)`,
                [
                  shortId('tx-', 33),
                  order.business_id,
                  line.product_id,
                  reqItem.quantity,
                  nextStock,
                  seq.number,
                  `Partial return (${seq.number}) on ${order.order_number}`,
                  now.toISOString(),
                ],
              );
            }
          }

          returnItems.push({
            id: shortId('reti-', 31),
            salesReturnId: returnId,
            salesOrderItemId: line.id,
            productId: line.product_id ?? null,
            productName: line.product_name,
            quantity: reqItem.quantity,
            unitPricePaise,
            taxPaise: taxDeltaPaise,
            refundTotalPaise: lineRefundTotal,
            restock,
          });
        }

        const rawRefundPaise = subtotalPaise + exclusiveTaxPaise;
        const roundOffPaise = dto.autoRoundOff
          ? computeRoundOffPaise(rawRefundPaise)
          : (dto.roundOffPaise ?? 0);
        const totalRefundPaise = Math.max(0, rawRefundPaise + roundOffPaise);

        const openDue = Number(order.amount_due_paise);
        if (
          dto.refundMethod === 'CREDIT_ADJUSTMENT' &&
          totalRefundPaise > openDue
        ) {
          throw new BadRequestException(
            `Credit adjustment (${totalRefundPaise} paise) exceeds remaining open due (${openDue} paise) on this invoice.`,
          );
        }

        // Cash-like refunds and advance credits can only pay out against
        // money actually received on this invoice. The unpaid portion of a
        // (partially) credit order must be settled via CREDIT_ADJUSTMENT,
        // which reduces amount_due instead of paying cash out.
        const paysOutAgainstPaid =
          dto.refundMethod === 'CASH' ||
          dto.refundMethod === 'UPI' ||
          dto.refundMethod === 'CARD' ||
          dto.refundMethod === 'ADVANCE_CREDIT';
        if (paysOutAgainstPaid && totalRefundPaise > 0) {
          const priorPaidOutRes = await client.query<{
            paid_out: string | number;
          }>(
            `SELECT COALESCE(SUM(total_refund_paise), 0)::bigint AS paid_out
             FROM sales_returns
             WHERE organization_id = $1 AND sales_order_id = $2 AND status = 'COMPLETED'
               AND refund_method IN ('CASH', 'UPI', 'CARD', 'ADVANCE_CREDIT')`,
            [orgId, orderId],
          );
          const alreadyPaidOutPaise = Number(
            priorPaidOutRes.rows[0]?.paid_out ?? 0,
          );
          const refundableCapPaise = Math.max(
            0,
            Number(order.paid_paise) - alreadyPaidOutPaise,
          );
          if (totalRefundPaise > refundableCapPaise) {
            // A single return settles through one method: cash-like methods
            // may only pay out money received, CREDIT_ADJUSTMENT may only
            // reduce open due. When the return exceeds both caps on its own
            // (partly-paid bill), the due must be collected first so the
            // paid balance covers the refund.
            const hint =
              totalRefundPaise <= openDue
                ? 'Use CREDIT_ADJUSTMENT for the unpaid portion.'
                : 'Collect the outstanding due on this invoice first, then process the refund.';
            throw new BadRequestException(
              `Refund (${totalRefundPaise} paise) exceeds the amount actually paid on this invoice (${refundableCapPaise} paise refundable). ${hint}`,
            );
          }
        }

        let financeTxId: string | null = null;
        if (
          totalRefundPaise > 0 &&
          (dto.refundMethod === 'CASH' ||
            dto.refundMethod === 'UPI' ||
            dto.refundMethod === 'CARD')
        ) {
          financeTxId = await postPosFinanceTxInTx(client, orgId, {
            transactionType: 'refund',
            categoryKind: 'expense',
            preferredCategoryNames: ['Retail & Cafe Sales', 'Miscellaneous'],
            amountPaise: totalRefundPaise,
            paymentMethod: dto.refundMethod,
            counterparty: order.business_name,
            referenceNumber: seq.number,
            businessId: order.business_id,
            sourceType: 'pos_refund',
            sourceId: returnId,
            financeAccountId: dto.financeAccountId,
            actorId,
            notes: `POS return ${seq.number} for ${order.order_number}: ${dto.reason.trim()}`,
          });
        }

        await client.query(
          `INSERT INTO sales_returns (
             id, organization_id, business_id, sales_order_id, credit_note_number,
             terminal_prefix, subtotal_paise, tax_paise, round_off_paise,
             total_refund_paise, refund_method, finance_account_id, finance_transaction_id,
             reason, cashier_id, cashier_name, override_by_cashier_id,
             override_by_cashier_name, status, created_at
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9,
             $10, $11, $12, $13,
             $14, $15, $16, $17,
             $18, 'COMPLETED', $19
           )`,
          [
            returnId,
            orgId,
            order.business_id,
            orderId,
            seq.number,
            seq.terminalPrefix,
            subtotalPaise,
            exclusiveTaxPaise,
            roundOffPaise,
            totalRefundPaise,
            dto.refundMethod,
            dto.financeAccountId?.trim() || null,
            financeTxId,
            dto.reason.trim(),
            cashierCtx.cashier?.cashierId ?? null,
            cashierCtx.cashier?.displayName ?? null,
            overrideManager?.cashierId ?? null,
            overrideManager?.displayName ?? null,
            now.toISOString(),
          ],
        );

        for (const ri of returnItems) {
          await client.query(
            `INSERT INTO sales_return_items (
               id, organization_id, sales_return_id, sales_order_item_id,
               product_id, product_name, quantity, unit_price_paise, tax_paise,
               refund_total_paise, restock
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
              ri.id,
              orgId,
              returnId,
              ri.salesOrderItemId,
              ri.productId,
              ri.productName,
              ri.quantity,
              ri.unitPricePaise,
              ri.taxPaise,
              ri.refundTotalPaise,
              ri.restock,
            ],
          );
        }

        if (dto.refundMethod === 'ADVANCE_CREDIT') {
          if (!order.customer_id) {
            throw new BadRequestException(
              'Order has no linked customer profile for advance credit.',
            );
          }
          if (totalRefundPaise > 0) {
            const advSeq = await allocateDocumentNumberInTx(
              client,
              orgId,
              order.business_id,
              'ADVANCE_RECEIPT',
              now,
              seq.terminalPrefix,
            );
            await client.query(
              `INSERT INTO pos_customer_payments (
                 id, organization_id, business_id, customer_id, receipt_number,
                 document_type, terminal_prefix, payment_date, amount_paise,
                 allocated_paise, unallocated_paise, payment_method, payment_state,
                 cashier_id, cashier_name, status, captured_at, notes
               ) VALUES (
                 $1, $2, $3, $4, $5,
                 'ADVANCE_RECEIPT', $6, $7, $8,
                 0, $8, 'OTHER', 'CAPTURED',
                 $9, $10, 'POSTED', $11, $12
               )`,
              [
                shortId('cpay-', 31),
                orgId,
                order.business_id,
                order.customer_id,
                advSeq.number,
                seq.terminalPrefix,
                getTodayKolkata(now),
                totalRefundPaise,
                cashierCtx.cashier?.cashierId ?? null,
                cashierCtx.cashier?.displayName ?? null,
                now.toISOString(),
                `Credit note advance from ${seq.number} (${order.order_number})`,
              ],
            );
            await syncCustomerAdvanceBalanceInTx(
              client,
              orgId,
              order.customer_id,
            );
          }
        }

        const nextReturnedPaise =
          Number(order.returned_paise ?? 0) + totalRefundPaise;
        const nextOpenDue =
          dto.refundMethod === 'CREDIT_ADJUSTMENT'
            ? Math.max(0, openDue - totalRefundPaise)
            : openDue;
        const nextStatus = deriveOrderPaymentStatus({
          orderStatus: order.status,
          totalPaise: Number(order.total_paise),
          paidPaise: Number(order.paid_paise),
          amountDuePaise: nextOpenDue,
          returnedPaise: nextReturnedPaise,
        });

        await client.query(
          `UPDATE sales_orders
           SET returned_paise = $1,
               amount_due_paise = $2,
               payment_status = $3
           WHERE organization_id = $4 AND id = $5`,
          [nextReturnedPaise, nextOpenDue, nextStatus, orgId, orderId],
        );

        if (order.customer_id && dto.refundMethod === 'CREDIT_ADJUSTMENT') {
          await syncCustomerCreditBalanceInTx(client, orgId, order.customer_id);
        }

        const salesReturn: SalesReturn = {
          id: returnId,
          businessId: order.business_id,
          organizationId: orgId,
          salesOrderId: orderId,
          creditNoteNumber: seq.number,
          terminalPrefix: seq.terminalPrefix,
          subtotalPaise,
          taxPaise: exclusiveTaxPaise,
          roundOffPaise,
          totalRefundPaise,
          refundMethod: dto.refundMethod,
          financeTransactionId: financeTxId,
          reason: dto.reason.trim(),
          cashierId: cashierCtx.cashier?.cashierId ?? null,
          cashierName: cashierCtx.cashier?.displayName ?? null,
          overrideByCashierId: overrideManager?.cashierId ?? null,
          overrideByCashierName: overrideManager?.displayName ?? null,
          status: 'COMPLETED',
          createdAt: now.toISOString(),
          items: returnItems,
        };

        await this.audit.record({
          client,
          category: 'pos',
          action: 'pos.order.returned',
          organizationId: orgId,
          user: options?.user,
          actorUserId: actorId,
          resourceType: 'sales_return',
          resourceId: returnId,
          metadata: {
            businessId: order.business_id,
            salesOrderId: orderId,
            orderNumber: order.order_number,
            creditNoteNumber: seq.number,
            totalRefundPaise,
            refundMethod: dto.refundMethod,
            cashierId: cashierCtx.cashier?.cashierId ?? null,
            overrideByCashierId: overrideManager?.cashierId ?? null,
          },
        });

        return salesReturn;
      });
    } catch (err: unknown) {
      if (rejectedBizId && rejectedContext) {
        await this.cashiers.recordManagerOverrideFailure(
          orgId,
          rejectedBizId,
          options?.user,
          rejectedContext,
        );
      }
      throw err;
    }
  }
}
