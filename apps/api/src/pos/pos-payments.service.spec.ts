import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import { ExpensesService } from '../expenses/expenses.service.js';
import {
  allocateDocumentNumberInTx,
  computeRoundOffPaise,
  formatDocumentNumber,
  sanitizeTerminalPrefix,
} from './gst-invoice.util.js';
import { PosCashiersService } from './pos-cashiers.service.js';
import { PosLedgerService } from './pos-ledger.service.js';
import { PosService } from './pos.service.js';

const OWNER_USER: AuthenticatedUser = {
  userId: 'user-owner-1',
  email: 'owner@shop.in',
  organizationId: 'org-1',
  memberRole: 'owner',
  enabledModules: ['pos'],
  scopes: [],
};

function createSlice2DHarness(opts?: { withManager?: boolean }) {
  const sequences = new Map<string, number>();
  const mgrSalt = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';
  const mgrHash = crypto.scryptSync('9988', mgrSalt, 32).toString('hex');
  const cashiersState = opts?.withManager
    ? [
        {
          id: 'mgr-1',
          organization_id: 'org-1',
          business_id: 'biz-1',
          display_name: 'Rohan Manager',
          role: 'manager',
          pin_hash: mgrHash,
          pin_salt: mgrSalt,
          is_active: true,
          failed_attempts: 0,
          locked_until: null,
          last_used_at: null,
          token_version: 0,
          created_at: '2026-12-15T10:00:00.000Z',
        },
      ]
    : [];
  const products = new Map<
    string,
    {
      id: string;
      name: string;
      barcode: string | null;
      mrp_paise: number | null;
      selling_price_paise: number;
      hsn_sac_code: string | null;
      gst_rate_bps: number;
      tax_inclusive: boolean;
      current_stock: number;
    }
  >([
    [
      'prod-1',
      {
        id: 'prod-1',
        name: 'Tata Tea 250g',
        barcode: '89010301',
        mrp_paise: 15000,
        selling_price_paise: 14955,
        hsn_sac_code: '0902',
        gst_rate_bps: 500,
        tax_inclusive: true,
        current_stock: 20,
      },
    ],
    [
      'prod-2',
      {
        id: 'prod-2',
        name: 'Parle-G',
        barcode: '89010302',
        mrp_paise: 1000,
        selling_price_paise: 1000,
        hsn_sac_code: '1905',
        gst_rate_bps: 500,
        tax_inclusive: true,
        current_stock: 40,
      },
    ],
  ]);

  const customers: Array<Record<string, unknown>> = [];
  const customerPayments: Array<Record<string, unknown>> = [];
  const allocations: Array<Record<string, unknown>> = [];
  const orders: Array<Record<string, unknown>> = [];
  const orderItems: Array<Record<string, unknown>> = [];
  const orderPayments: Array<Record<string, unknown>> = [];
  const heldOrders: Array<Record<string, unknown>> = [];
  const salesReturns: Array<Record<string, unknown>> = [];
  const salesReturnItems: Array<Record<string, unknown>> = [];
  const vendorBills: Array<Record<string, unknown>> = [];
  const vendorBillPayments: Array<Record<string, unknown>> = [];
  const auditEvents: Array<Record<string, unknown>> = [];

  const runSql = async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (
      normalized.startsWith('SELECT id, name') &&
      normalized.includes('FROM businesses')
    ) {
      return { rows: [{ id: 'biz-1', name: 'Market Express' }] };
    }
    if (normalized.startsWith('SELECT id FROM businesses')) {
      return { rows: [{ id: 'biz-1' }] };
    }
    if (normalized.includes('FROM pos_cashiers')) {
      return {
        rows: cashiersState.filter((c) =>
          normalized.includes('is_active = TRUE') ? c.is_active : true,
        ),
      };
    }
    if (
      normalized.startsWith('SELECT COUNT(*)::int AS cnt FROM pos_cashiers')
    ) {
      return { rows: [{ cnt: cashiersState.length }] };
    }
    if (normalized.includes('FROM finance_accounts WHERE organization_id')) {
      return { rows: [{ id: 'facc-cash-1' }] };
    }
    if (normalized.includes('FROM finance_categories WHERE organization_id')) {
      return { rows: [{ id: 'fcat-sales-1' }] };
    }
    if (
      normalized.startsWith(
        'SELECT COUNT(*)::int AS cnt FROM finance_transactions',
      )
    ) {
      return { rows: [{ cnt: 1 }] };
    }
    if (normalized.includes('require_cashier_pin')) {
      return {
        rows: [
          {
            id: 'biz-1',
            require_cashier_pin: false,
            cashier_discount_limit_bps: 1000,
          },
        ],
      };
    }

    if (normalized.startsWith('INSERT INTO pos_invoice_sequences')) {
      const key = `${String(params[2])}|${String(params[3])}|${String(params[4])}`;
      const next = (sequences.get(key) ?? 0) + 1;
      sequences.set(key, next);
      return { rows: [{ last_number: next }] };
    }

    if (
      normalized.includes(
        'FROM sales_orders WHERE organization_id = $1 AND business_id = $2 AND client_idempotency_key',
      )
    ) {
      const found = orders.find((o) => o.client_idempotency_key === params[2]);
      return {
        rows: found
          ? [
              {
                id: found.id,
                client_idempotency_payload_hash:
                  (found.client_idempotency_payload_hash as string) ?? null,
              },
            ]
          : [],
      };
    }

    // Daily summary (getDailySummary): emulate the SQL, including the
    // ESTIMATE exclusion only when the query text actually contains it, so
    // dropping the filter from the service query breaks the test.
    if (normalized.includes('"completedOrdersCount"')) {
      const excludeEstimates = normalized.includes("<> 'ESTIMATE'");
      const rows = orders.filter(
        (o) =>
          o.business_id === params[1] &&
          (!excludeEstimates || o.document_type !== 'ESTIMATE'),
      );
      const sumFor = (
        status: string,
        field: (o: Record<string, unknown>) => number,
      ) =>
        rows
          .filter((o) => o.status === status)
          .reduce((s, o) => s + field(o), 0);
      return {
        rows: [
          {
            completedOrdersCount: rows.filter((o) => o.status === 'COMPLETED')
              .length,
            voidedOrdersCount: rows.filter((o) => o.status === 'VOIDED').length,
            grossSubtotalPaise: String(
              sumFor('COMPLETED', (o) => Number(o.subtotal_paise)),
            ),
            discountPaise: String(
              sumFor('COMPLETED', (o) => Number(o.discount_paise)),
            ),
            taxPaise: String(sumFor('COMPLETED', (o) => Number(o.tax_paise))),
            netSalesPaise: String(
              sumFor('COMPLETED', (o) => Number(o.total_paise)),
            ),
            voidedTotalPaise: String(
              sumFor('VOIDED', (o) => Number(o.total_paise)),
            ),
          },
        ],
      };
    }
    if (normalized.includes('p.payment_method AS "paymentMethod"')) {
      const excludeEstimates = normalized.includes("<> 'ESTIMATE'");
      const byMethod = new Map<
        string,
        { orderIds: Set<unknown>; totalPaise: number }
      >();
      for (const leg of orderPayments) {
        if (leg.payment_state !== 'CAPTURED') continue;
        if (
          !['CASH', 'UPI', 'CARD', 'CREDIT'].includes(
            String(leg.payment_method),
          )
        )
          continue;
        const ord = orders.find((o) => o.id === leg.sales_order_id);
        if (!ord || ord.status !== 'COMPLETED') continue;
        if (excludeEstimates && ord.document_type === 'ESTIMATE') continue;
        const bucket = byMethod.get(String(leg.payment_method)) ?? {
          orderIds: new Set<unknown>(),
          totalPaise: 0,
        };
        bucket.orderIds.add(leg.sales_order_id);
        bucket.totalPaise += Number(leg.amount_paise);
        byMethod.set(String(leg.payment_method), bucket);
      }
      return {
        rows: [...byMethod.entries()].map(([paymentMethod, bucket]) => ({
          paymentMethod,
          count: bucket.orderIds.size,
          totalPaise: String(bucket.totalPaise),
        })),
      };
    }
    if (normalized.includes('"quantitySold"')) {
      const excludeEstimates = normalized.includes("<> 'ESTIMATE'");
      const byItem = new Map<
        string,
        {
          productName: string;
          itemType: string;
          quantitySold: number;
          revenuePaise: number;
          taxPaise: number;
        }
      >();
      for (const item of orderItems) {
        const ord = orders.find((o) => o.id === item.sales_order_id);
        if (!ord || ord.status !== 'COMPLETED') continue;
        if (excludeEstimates && ord.document_type === 'ESTIMATE') continue;
        const itemType =
          typeof item.item_type === 'string' ? item.item_type : 'inventory';
        const key = `${String(item.product_name)}|${itemType}`;
        const bucket = byItem.get(key) ?? {
          productName: String(item.product_name),
          itemType,
          quantitySold: 0,
          revenuePaise: 0,
          taxPaise: 0,
        };
        bucket.quantitySold += Number(item.quantity);
        bucket.revenuePaise += Number(item.total_paise);
        bucket.taxPaise += Number(item.tax_paise);
        byItem.set(key, bucket);
      }
      return {
        rows: [...byItem.values()].map((b) => ({
          productName: b.productName,
          itemType: b.itemType,
          quantitySold: String(b.quantitySold),
          revenuePaise: String(b.revenuePaise),
          taxPaise: String(b.taxPaise),
        })),
      };
    }

    if (normalized.includes('FROM products WHERE organization_id')) {
      const p = products.get(String(params[1]));
      return { rows: p ? [p] : [] };
    }
    if (normalized.startsWith('UPDATE products SET current_stock =')) {
      const p = products.get(String(params[3]));
      if (p) p.current_stock = Number(params[0]);
      return { rows: p ? [p] : [] };
    }

    // Customer CRUD & balance sync
    if (normalized.startsWith('INSERT INTO pos_customers')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        business_id: params[2],
        name: params[3],
        phone: params[4],
        email: params[5],
        gstin: params[6],
        address: params[7],
        credit_limit_paise: params[8],
        outstanding_credit_paise: 0,
        advance_balance_paise: 0,
        notes: params[9],
        is_active: true,
        created_at: '2026-12-15T12:00:00.000Z',
        updated_at: '2026-12-15T12:00:00.000Z',
      };
      customers.push(row);
      return { rows: [row] };
    }
    if (normalized.includes('FROM pos_customers WHERE organization_id')) {
      const cid = (params[2] as string | undefined) ?? '';
      return { rows: customers.filter((c) => !cid || c.id === cid) };
    }
    if (normalized.includes('FROM pos_customers c JOIN businesses b')) {
      const c = customers.find((x) => x.id === params[2]);
      return { rows: c ? [{ ...c, business_name: 'Market Express' }] : [] };
    }
    if (
      normalized.startsWith(
        'SELECT COALESCE(SUM(amount_due_paise), 0)::bigint AS open_due FROM sales_orders',
      )
    ) {
      const openDue = orders
        .filter(
          (o) =>
            o.customer_id === params[1] &&
            o.status === 'COMPLETED' &&
            (o.payment_status === 'UNPAID' ||
              o.payment_status === 'PARTIALLY_PAID'),
        )
        .reduce((s, o) => s + Number(o.amount_due_paise), 0);
      return { rows: [{ open_due: openDue }] };
    }
    if (
      normalized.startsWith('UPDATE pos_customers SET outstanding_credit_paise')
    ) {
      const c = customers.find((x) => x.id === params[2]);
      if (c) c.outstanding_credit_paise = Number(params[0]);
      return { rows: [] };
    }
    if (
      normalized.startsWith(
        'SELECT COALESCE(SUM(unallocated_paise), 0)::bigint AS adv FROM pos_customer_payments',
      )
    ) {
      const adv = customerPayments
        .filter(
          (p) =>
            p.customer_id === params[1] &&
            p.status === 'POSTED' &&
            p.payment_state === 'CAPTURED',
        )
        .reduce((s, p) => s + Number(p.unallocated_paise), 0);
      return { rows: [{ adv }] };
    }
    if (
      normalized.startsWith('UPDATE pos_customers SET advance_balance_paise')
    ) {
      const c = customers.find((x) => x.id === params[2]);
      if (c) c.advance_balance_paise = Number(params[0]);
      return { rows: [] };
    }

    // Customer payments & allocations
    if (normalized.startsWith('INSERT INTO pos_customer_payments')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        business_id: params[2],
        customer_id: params[3],
        receipt_number: params[4],
        document_type: 'ADVANCE_RECEIPT',
        terminal_prefix: params[5],
        payment_date: params[6],
        amount_paise: Number(params[7]),
        allocated_paise: 0,
        unallocated_paise: Number(params[7]),
        payment_method: params[8],
        payment_state: params[9],
        external_reference: params[10],
        finance_account_id: params[11],
        finance_transaction_id: params[12],
        cashier_id: params[13],
        cashier_name: params[14],
        status: 'POSTED',
        captured_at: params[15],
        failed_reason: null,
        notes: params[16],
        created_at: '2026-12-15T12:00:00.000Z',
      };
      customerPayments.push(row);
      return { rows: [row] };
    }
    if (
      normalized.includes('FROM pos_customer_payments WHERE organization_id') &&
      normalized.includes('unallocated_paise > 0')
    ) {
      return {
        rows: customerPayments.filter(
          (p) =>
            p.customer_id === params[2] &&
            p.status === 'POSTED' &&
            p.payment_state === 'CAPTURED' &&
            Number(p.unallocated_paise) > 0,
        ),
      };
    }
    if (
      normalized.includes('FROM pos_customer_payments WHERE organization_id')
    ) {
      return {
        rows: customerPayments.filter((p) => p.customer_id === params[2]),
      };
    }
    if (
      normalized.startsWith(
        'UPDATE pos_customer_payments SET allocated_paise = allocated_paise + $1',
      )
    ) {
      const cp = customerPayments.find((p) => p.id === params[2]);
      if (cp) {
        cp.allocated_paise = Number(cp.allocated_paise) + Number(params[0]);
        cp.unallocated_paise = Number(cp.unallocated_paise) - Number(params[0]);
      }
      return { rows: [] };
    }
    if (
      normalized.startsWith(
        'UPDATE pos_customer_payments SET allocated_paise = $1',
      )
    ) {
      const cp = customerPayments.find((p) => p.id === params[3]);
      if (cp) {
        cp.allocated_paise = Number(params[0]);
        cp.unallocated_paise = Number(params[1]);
      }
      return { rows: [] };
    }
    if (normalized.startsWith('INSERT INTO pos_payment_allocations')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        business_id: params[2],
        customer_payment_id: params[3],
        sales_order_id: params[4],
        amount_paise: Number(params[5]),
        status: 'ACTIVE',
        created_by: params[6],
        created_at: '2026-12-15T12:00:00.000Z',
      };
      allocations.push(row);
      return { rows: [row] };
    }
    if (normalized.includes('FROM pos_payment_allocations a')) {
      const ids = params[1] as string[];
      return {
        rows: allocations
          .filter((a) => ids.includes(String(a.customer_payment_id)))
          .map((a) => {
            const ord = orders.find((o) => o.id === a.sales_order_id);
            return {
              ...a,
              order_number: ord?.order_number ?? '',
              invoice_number: ord?.invoice_number ?? null,
            };
          }),
      };
    }

    // Orders & items
    if (normalized.startsWith('INSERT INTO sales_orders')) {
      const row = {
        id: params[0],
        business_id: params[1],
        organization_id: params[2],
        order_number: params[3],
        invoice_number: params[4],
        subtotal_paise: Number(params[5]),
        tax_paise: Number(params[6]),
        discount_paise: Number(params[7]),
        total_paise: Number(params[8]),
        payment_method: params[9],
        cash_tendered_paise: params[10],
        change_returned_paise: params[11],
        status: 'COMPLETED',
        voided_at: null,
        void_reason: null,
        finance_transaction_id: null,
        customer_notes: params[12],
        cashier_id: params[13],
        cashier_name: params[14],
        override_by_cashier_id: params[15],
        override_by_cashier_name: params[16],
        created_at: params[17],
        document_type: params[18],
        terminal_prefix: params[19],
        round_off_paise: Number(params[20]),
        paid_paise: Number(params[21]),
        amount_due_paise: Number(params[22]),
        returned_paise: 0,
        payment_status: params[23],
        customer_id: params[24],
        client_idempotency_key: params[25],
        discount_reason: params[26],
        price_override_reason: params[27],
        offline_created_at: params[28],
        synced_at: params[29],
        client_idempotency_payload_hash: params[30] ?? null,
      };
      orders.push(row);
      return { rows: [row] };
    }
    if (normalized.startsWith('INSERT INTO sales_order_items')) {
      const row = {
        id: params[0],
        sales_order_id: params[1],
        product_id: params[2],
        otc_item_id: params[3],
        item_type: params[4],
        barcode: params[5],
        product_name: params[6],
        mrp_paise: params[7],
        hsn_sac_code: params[8],
        gst_rate_bps: params[9],
        tax_inclusive: params[10],
        tax_paise: params[11],
        unit_price_paise: params[12],
        quantity: params[13],
        returned_quantity: 0,
        total_paise: params[14],
      };
      orderItems.push(row);
      return { rows: [row] };
    }
    if (normalized.startsWith('INSERT INTO sales_order_payments')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        business_id: params[2],
        sales_order_id: params[3],
        payment_method: params[4],
        amount_paise: Number(params[5]),
        tendered_paise: params[6],
        change_returned_paise: Number(params[7]),
        payment_state: params[8],
        external_reference: params[9],
        finance_account_id: params[10],
        finance_transaction_id: params[11],
        customer_payment_id: params[12],
        cashier_id: params[13],
        cashier_name: params[14],
        captured_at: params[15],
        failed_reason: null,
        created_at: params[16],
      };
      orderPayments.push(row);
      return { rows: [row] };
    }
    if (
      normalized.includes('FROM sales_order_payments p JOIN sales_orders so')
    ) {
      const leg = orderPayments.find(
        (l) => l.sales_order_id === params[1] && l.id === params[2],
      );
      if (!leg) return { rows: [] };
      const ord = orders.find((o) => o.id === leg.sales_order_id)!;
      return {
        rows: [
          {
            ...leg,
            order_number: ord.order_number,
            business_name: 'Market Express',
            customer_id: ord.customer_id,
            order_status: ord.status,
            total_paise: ord.total_paise,
            paid_paise: ord.paid_paise,
            amount_due_paise: ord.amount_due_paise,
            returned_paise: ord.returned_paise,
          },
        ],
      };
    }
    if (
      normalized.startsWith('UPDATE sales_order_payments SET payment_state')
    ) {
      const leg = orderPayments.find((l) => l.id === params[6]);
      if (leg) {
        leg.payment_state = params[0];
        if (params[1]) leg.external_reference = params[1];
        leg.failed_reason = params[2];
        if (params[4]) leg.finance_transaction_id = params[4];
      }
      return { rows: leg ? [leg] : [] };
    }
    if (
      normalized.includes('FROM sales_order_payments WHERE organization_id')
    ) {
      const ids = params[1] as string[];
      return {
        rows: orderPayments.filter((p) =>
          ids.includes(String(p.sales_order_id)),
        ),
      };
    }

    if (normalized.includes('FROM sales_orders so JOIN businesses b')) {
      const ord = orders.find((o) => o.id === params[1]);
      return { rows: ord ? [{ ...ord, business_name: 'Market Express' }] : [] };
    }
    if (
      normalized.includes('FROM sales_orders') &&
      normalized.includes('payment_status IN')
    ) {
      const rows = orders.filter(
        (o) =>
          o.customer_id === params[2] &&
          o.status === 'COMPLETED' &&
          (o.payment_status === 'UNPAID' ||
            o.payment_status === 'PARTIALLY_PAID'),
      );
      return { rows };
    }
    if (
      normalized.includes('FROM sales_orders') &&
      normalized.includes(' AND id = $3')
    ) {
      const ord = orders.find((o) => o.id === params[2]);
      return { rows: ord ? [ord] : [] };
    }
    if (
      normalized.includes('FROM sales_orders') &&
      normalized.includes(' AND id = $2')
    ) {
      const ord = orders.find((o) => o.id === params[1]);
      return { rows: ord ? [ord] : [] };
    }
    if (normalized.startsWith('UPDATE sales_orders SET paid_paise')) {
      const ord = orders.find((o) => o.id === params[4] || o.id === params[5]);
      if (ord) {
        ord.paid_paise = Number(params[0]);
        ord.amount_due_paise = Number(params[1]);
        ord.payment_status = params[2];
      }
      return { rows: [] };
    }
    if (normalized.startsWith('UPDATE sales_orders SET returned_paise')) {
      const ord = orders.find((o) => o.id === params[4]);
      if (ord) {
        ord.returned_paise = Number(params[0]);
        ord.amount_due_paise = Number(params[1]);
        ord.payment_status = params[2];
      }
      return { rows: [] };
    }

    if (
      normalized.includes('FROM sales_order_items WHERE sales_order_id = ANY')
    ) {
      const ids = params[0] as string[];
      return {
        rows: orderItems.filter((i) => ids.includes(String(i.sales_order_id))),
      };
    }
    if (
      normalized.includes('FROM sales_order_items WHERE sales_order_id = $1')
    ) {
      return {
        rows: orderItems.filter((i) => i.sales_order_id === params[0]),
      };
    }
    if (
      normalized.startsWith(
        'UPDATE sales_order_items SET returned_quantity = returned_quantity + $1',
      )
    ) {
      const line = orderItems.find((i) => i.id === params[1]);
      if (line) {
        line.returned_quantity =
          Number(line.returned_quantity ?? 0) + Number(params[0]);
      }
      return { rows: [] };
    }

    // Returns
    if (normalized.startsWith('INSERT INTO sales_returns')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        business_id: params[2],
        sales_order_id: params[3],
        credit_note_number: params[4],
        terminal_prefix: params[5],
        subtotal_paise: Number(params[6]),
        tax_paise: Number(params[7]),
        round_off_paise: Number(params[8]),
        total_refund_paise: Number(params[9]),
        refund_method: params[10],
        reason: params[13],
        status: 'COMPLETED',
        created_at: params[18],
      };
      salesReturns.push(row);
      return { rows: [row] };
    }
    if (normalized.startsWith('INSERT INTO sales_return_items')) {
      salesReturnItems.push({ id: params[0], sales_return_id: params[2] });
      return { rows: [] };
    }
    if (normalized.includes('FROM sales_returns')) {
      const ids = params[1] as string[];
      return {
        rows: salesReturns.filter((r) =>
          ids.includes(String(r.sales_order_id)),
        ),
      };
    }

    // Held orders
    if (normalized.startsWith('INSERT INTO pos_held_orders')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        business_id: params[2],
        cashier_id: params[3],
        cashier_name: params[4],
        customer_id: params[5],
        hold_label: params[6],
        items_json: JSON.parse(String(params[7])),
        discount_paise: Number(params[8]),
        tax_paise: Number(params[9]),
        customer_notes: params[10],
        status: 'HELD',
        resumed_order_id: null,
        created_at: '2026-12-15T12:00:00.000Z',
        updated_at: '2026-12-15T12:00:00.000Z',
      };
      heldOrders.push(row);
      return { rows: [row] };
    }
    if (
      normalized.includes('FROM pos_held_orders') &&
      normalized.includes('h.id = $3')
    ) {
      return {
        rows: heldOrders.filter(
          (h) => h.id === params[2] && h.status === 'HELD',
        ),
      };
    }
    if (normalized.includes('FROM pos_held_orders')) {
      return { rows: heldOrders.filter((h) => h.status === 'HELD') };
    }
    if (
      normalized.startsWith("UPDATE pos_held_orders SET status = 'RESUMED'")
    ) {
      const h = heldOrders.find((x) => x.id === params[3]);
      if (h && h.status === 'HELD') {
        h.status = 'RESUMED';
        h.resumed_order_id = params[0];
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (
      normalized.startsWith("UPDATE pos_held_orders SET status = 'CANCELLED'")
    ) {
      const h = heldOrders.find((x) => x.id === params[2]);
      if (!h || h.status !== 'HELD') return { rows: [] };
      h.status = 'CANCELLED';
      return { rows: [h] };
    }

    // Vendor bills & payments
    if (normalized.startsWith('INSERT INTO vendor_bills')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        business_id: params[2],
        property_id: params[3],
        bill_number: params[4],
        vendor_name: params[5],
        vendor_gstin: params[6],
        supplier_state_name: params[7],
        category: params[8],
        bill_date: params[9],
        due_date: params[10],
        subtotal_paise: Number(params[11]),
        tax_paise: Number(params[12]),
        cgst_paise: Number(params[13]),
        sgst_paise: Number(params[14]),
        igst_paise: Number(params[15]),
        itc_eligible: Boolean(params[16]),
        round_off_paise: Number(params[17]),
        total_paise: Number(params[18]),
        paid_paise: 0,
        amount_due_paise: Number(params[18]),
        payment_status: 'UNPAID',
        notes: params[19],
        created_at: '2026-12-15T12:00:00.000Z',
      };
      vendorBills.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (
      normalized.includes(
        'FROM vendor_bills WHERE organization_id = $1 AND id = $2',
      )
    ) {
      const vb = vendorBills.find((b) => b.id === params[1]);
      return { rows: vb ? [vb] : [] };
    }
    if (normalized.includes('FROM vendor_bills WHERE organization_id = $1')) {
      return { rows: vendorBills };
    }
    if (normalized.startsWith('INSERT INTO vendor_bill_payments')) {
      const row = {
        id: params[0],
        organization_id: params[1],
        vendor_bill_id: params[2],
        payment_date: params[3],
        amount_paise: Number(params[4]),
        payment_method: params[5],
        payment_state: params[6],
        external_reference: params[7],
        finance_account_id: params[8],
        finance_transaction_id: params[9],
        notes: params[11],
        created_at: '2026-12-15T12:00:00.000Z',
      };
      vendorBillPayments.push(row);
      return { rows: [row] };
    }
    if (
      normalized.includes('FROM vendor_bill_payments vbp JOIN vendor_bills vb')
    ) {
      const vp = vendorBillPayments.find(
        (p) => p.vendor_bill_id === params[1] && p.id === params[2],
      );
      if (!vp) return { rows: [] };
      const vb = vendorBills.find((b) => b.id === vp.vendor_bill_id)!;
      return {
        rows: [
          {
            ...vp,
            business_id: vb.business_id,
            property_id: vb.property_id,
            bill_number: vb.bill_number,
            vendor_name: vb.vendor_name,
            paid_paise: vb.paid_paise,
            amount_due_paise: vb.amount_due_paise,
          },
        ],
      };
    }
    if (
      normalized.includes('FROM vendor_bill_payments WHERE organization_id')
    ) {
      const ids = params[1] as string[];
      return {
        rows: vendorBillPayments.filter((p) =>
          ids.includes(String(p.vendor_bill_id)),
        ),
      };
    }
    if (normalized.startsWith('UPDATE vendor_bills SET paid_paise')) {
      const vb = vendorBills.find((b) => b.id === params[4]);
      if (vb) {
        vb.paid_paise = Number(params[0]);
        vb.amount_due_paise = Number(params[1]);
        vb.payment_status = params[2];
      }
      return { rows: [] };
    }
    if (
      normalized.startsWith('UPDATE vendor_bill_payments SET payment_state')
    ) {
      const vp = vendorBillPayments.find((p) => p.id === params[4]);
      if (vp) {
        vp.payment_state = params[0];
      }
      return { rows: [] };
    }

    return { rows: [] };
  };

  const client = { query: vi.fn(runSql) };
  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params: unknown[] = []) =>
        runSql(sql, params),
    ),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const config = {
    get: vi.fn(() => 'test-secret'),
  };
  const audit = {
    record: vi.fn(async (event: Record<string, unknown>) => {
      auditEvents.push(event);
    }),
  };
  const quotas = {
    lockQuotaSlot: vi.fn(async () => {}),
    assertCanCreate: vi.fn(async () => {}),
  };
  const funnel = {
    recordMilestone: vi.fn(async () => {}),
  };

  const cashiers = new PosCashiersService(
    db as never,
    config as never,
    audit as never,
  );
  const posService = new PosService(
    db as never,
    quotas as unknown as QuotasService,
    funnel as unknown as FunnelService,
    cashiers,
    audit as unknown as AuditService,
  );
  const ledgerService = new PosLedgerService(
    db as never,
    cashiers,
    audit as unknown as AuditService,
  );
  const expensesService = new ExpensesService(db as never);

  return {
    posService,
    ledgerService,
    expensesService,
    products,
    customers,
    orders,
    auditEvents,
    client,
  };
}

