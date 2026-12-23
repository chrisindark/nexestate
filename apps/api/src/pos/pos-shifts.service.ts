import crypto from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getTodayKolkata } from '../common/date.util.js';
import type {
  CashDrawerKickAck,
  PosShift,
  PosShiftListResponse,
  PosShiftStatus,
  PrintReceiptAck,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { PosCashiersService } from './pos-cashiers.service.js';
import type {
  CloseShiftDto,
  KickCashDrawerDto,
  ListShiftsQueryDto,
  OpenShiftDto,
  RecordPrintDto,
} from './dto/shift.dto.js';

interface PosShiftRow {
  id: string;
  organization_id: string;
  business_id: string;
  shift_number: string;
  terminal_label: string;
  opened_by_cashier_id: string | null;
  opened_by_cashier_name: string | null;
  closed_by_cashier_id: string | null;
  closed_by_cashier_name: string | null;
  opened_by_user_id: string | null;
  closed_by_user_id: string | null;
  opening_float_paise: string | number;
  expected_cash_paise: string | number;
  counted_cash_paise: string | number | null;
  variance_paise: string | number | null;
  cash_sales_paise: string | number;
  upi_sales_paise: string | number;
  card_sales_paise: string | number;
  credit_sales_paise: string | number;
  cash_collections_paise: string | number;
  cash_refunds_paise: string | number;
  cash_expenses_paise: string | number;
  cash_vendor_payments_paise: string | number;
  status: PosShiftStatus;
  opening_notes: string | null;
  closing_notes: string | null;
  opened_at: Date | string;
  closed_at: Date | string | null;
}

interface ShiftDrawerTotals {
  cashSalesPaise: number;
  upiSalesPaise: number;
  cardSalesPaise: number;
  creditSalesPaise: number;
  cashCollectionsPaise: number;
  cashRefundsPaise: number;
  cashExpensesPaise: number;
  cashVendorPaymentsPaise: number;
  expectedCashPaise: number;
}

const SHIFT_COLUMNS = `
  id, organization_id, business_id, shift_number, terminal_label,
  opened_by_cashier_id, opened_by_cashier_name,
  closed_by_cashier_id, closed_by_cashier_name,
  opened_by_user_id, closed_by_user_id,
  opening_float_paise, expected_cash_paise, counted_cash_paise, variance_paise,
  cash_sales_paise, upi_sales_paise, card_sales_paise, credit_sales_paise,
  cash_collections_paise, cash_refunds_paise, cash_expenses_paise, cash_vendor_payments_paise,
  status, opening_notes, closing_notes, opened_at, closed_at
`;

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function getTodayKolkataCompact(): string {
  return getTodayKolkata().replaceAll('-', '');
}

function mapShiftRow(
  row: PosShiftRow,
  liveTotals?: ShiftDrawerTotals,
): PosShift {
  const openingFloatPaise = Number(row.opening_float_paise ?? 0);
  const countedCashPaise =
    row.counted_cash_paise !== null && row.counted_cash_paise !== undefined
      ? Number(row.counted_cash_paise)
      : null;
  const variancePaise =
    row.variance_paise !== null && row.variance_paise !== undefined
      ? Number(row.variance_paise)
      : null;

  return {
    id: row.id,
    organizationId: row.organization_id,
    businessId: row.business_id,
    shiftNumber: row.shift_number,
    terminalLabel: row.terminal_label,
    openedByCashierId: row.opened_by_cashier_id,
    openedByCashierName: row.opened_by_cashier_name,
    closedByCashierId: row.closed_by_cashier_id,
    closedByCashierName: row.closed_by_cashier_name,
    openedByUserId: row.opened_by_user_id,
    closedByUserId: row.closed_by_user_id,
    openingFloatPaise,
    expectedCashPaise: liveTotals
      ? liveTotals.expectedCashPaise
      : Number(row.expected_cash_paise ?? openingFloatPaise),
    countedCashPaise,
    variancePaise,
    cashSalesPaise: liveTotals
      ? liveTotals.cashSalesPaise
      : Number(row.cash_sales_paise ?? 0),
    upiSalesPaise: liveTotals
      ? liveTotals.upiSalesPaise
      : Number(row.upi_sales_paise ?? 0),
    cardSalesPaise: liveTotals
      ? liveTotals.cardSalesPaise
      : Number(row.card_sales_paise ?? 0),
    creditSalesPaise: liveTotals
      ? liveTotals.creditSalesPaise
      : Number(row.credit_sales_paise ?? 0),
    cashCollectionsPaise: liveTotals
      ? liveTotals.cashCollectionsPaise
      : Number(row.cash_collections_paise ?? 0),
    cashRefundsPaise: liveTotals
      ? liveTotals.cashRefundsPaise
      : Number(row.cash_refunds_paise ?? 0),
    cashExpensesPaise: liveTotals
      ? liveTotals.cashExpensesPaise
      : Number(row.cash_expenses_paise ?? 0),
    cashVendorPaymentsPaise: liveTotals
      ? liveTotals.cashVendorPaymentsPaise
      : Number(row.cash_vendor_payments_paise ?? 0),
    status: row.status,
    openingNotes: row.opening_notes,
    closingNotes: row.closing_notes,
    openedAt: toIso(row.opened_at) ?? new Date().toISOString(),
    closedAt: toIso(row.closed_at),
  };
}

@Injectable()
export class PosShiftsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cashiers: PosCashiersService,
    private readonly audit: AuditService,
  ) {}

  private normalizeTerminalLabel(label?: string): string {
    const trimmed = label?.trim();
    return trimmed ? trimmed.toUpperCase() : 'DEFAULT';
  }

  private async assertBusinessExistsInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
    forUpdate = false,
  ): Promise<void> {
    const lockClause = forUpdate ? 'FOR UPDATE' : '';
    const res = await client.query<{ id: string }>(
      `SELECT id FROM businesses
       WHERE organization_id = $1 AND id = $2
       LIMIT 1 ${lockClause}`,
      [orgId, businessId],
    );
    if (!res.rows[0]) {
      throw new NotFoundException(`Business with ID '${businessId}' not found`);
    }
  }

  async computeShiftDrawerTotalsInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
    shift: Pick<
      PosShiftRow,
      'id' | 'opening_float_paise' | 'opened_at' | 'closed_at'
    >,
    endAtOverride?: Date,
  ): Promise<ShiftDrawerTotals> {
    const openedAtIso = toIso(shift.opened_at) ?? new Date().toISOString();
    const endAtIso = endAtOverride?.toISOString() ?? toIso(shift.closed_at);
    const hasEndBound = Boolean(endAtIso);

    // Money is attributed to the shift in which it was physically
    // captured, not the shift that rang the order: a PENDING cash leg
    // captured after its order's shift closed belongs to the shift open
    // at capture time. With at most one OPEN shift per business
    // (migration 038) these capture windows are disjoint, so nothing is
    // double-counted or lost. Legacy backfilled legs carry
    // captured_at = order created_at (migration 034), so the window also
    // covers pre-shift orders correctly.
    const salesRes = await client.query<{
      cashSalesPaise: string | number;
      upiSalesPaise: string | number;
      cardSalesPaise: string | number;
      creditSalesPaise: string | number;
    }>(
      `SELECT
         COALESCE(SUM(p.amount_paise) FILTER (WHERE p.payment_method = 'CASH' AND p.payment_state = 'CAPTURED'), 0)::bigint AS "cashSalesPaise",
         COALESCE(SUM(p.amount_paise) FILTER (WHERE p.payment_method = 'UPI' AND p.payment_state = 'CAPTURED'), 0)::bigint AS "upiSalesPaise",
         COALESCE(SUM(p.amount_paise) FILTER (WHERE p.payment_method = 'CARD' AND p.payment_state = 'CAPTURED'), 0)::bigint AS "cardSalesPaise",
         COALESCE(SUM(p.amount_paise) FILTER (WHERE p.payment_method = 'CREDIT' AND p.payment_state = 'CAPTURED'), 0)::bigint AS "creditSalesPaise"
       FROM sales_orders so
       JOIN sales_order_payments p ON p.sales_order_id = so.id
       WHERE so.organization_id = $1
         AND so.business_id = $2
         AND so.status = 'COMPLETED'
         AND COALESCE(so.document_type, 'TAX_INVOICE') != 'ESTIMATE'
         AND COALESCE(p.captured_at, so.created_at) >= $3::timestamptz${
           hasEndBound
             ? ' AND COALESCE(p.captured_at, so.created_at) <= $4::timestamptz'
             : ''
         }`,
      hasEndBound
        ? [orgId, businessId, openedAtIso, endAtIso]
        : [orgId, businessId, openedAtIso],
    );
    const sales = salesRes.rows[0];

    const timeParams = hasEndBound
      ? [orgId, businessId, openedAtIso, endAtIso]
      : [orgId, businessId, openedAtIso];
    const upperClause = hasEndBound ? ' AND created_at <= $4::timestamptz' : '';
    const capturedUpperClause = hasEndBound
      ? ' AND COALESCE(captured_at, created_at) <= $4::timestamptz'
      : '';
    const vbpUpperClause = hasEndBound
      ? ' AND vbp.created_at <= $4::timestamptz'
      : '';

    // Collections attribute at capture time (a receipt recorded PENDING in
    // one shift and captured in the next moves the cash in the next one).
    const collectionsRes = await client.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS total
       FROM pos_customer_payments
       WHERE organization_id = $1
         AND business_id = $2
         AND payment_method = 'CASH'
         AND payment_state = 'CAPTURED'
         AND status = 'POSTED'
         AND COALESCE(captured_at, created_at) >= $3::timestamptz${capturedUpperClause}`,
      timeParams,
    );

    const refundsRes = await client.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(total_refund_paise), 0)::bigint AS total
       FROM sales_returns
       WHERE organization_id = $1
         AND business_id = $2
         AND refund_method = 'CASH'
         AND status = 'COMPLETED'
         AND created_at >= $3::timestamptz${upperClause}`,
      timeParams,
    );

    const expensesRes = await client.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS total
       FROM shop_expenses
       WHERE organization_id = $1
         AND business_id = $2
         AND payment_mode = 'CASH'
         AND created_at >= $3::timestamptz${upperClause}`,
      timeParams,
    );

    const vendorRes = await client.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(vbp.amount_paise), 0)::bigint AS total
       FROM vendor_bill_payments vbp
       JOIN vendor_bills vb ON vb.id = vbp.vendor_bill_id
       WHERE vbp.organization_id = $1
         AND vb.business_id = $2
         AND vbp.payment_method = 'CASH'
         AND vbp.payment_state = 'CAPTURED'
         AND vbp.created_at >= $3::timestamptz${vbpUpperClause}`,
      timeParams,
    );

    const openingFloatPaise = Number(shift.opening_float_paise ?? 0);
    const cashSalesPaise = Number(sales?.cashSalesPaise ?? 0);
    const upiSalesPaise = Number(sales?.upiSalesPaise ?? 0);
    const cardSalesPaise = Number(sales?.cardSalesPaise ?? 0);
    const creditSalesPaise = Number(sales?.creditSalesPaise ?? 0);
    const cashCollectionsPaise = Number(collectionsRes.rows[0]?.total ?? 0);
    const cashRefundsPaise = Number(refundsRes.rows[0]?.total ?? 0);
    const cashExpensesPaise = Number(expensesRes.rows[0]?.total ?? 0);
    const cashVendorPaymentsPaise = Number(vendorRes.rows[0]?.total ?? 0);

    const movementsRes = await client.query<{
      cashIn: string | number;
      cashOut: string | number;
    }>(
      `SELECT
         COALESCE(SUM(amount_paise) FILTER (WHERE direction = 'in'), 0)::bigint AS "cashIn",
         COALESCE(SUM(amount_paise) FILTER (WHERE direction = 'out'), 0)::bigint AS "cashOut"
       FROM public.pos_cash_movements
       WHERE organization_id = $1 AND shift_id = $2`,
      [orgId, shift.id],
    );
    const cashInPaise = Number(movementsRes.rows[0]?.cashIn ?? 0);
    const cashOutPaise = Number(movementsRes.rows[0]?.cashOut ?? 0);

    const expectedCashPaise =
      openingFloatPaise +
      cashSalesPaise +
      cashCollectionsPaise +
      cashInPaise -
      cashOutPaise -
      cashRefundsPaise -
      cashExpensesPaise -
      cashVendorPaymentsPaise;

    return {
      cashSalesPaise,
      upiSalesPaise,
      cardSalesPaise,
      creditSalesPaise,
      cashCollectionsPaise,
      cashRefundsPaise,
      cashExpensesPaise,
      cashVendorPaymentsPaise,
      expectedCashPaise,
    };
  }

  async listShifts(
    orgId: string,
    businessId: string,
    query?: ListShiftsQueryDto,
  ): Promise<PosShiftListResponse> {
    const limit = query?.limit ?? 20;
    const terminalLabel = query?.terminalLabel
      ? this.normalizeTerminalLabel(query.terminalLabel)
      : null;

    return this.db.tenantTransaction(orgId, async (client) => {
      await this.assertBusinessExistsInTx(client, orgId, businessId);

      const listRes = await client.query<PosShiftRow>(
        terminalLabel
          ? `SELECT ${SHIFT_COLUMNS}
             FROM pos_shifts
             WHERE organization_id = $1 AND business_id = $2 AND terminal_label = $3
             ORDER BY opened_at DESC, id DESC
             LIMIT $4`
          : `SELECT ${SHIFT_COLUMNS}
             FROM pos_shifts
             WHERE organization_id = $1 AND business_id = $2
             ORDER BY opened_at DESC, id DESC
             LIMIT $3`,
        terminalLabel
          ? [orgId, businessId, terminalLabel, limit]
          : [orgId, businessId, limit],
      );

      let activeRow = listRes.rows.find((r) => r.status === 'OPEN') ?? null;
      if (!activeRow) {
        const openRes = await client.query<PosShiftRow>(
          terminalLabel
            ? `SELECT ${SHIFT_COLUMNS}
               FROM pos_shifts
               WHERE organization_id = $1 AND business_id = $2 AND status = 'OPEN' AND terminal_label = $3
               ORDER BY opened_at DESC LIMIT 1`
            : `SELECT ${SHIFT_COLUMNS}
               FROM pos_shifts
               WHERE organization_id = $1 AND business_id = $2 AND status = 'OPEN'
               ORDER BY opened_at DESC LIMIT 1`,
          terminalLabel
            ? [orgId, businessId, terminalLabel]
            : [orgId, businessId],
        );
        activeRow = openRes.rows[0] ?? null;
      }

      let liveTotals: ShiftDrawerTotals | undefined;
      if (activeRow) {
        liveTotals = await this.computeShiftDrawerTotalsInTx(
          client,
          orgId,
          businessId,
          activeRow,
        );
      }

      const activeShift = activeRow ? mapShiftRow(activeRow, liveTotals) : null;
      const shifts = listRes.rows.map((row) =>
        row.id === activeShift?.id ? activeShift : mapShiftRow(row),
      );

      return { activeShift, shifts };
    });
  }

  async openShift(
    orgId: string,
    businessId: string,
    dto: OpenShiftDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<PosShift> {
    const terminalLabel = this.normalizeTerminalLabel(dto.terminalLabel);
    const openedAt = new Date().toISOString();

    return this.db.tenantTransaction(orgId, async (client) => {
      await this.assertBusinessExistsInTx(client, orgId, businessId, true);

      const { cashier } = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        options?.cashierToken,
        true,
      );

      // One OPEN shift per business (migration 038): drawer totals are
      // business-wide, so concurrent terminal shifts would double-count.
      const existingOpen = await client.query<{
        id: string;
        shift_number: string;
        terminal_label: string;
      }>(
        `SELECT id, shift_number, terminal_label
         FROM pos_shifts
         WHERE organization_id = $1
           AND business_id = $2
           AND status = 'OPEN'
         LIMIT 1`,
        [orgId, businessId],
      );
      if (existingOpen.rows[0]) {
        throw new ConflictException(
          `Shift '${existingOpen.rows[0].shift_number}' is already open on terminal '${existingOpen.rows[0].terminal_label}'. Close it before opening a new shift.`,
        );
      }

      const dateTag = getTodayKolkataCompact();
      const seqRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM pos_shifts
         WHERE organization_id = $1
           AND business_id = $2
           AND shift_number LIKE $3`,
        [orgId, businessId, `SH-${dateTag}-%`],
      );
      const seq = Number(seqRes.rows[0]?.cnt ?? 0) + 1;
      const shiftNumber = `SH-${dateTag}-${String(seq).padStart(3, '0')}`;
      const shiftId = `shf-${crypto.randomUUID().replace(/-/g, '').slice(0, 28)}`;

      const insertRes = await client.query<PosShiftRow>(
        `INSERT INTO pos_shifts (
           id, organization_id, business_id, shift_number, terminal_label,
           opened_by_cashier_id, opened_by_cashier_name, opened_by_user_id,
           opening_float_paise, expected_cash_paise, status, opening_notes, opened_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'OPEN', $10, $11)
         RETURNING ${SHIFT_COLUMNS}`,
        [
          shiftId,
          orgId,
          businessId,
          shiftNumber,
          terminalLabel,
          cashier?.cashierId ?? null,
          cashier?.displayName ?? null,
          actorId ?? null,
          dto.openingFloatPaise,
          dto.openingNotes?.trim() || null,
          openedAt,
        ],
      );

      const mapped = mapShiftRow(insertRes.rows[0]);

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.shift.opened',
        organizationId: orgId,
        user: options?.user,
        actorUserId: actorId ?? undefined,
        resourceType: 'pos_shift',
        resourceId: mapped.id,
        metadata: {
          businessId,
          shiftNumber: mapped.shiftNumber,
          terminalLabel: mapped.terminalLabel,
          openingFloatPaise: mapped.openingFloatPaise,
          cashierId: mapped.openedByCashierId ?? null,
          cashierName: mapped.openedByCashierName ?? null,
        },
      });

      return mapped;
    });
  }

  async closeShift(
    orgId: string,
    businessId: string,
    shiftId: string,
    dto: CloseShiftDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<PosShift> {
    const closedAt = new Date();

    return this.db.tenantTransaction(orgId, async (client) => {
      await this.assertBusinessExistsInTx(client, orgId, businessId);

      const { cashier } = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        options?.cashierToken,
        true,
      );

      const existingRes = await client.query<PosShiftRow>(
        `SELECT ${SHIFT_COLUMNS}
         FROM pos_shifts
         WHERE organization_id = $1 AND business_id = $2 AND id = $3
         FOR UPDATE`,
        [orgId, businessId, shiftId],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new NotFoundException(`Shift '${shiftId}' not found`);
      }
      if (existing.status === 'CLOSED') {
        throw new ConflictException(
          `Shift '${existing.shift_number}' is already closed`,
        );
      }

      const totals = await this.computeShiftDrawerTotalsInTx(
        client,
        orgId,
        businessId,
        existing,
        closedAt,
      );
      const variancePaise = dto.countedCashPaise - totals.expectedCashPaise;

      const updateRes = await client.query<PosShiftRow>(
        `UPDATE pos_shifts
         SET status = 'CLOSED',
             closed_by_cashier_id = $4,
             closed_by_cashier_name = $5,
             closed_by_user_id = $6,
             expected_cash_paise = $7,
             counted_cash_paise = $8,
             variance_paise = $9,
             cash_sales_paise = $10,
             upi_sales_paise = $11,
             card_sales_paise = $12,
             credit_sales_paise = $13,
             cash_collections_paise = $14,
             cash_refunds_paise = $15,
             cash_expenses_paise = $16,
             cash_vendor_payments_paise = $17,
             closing_notes = $18,
             closed_at = $19,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND business_id = $2 AND id = $3
         RETURNING ${SHIFT_COLUMNS}`,
        [
          orgId,
          businessId,
          shiftId,
          cashier?.cashierId ?? null,
          cashier?.displayName ?? null,
          actorId ?? null,
          totals.expectedCashPaise,
          dto.countedCashPaise,
          variancePaise,
          totals.cashSalesPaise,
          totals.upiSalesPaise,
          totals.cardSalesPaise,
          totals.creditSalesPaise,
          totals.cashCollectionsPaise,
          totals.cashRefundsPaise,
          totals.cashExpensesPaise,
          totals.cashVendorPaymentsPaise,
          dto.closingNotes?.trim() || null,
          closedAt.toISOString(),
        ],
      );

      const mapped = mapShiftRow(updateRes.rows[0]);

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.shift.closed',
        organizationId: orgId,
        user: options?.user,
        actorUserId: actorId ?? undefined,
        resourceType: 'pos_shift',
        resourceId: mapped.id,
        metadata: {
          businessId,
          shiftNumber: mapped.shiftNumber,
          terminalLabel: mapped.terminalLabel,
          openingFloatPaise: mapped.openingFloatPaise,
          expectedCashPaise: mapped.expectedCashPaise,
          countedCashPaise: mapped.countedCashPaise ?? null,
          variancePaise: mapped.variancePaise ?? null,
          cashierId: mapped.closedByCashierId ?? null,
          cashierName: mapped.closedByCashierName ?? null,
        },
      });

      return mapped;
    });
  }

  async recordReceiptPrint(
    orgId: string,
    orderId: string,
    dto: RecordPrintDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<PrintReceiptAck> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const orderRes = await client.query<{
        id: string;
        business_id: string;
        order_number: string;
        status: string;
        receipt_print_count: number | string;
        last_printed_at: Date | string | null;
        last_print_attempt_id: string | null;
        last_print_attempt_outcome: string | null;
      }>(
        `SELECT id, business_id, order_number, status, receipt_print_count,
                last_printed_at, last_print_attempt_id, last_print_attempt_outcome
         FROM sales_orders
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE`,
        [orgId, orderId],
      );
      const order = orderRes.rows[0];
      if (!order) {
        throw new NotFoundException(`Sales order '${orderId}' not found`);
      }
      if (order.status === 'VOIDED') {
        throw new ConflictException(
          'Cannot record a receipt print for a voided order.',
        );
      }

      const { cashier } = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        order.business_id,
        options?.cashierToken,
        true,
      );

      const outcome = dto.outcome ?? 'RESERVED';
      const attemptId = dto.attemptId?.trim() || null;
      const currentCount = Number(order.receipt_print_count ?? 0);
      const sameAttempt = Boolean(
        attemptId && attemptId === order.last_print_attempt_id,
      );
      const storedOutcome = order.last_print_attempt_outcome;

      const auditPrint = async (
        action: string,
        receiptPrintCount: number,
        attemptOutcome: string,
      ) => {
        await this.audit.record({
          client,
          category: 'pos',
          action,
          organizationId: orgId,
          user: options?.user,
          actorUserId: actorId ?? undefined,
          resourceType: 'sales_order',
          resourceId: order.id,
          metadata: {
            businessId: order.business_id,
            orderNumber: order.order_number,
            receiptPrintCount,
            isDuplicate: receiptPrintCount > 1,
            transport: dto.transport ?? 'browser',
            view: dto.view ?? 'invoice',
            attemptId,
            attemptOutcome,
            cashierId: cashier?.cashierId ?? null,
            cashierName: cashier?.displayName ?? null,
          },
        });
      };

      let resultingCount = currentCount;
      let resultingOutcome: string | null = storedOutcome;
      let lastPrintedAt =
        toIso(order.last_printed_at) ?? new Date().toISOString();

      const applyUpdate = async (sql: string, params: unknown[]) => {
        const res = await client.query<{
          receipt_print_count: number | string;
          last_printed_at: Date | string | null;
        }>(sql, params);
        resultingCount = Number(
          res.rows[0]?.receipt_print_count ?? resultingCount,
        );
        lastPrintedAt = toIso(res.rows[0]?.last_printed_at) ?? lastPrintedAt;
      };

      if (
        sameAttempt &&
        storedOutcome === 'RESERVED' &&
        outcome !== 'RESERVED'
      ) {
        // Confirm or void the reservation this attempt already holds.
        if (outcome === 'FAILED') {
          await applyUpdate(
            `UPDATE sales_orders
             SET receipt_print_count = GREATEST(COALESCE(receipt_print_count, 0) - 1, 0),
                 last_print_attempt_outcome = 'FAILED'
             WHERE organization_id = $1 AND id = $2
             RETURNING receipt_print_count, last_printed_at`,
            [orgId, orderId],
          );
          resultingOutcome = 'FAILED';
          await auditPrint(
            'pos.receipt.print_failed',
            resultingCount,
            'FAILED',
          );
        } else {
          await applyUpdate(
            `UPDATE sales_orders
             SET last_print_attempt_outcome = 'SUCCEEDED'
             WHERE organization_id = $1 AND id = $2
             RETURNING receipt_print_count, last_printed_at`,
            [orgId, orderId],
          );
          resultingOutcome = 'SUCCEEDED';
        }
      } else if (sameAttempt) {
        // Idempotent replay of the same attempt: return its reserved copy
        // number without counting again.
        resultingOutcome = storedOutcome;
      } else if (outcome !== 'RESERVED') {
        // Confirm/void for an attempt this order never reserved (e.g. the
        // reserve call itself failed): nothing was counted, nothing to undo.
        resultingOutcome = storedOutcome;
      } else {
        // New attempt (or legacy no-attempt client): reserve the next copy.
        await applyUpdate(
          `UPDATE sales_orders
           SET receipt_print_count = COALESCE(receipt_print_count, 0) + 1,
               last_printed_at = CURRENT_TIMESTAMP,
               last_print_attempt_id = $3,
               last_print_attempt_outcome = 'RESERVED'
           WHERE organization_id = $1 AND id = $2
           RETURNING receipt_print_count, last_printed_at`,
          [orgId, orderId, attemptId],
        );
        resultingOutcome = 'RESERVED';
        await auditPrint(
          resultingCount > 1 ? 'pos.receipt.reprinted' : 'pos.receipt.printed',
          resultingCount,
          'RESERVED',
        );
      }

      return {
        orderId: order.id,
        orderNumber: order.order_number,
        receiptPrintCount: resultingCount,
        isDuplicate: resultingCount > 1,
        lastPrintedAt,
        attemptOutcome: (resultingOutcome ?? null) as
          'RESERVED' | 'SUCCEEDED' | 'FAILED' | null,
      };
    });
  }

  async kickCashDrawer(
    orgId: string,
    businessId: string,
    dto: KickCashDrawerDto,
    actorId?: string,
    options?: { cashierToken?: string; user?: AuthenticatedUser },
  ): Promise<CashDrawerKickAck> {
    const kickedAt = new Date().toISOString();
    const reason = dto.reason?.trim() || 'Manual drawer open';
    const outcome = dto.outcome ?? 'SUCCEEDED';

    return this.db.tenantTransaction(orgId, async (client) => {
      await this.assertBusinessExistsInTx(client, orgId, businessId);

      const { cashier } = await this.cashiers.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        options?.cashierToken,
        true,
      );

      await this.audit.record({
        client,
        category: 'pos',
        action: 'pos.cash_drawer.opened',
        organizationId: orgId,
        user: options?.user,
        actorUserId: actorId ?? undefined,
        resourceType: 'business',
        resourceId: businessId,
        metadata: {
          businessId,
          reason,
          transport: dto.transport ?? 'web_serial',
          outcome,
          kickedAt,
          cashierId: cashier?.cashierId ?? null,
          cashierName: cashier?.displayName ?? null,
        },
      });

      return {
        businessId,
        kickedAt,
        reason,
        cashierName: cashier?.displayName ?? null,
        outcome,
      };
    });
  }
}