describe('Slice 2D unified payments data-model & workflows', () => {
  it('formats and allocates document-scoped & device-prefixed invoice series cleanly', async () => {
    expect(sanitizeTerminalPrefix(' tab-01 ')).toBe('TAB01');
    expect(sanitizeTerminalPrefix('')).toBe('ONLINE');
    expect(formatDocumentNumber('TAX_INVOICE', '2026-27', 4, 'ONLINE')).toBe(
      'INV-2026-27-000004',
    );
    expect(formatDocumentNumber('ESTIMATE', '2026-27', 2, 'POS-2')).toBe(
      'EST-POS2-2026-27-000002',
    );
    expect(formatDocumentNumber('CREDIT_NOTE', '2026-27', 1, 'T1')).toBe(
      'CN-T1-2026-27-000001',
    );
    expect(
      formatDocumentNumber('ADVANCE_RECEIPT', '2026-27', 3, 'ONLINE'),
    ).toBe('ADV-2026-27-000003');
    expect(computeRoundOffPaise(14955)).toBe(45);
    expect(computeRoundOffPaise(14945)).toBe(-45);

    const { client } = createSlice2DHarness();
    const date = new Date('2026-12-15T10:00:00Z');
    const a1 = await allocateDocumentNumberInTx(
      client as never,
      'org-1',
      'biz-1',
      'TAX_INVOICE',
      date,
      'ONLINE',
    );
    const e1 = await allocateDocumentNumberInTx(
      client as never,
      'org-1',
      'biz-1',
      'ESTIMATE',
      date,
      'TAB-1',
    );
    expect(a1.number).toBe('INV-2026-27-000001');
    expect(e1.number).toBe('EST-TAB1-2026-27-000001');
  });

  it('supports offline idempotency keys, split tenders, auto round-off, async PENDING -> CAPTURED legs, and customer advances', async () => {
    const { posService, ledgerService, products } = createSlice2DHarness();

    const customer = await ledgerService.createCustomer(
      'org-1',
      'biz-1',
      { name: 'Ramesh Traders', phone: '9876543210', creditLimitPaise: 50000 },
      OWNER_USER,
    );

    // Record ₹100 unallocated advance deposit first
    const advLedger = await ledgerService.recordCustomerPayment(
      'org-1',
      'biz-1',
      customer.id,
      {
        amountPaise: 10000,
        paymentMethod: 'UPI',
        paymentState: 'CAPTURED',
        notes: 'Advance deposit',
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(advLedger.customer.advanceBalancePaise).toBe(10000);

    // Checkout 1x Tata Tea (₹149.55) with autoRoundOff (+0.45 -> ₹150.00):
    // ₹50 Cash + ₹50 Advance + ₹50 Pending UPI
    const order = await posService.checkout(
      'org-1',
      'biz-1',
      {
        customerId: customer.id,
        documentType: 'TAX_INVOICE',
        terminalPrefix: 'TAB-2',
        clientIdempotencyKey: 'offline-uuid-123',
        autoRoundOff: true,
        payments: [
          { paymentMethod: 'CASH', amountPaise: 5000, tenderedPaise: 5000 },
          { paymentMethod: 'ADVANCE', amountPaise: 5000 },
          {
            paymentMethod: 'UPI',
            amountPaise: 5000,
            paymentState: 'PENDING',
            externalReference: 'UTR-PENDING-1',
          },
        ],
        items: [{ productId: 'prod-1', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );

    expect(order.documentType).toBe('TAX_INVOICE');
    expect(order.terminalPrefix).toBe('TAB2');
    expect(order.invoiceNumber).toBe('INV-TAB2-2026-27-000001');
    expect(order.roundOffPaise).toBe(45);
    expect(order.totalPaise).toBe(15000);
    expect(order.paidPaise).toBe(10000); // Cash + Advance captured
    expect(order.amountDuePaise).toBe(5000); // Pending UPI remains open due
    expect(order.paymentStatus).toBe('PARTIALLY_PAID');
    expect(order.paymentMethod).toBe('SPLIT');

    // Duplicate offline sync replay (identical payload, same idempotency
    // key) returns original order without deducting stock again
    const replay = await posService.checkout(
      'org-1',
      'biz-1',
      {
        customerId: customer.id,
        documentType: 'TAX_INVOICE',
        terminalPrefix: 'TAB-2',
        clientIdempotencyKey: 'offline-uuid-123',
        autoRoundOff: true,
        payments: [
          { paymentMethod: 'CASH', amountPaise: 5000, tenderedPaise: 5000 },
          { paymentMethod: 'ADVANCE', amountPaise: 5000 },
          {
            paymentMethod: 'UPI',
            amountPaise: 5000,
            paymentState: 'PENDING',
            externalReference: 'UTR-PENDING-1',
          },
        ],
        items: [{ productId: 'prod-1', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(replay.id).toBe(order.id);
    expect(products.get('prod-1')?.current_stock).toBe(19);

    // Transition PENDING UPI leg -> CAPTURED settles the open ₹50 due
    const pendingLeg = order.payments!.find(
      (l) => l.paymentState === 'PENDING',
    )!;
    const captured = await ledgerService.updateOrderPaymentState(
      'org-1',
      order.id,
      pendingLeg.id,
      { paymentState: 'CAPTURED', externalReference: 'UTR-OK-99' },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(captured.paymentState).toBe('CAPTURED');

    const settledOrder = await posService.getOrderById('org-1', order.id);
    expect(settledOrder.paidPaise).toBe(15000);
    expect(settledOrder.amountDuePaise).toBe(0);
    expect(settledOrder.paymentStatus).toBe('PAID');

    // Reject duplicate transition
    await expect(
      ledgerService.updateOrderPaymentState(
        'org-1',
        order.id,
        pendingLeg.id,
        { paymentState: 'FAILED' },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('allocates lump-sum credit payments across multiple open invoices FIFO and handles partial returns', async () => {
    const { posService, ledgerService, products } = createSlice2DHarness();

    const customer = await ledgerService.createCustomer(
      'org-1',
      'biz-1',
      { name: 'Sita Stores' },
      OWNER_USER,
    );

    // Create two ₹20 credit orders (2x snack packs each)
    const ordA = await posService.checkout(
      'org-1',
      'biz-1',
      {
        customerId: customer.id,
        paymentMethod: 'CREDIT',
        postToLedger: false,
        items: [{ productId: 'prod-2', quantity: 2 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    const ordB = await posService.checkout(
      'org-1',
      'biz-1',
      {
        customerId: customer.id,
        paymentMethod: 'CREDIT',
        postToLedger: false,
        items: [{ productId: 'prod-2', quantity: 2 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );

    // Lump-sum ₹30 collection with autoAllocateOldest pays all of ordA (₹20) and half of ordB (₹10)
    const ledger = await ledgerService.recordCustomerPayment(
      'org-1',
      'biz-1',
      customer.id,
      {
        amountPaise: 3000,
        paymentMethod: 'CASH',
        autoAllocateOldest: true,
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );

    expect(ledger.customer.outstandingCreditPaise).toBe(1000);
    const updatedA = await posService.getOrderById('org-1', ordA.id);
    const updatedB = await posService.getOrderById('org-1', ordB.id);
    expect(updatedA.paymentStatus).toBe('PAID');
    expect(updatedB.paymentStatus).toBe('PARTIALLY_PAID');
    expect(updatedB.amountDuePaise).toBe(1000);

    // Partial return of 1x Parle-G (₹10) on ordB via CREDIT_ADJUSTMENT closes the remaining ₹10 due & restocks 1 unit
    const stockBefore = products.get('prod-2')!.current_stock;
    const ret = await ledgerService.createPartialReturn(
      'org-1',
      ordB.id,
      {
        items: [{ salesOrderItemId: ordB.items[0].id, quantity: 1 }],
        refundMethod: 'CREDIT_ADJUSTMENT',
        reason: '1 packet crushed',
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(ret.creditNoteNumber).toBe('CN-2026-27-000001');
    expect(ret.totalRefundPaise).toBe(1000);
    expect(products.get('prod-2')!.current_stock).toBe(stockBefore + 1);

    const postReturnB = await posService.getOrderById('org-1', ordB.id);
    expect(postReturnB.amountDuePaise).toBe(0);
    expect(postReturnB.paymentStatus).toBe('PAID');

    // Guard against returning more than remaining quantity (2 - 1 = 1 left)
    await expect(
      ledgerService.createPartialReturn(
        'org-1',
        ordB.id,
        {
          items: [{ salesOrderItemId: ordB.items[0].id, quantity: 2 }],
          refundMethod: 'CASH',
          reason: 'Over-return attempt',
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('parks, resumes, and closes held orders + tracks partial vendor bill settlements', async () => {
    const { posService, ledgerService, expensesService } =
      createSlice2DHarness();

    const held = await ledgerService.createHeldOrder(
      'org-1',
      'biz-1',
      {
        holdLabel: 'Counter 1 - Sharma ji',
        items: [{ productId: 'prod-2', quantity: 3 }],
      },
      undefined,
      OWNER_USER,
    );
    expect((await ledgerService.listHeldOrders('org-1', 'biz-1')).length).toBe(
      1,
    );

    const resumed = await ledgerService.resumeHeldOrder(
      'org-1',
      'biz-1',
      held.id,
    );
    expect(resumed.holdLabel).toBe('Counter 1 - Sharma ji');

    await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        cashTenderedPaise: 3000,
        postToLedger: false,
        resumedHoldId: held.id,
        items: [{ productId: 'prod-2', quantity: 3 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect((await ledgerService.listHeldOrders('org-1', 'biz-1')).length).toBe(
      0,
    );

    // Vendor bill with partial settlement & PENDING -> CAPTURED leg
    const bill = await expensesService.createVendorBill(
      'org-1',
      'biz-1',
      {
        billNumber: 'SUP-2026-88',
        vendorName: 'Metro Wholesale',
        billDate: '2026-12-15',
        subtotalPaise: 49940,
        taxPaise: 0,
        autoRoundOff: true,
      },
      OWNER_USER.userId,
    );
    expect(bill.totalPaise).toBe(49900);
    expect(bill.roundOffPaise).toBe(-40);
    expect(bill.paymentStatus).toBe('UNPAID');

    const partial = await expensesService.recordVendorBillPayment(
      'org-1',
      bill.id,
      {
        amountPaise: 20000,
        paymentMethod: 'CASH',
        paymentState: 'CAPTURED',
        postToLedger: false,
      },
      OWNER_USER.userId,
    );
    expect(partial.paidPaise).toBe(20000);
    expect(partial.amountDuePaise).toBe(29900);
    expect(partial.paymentStatus).toBe('PARTIALLY_PAID');

    const pendingBillPay = await expensesService.recordVendorBillPayment(
      'org-1',
      bill.id,
      {
        amountPaise: 29900,
        paymentMethod: 'UPI',
        paymentState: 'PENDING',
        postToLedger: false,
      },
      OWNER_USER.userId,
    );
    expect(pendingBillPay.paymentStatus).toBe('PARTIALLY_PAID');

    const settled = await expensesService.updateVendorBillPaymentState(
      'org-1',
      bill.id,
      pendingBillPay.payments![1].id,
      { paymentState: 'CAPTURED', postToLedger: false },
      OWNER_USER.userId,
    );
    expect(settled.amountDuePaise).toBe(0);
    expect(settled.paymentStatus).toBe('PAID');
  });

  it('rejects partial return without Manager PIN if active manager exists and succeeds with Manager PIN', async () => {
    const { posService, ledgerService } = createSlice2DHarness({
      withManager: true,
    });

    const ord = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        cashTenderedPaise: 2000,
        items: [{ productId: 'prod-2', quantity: 2 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );

    await expect(
      ledgerService.createPartialReturn(
        'org-1',
        ord.id,
        {
          items: [{ salesOrderItemId: ord.items[0].id, quantity: 1 }],
          refundMethod: 'CASH',
          reason: 'Returned',
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(ForbiddenException);

    const ret = await ledgerService.createPartialReturn(
      'org-1',
      ord.id,
      {
        items: [{ salesOrderItemId: ord.items[0].id, quantity: 1 }],
        refundMethod: 'CASH',
        reason: 'Returned with manager PIN',
        managerOverrideCashierId: 'mgr-1',
        managerOverridePin: '9988',
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(ret.overrideByCashierName).toBe('Rohan Manager');
    expect(ret.totalRefundPaise).toBe(1000);
  });

  it('estimates are quotations (no stock/legs) and SPLIT without legs is rejected', async () => {
    const { posService, ledgerService, products } = createSlice2DHarness();

    await expect(
      posService.checkout(
        'org-1',
        'biz-1',
        {
          paymentMethod: 'SPLIT',
          items: [{ productId: 'prod-2', quantity: 1 }],
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(BadRequestException);

    const est = await posService.checkout(
      'org-1',
      'biz-1',
      {
        documentType: 'ESTIMATE',
        paymentMethod: 'CASH',
        items: [{ productId: 'prod-1', quantity: 2 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(est.documentType).toBe('ESTIMATE');
    expect(est.invoiceNumber).toContain('EST-');
    expect(est.payments).toEqual([]);
    expect(est.paidPaise).toBe(0);
    expect(products.get('prod-1')?.current_stock).toBe(20);

    await expect(
      ledgerService.createPartialReturn(
        'org-1',
        est.id,
        {
          items: [{ salesOrderItemId: est.items[0].id, quantity: 1 }],
          refundMethod: 'CASH',
          reason: 'Quote returned',
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('cash refunds cannot exceed amount paid and refunds prorate order discount', async () => {
    const { posService, ledgerService } = createSlice2DHarness();

    const creditOrder = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CREDIT',
        items: [{ productId: 'prod-2', quantity: 2 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(creditOrder.paidPaise).toBe(0);

    await expect(
      ledgerService.createPartialReturn(
        'org-1',
        creditOrder.id,
        {
          items: [{ salesOrderItemId: creditOrder.items[0].id, quantity: 1 }],
          refundMethod: 'CASH',
          reason: 'Cash back on unpaid credit bill',
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(BadRequestException);

    const adj = await ledgerService.createPartialReturn(
      'org-1',
      creditOrder.id,
      {
        items: [{ salesOrderItemId: creditOrder.items[0].id, quantity: 1 }],
        refundMethod: 'CREDIT_ADJUSTMENT',
        reason: 'Returned against open due',
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(adj.totalRefundPaise).toBe(1000);

    // 2 x ₹10.00 = ₹20.00 subtotal, ₹5.00 discount -> ₹15.00 paid.
    // Returning one unit must refund ₹7.50 (discount prorated), not ₹10.00.
    const paidOrder = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        cashTenderedPaise: 1500,
        discountPaise: 500,
        items: [{ productId: 'prod-2', quantity: 2 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    const ret = await ledgerService.createPartialReturn(
      'org-1',
      paidOrder.id,
      {
        items: [{ salesOrderItemId: paidOrder.items[0].id, quantity: 1 }],
        refundMethod: 'CASH',
        reason: 'One unit back',
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(ret.totalRefundPaise).toBe(750);
  });

  it('rejects idempotency-key reuse with a different payload instead of returning the old order', async () => {
    const { posService, products } = createSlice2DHarness();

    const first = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        cashTenderedPaise: 1000,
        clientIdempotencyKey: 'offline-uuid-777',
        items: [{ productId: 'prod-2', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(products.get('prod-2')?.current_stock).toBe(39);

    // Same key, edited cart (quantity 2) — must conflict, not replay.
    await expect(
      posService.checkout(
        'org-1',
        'biz-1',
        {
          paymentMethod: 'CASH',
          cashTenderedPaise: 2000,
          clientIdempotencyKey: 'offline-uuid-777',
          items: [{ productId: 'prod-2', quantity: 2 }],
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(ConflictException);
    expect(products.get('prod-2')?.current_stock).toBe(39);

    // Identical retry still replays the original order.
    const replay = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        cashTenderedPaise: 1000,
        clientIdempotencyKey: 'offline-uuid-777',
        items: [{ productId: 'prod-2', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(replay.id).toBe(first.id);
    expect(products.get('prod-2')?.current_stock).toBe(39);
  });

  it('daily summary excludes ESTIMATE quotations from sales totals', async () => {
    const { posService } = createSlice2DHarness();

    await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        items: [{ productId: 'prod-2', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    await posService.checkout(
      'org-1',
      'biz-1',
      {
        documentType: 'ESTIMATE',
        paymentMethod: 'CASH',
        items: [{ productId: 'prod-2', quantity: 3 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );

    const summary = await posService.getDailySummary(
      'org-1',
      'biz-1',
      '2026-12-15',
    );
    expect(summary.completedOrdersCount).toBe(1);
    expect(summary.netSalesPaise).toBe(1000);
    expect(summary.byPaymentMethod.CASH).toEqual({
      count: 1,
      totalPaise: 1000,
    });
    expect(summary.byItem).toEqual([
      expect.objectContaining({ productName: 'Parle-G', quantitySold: 1 }),
    ]);
  });

  it('advance-credit refunds on unpaid credit orders are rejected', async () => {
    const { posService, ledgerService } = createSlice2DHarness();

    const customer = await ledgerService.createCustomer(
      'org-1',
      'biz-1',
      { name: 'Meena Stores', phone: '9000000001' },
      OWNER_USER,
    );
    const creditOrder = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CREDIT',
        customerId: customer.id,
        items: [{ productId: 'prod-2', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(creditOrder.paidPaise).toBe(0);

    await expect(
      ledgerService.createPartialReturn(
        'org-1',
        creditOrder.id,
        {
          items: [{ salesOrderItemId: creditOrder.items[0].id, quantity: 1 }],
          refundMethod: 'ADVANCE_CREDIT',
          reason: 'Advance credit on unpaid bill',
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
