import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import type { PosCashiersService } from './pos-cashiers.service.js';
import { PosShiftsService } from './pos-shifts.service.js';

const OWNER_USER: AuthenticatedUser = {
  userId: 'user-owner-1',
  email: 'owner@shop.in',
  organizationId: 'org-1',
  memberRole: 'owner',
  enabledModules: ['pos'],
  scopes: [],
};

interface MockShiftRow {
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
  opening_float_paise: number;
  expected_cash_paise: number;
  counted_cash_paise: number | null;
  variance_paise: number | null;
  cash_sales_paise: number;
  upi_sales_paise: number;
  card_sales_paise: number;
  credit_sales_paise: number;
  cash_collections_paise: number;
  cash_refunds_paise: number;
  cash_expenses_paise: number;
  cash_vendor_payments_paise: number;
  status: 'OPEN' | 'CLOSED';
  opening_notes: string | null;
  closing_notes: string | null;
  opened_at: string;
  closed_at: string | null;
}

function createHarness(opts?: {
  cashier?: {
    cashierId: string;
    displayName: string;
    role: 'cashier' | 'manager';
  } | null;
  totals?: {
    cashSalesPaise?: number;
    upiSalesPaise?: number;
    cardSalesPaise?: number;
    creditSalesPaise?: number;
    cashCollectionsPaise?: number;
    cashRefundsPaise?: number;
    cashExpensesPaise?: number;
    cashVendorPaymentsPaise?: number;
  };
  existingShifts?: MockShiftRow[];
  initialPrintCount?: number;
}) {
  const shifts: MockShiftRow[] = [...(opts?.existingShifts ?? [])];
  const orders = new Map<
    string,
    {
      id: string;
      business_id: string;
      order_number: string;
      status: string;
      receipt_print_count: number;
      last_printed_at: string | null;
      last_print_attempt_id: string | null;
      last_print_attempt_outcome: string | null;
    }
  >([
    [
      'ord-1',
      {
        id: 'ord-1',
        business_id: 'biz-1',
        order_number: 'INV-20261216-0001',
        status: 'COMPLETED',
        receipt_print_count: opts?.initialPrintCount ?? 0,
        last_printed_at: null,
        last_print_attempt_id: null,
        last_print_attempt_outcome: null,
      },
    ],
    [
      'ord-void',
      {
        id: 'ord-void',
        business_id: 'biz-1',
        order_number: 'INV-20261216-0002',
        status: 'VOIDED',
        receipt_print_count: 0,
        last_printed_at: null,
        last_print_attempt_id: null,
        last_print_attempt_outcome: null,
      },
    ],
  ]);

  const auditEvents: Array<Record<string, unknown>> = [];
  const totals = {
    cashSalesPaise: opts?.totals?.cashSalesPaise ?? 0,
    upiSalesPaise: opts?.totals?.upiSalesPaise ?? 0,
    cardSalesPaise: opts?.totals?.cardSalesPaise ?? 0,
    creditSalesPaise: opts?.totals?.creditSalesPaise ?? 0,
    cashCollectionsPaise: opts?.totals?.cashCollectionsPaise ?? 0,
    cashRefundsPaise: opts?.totals?.cashRefundsPaise ?? 0,
    cashExpensesPaise: opts?.totals?.cashExpensesPaise ?? 0,
    cashVendorPaymentsPaise: opts?.totals?.cashVendorPaymentsPaise ?? 0,
  };

  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM businesses')) {
        return { rows: [{ id: params[1] }] };
      }

      if (
        sql.includes('FROM pos_shifts') &&
        sql.includes("status = 'OPEN'") &&
        sql.includes('SELECT id, shift_number, terminal_label')
      ) {
        const [, bizId] = params as [string, string];
        const found = shifts.find(
          (s) => s.business_id === bizId && s.status === 'OPEN',
        );
        return {
          rows: found
            ? [
                {
                  id: found.id,
                  shift_number: found.shift_number,
                  terminal_label: found.terminal_label,
                },
              ]
            : [],
        };
      }

      if (
        sql.includes('SELECT COUNT(*)::int AS cnt') &&
        sql.includes('FROM pos_shifts')
      ) {
        return { rows: [{ cnt: shifts.length }] };
      }

      if (sql.includes('INSERT INTO pos_shifts')) {
        const [
          id,
          orgId,
          bizId,
          shiftNumber,
          terminalLabel,
          openedByCashierId,
          openedByCashierName,
          openedByUserId,
          openingFloatPaise,
          openingNotes,
          openedAt,
        ] = params as [
          string,
          string,
          string,
          string,
          string,
          string | null,
          string | null,
          string | null,
          number,
          string | null,
          string,
        ];
        const row: MockShiftRow = {
          id,
          organization_id: orgId,
          business_id: bizId,
          shift_number: shiftNumber,
          terminal_label: terminalLabel,
          opened_by_cashier_id: openedByCashierId,
          opened_by_cashier_name: openedByCashierName,
          closed_by_cashier_id: null,
          closed_by_cashier_name: null,
          opened_by_user_id: openedByUserId,
          closed_by_user_id: null,
          opening_float_paise: openingFloatPaise,
          expected_cash_paise: openingFloatPaise,
          counted_cash_paise: null,
          variance_paise: null,
          cash_sales_paise: 0,
          upi_sales_paise: 0,
          card_sales_paise: 0,
          credit_sales_paise: 0,
          cash_collections_paise: 0,
          cash_refunds_paise: 0,
          cash_expenses_paise: 0,
          cash_vendor_payments_paise: 0,
          status: 'OPEN',
          opening_notes: openingNotes,
          closing_notes: null,
          opened_at: openedAt,
          closed_at: null,
        };
        shifts.unshift(row);
        return { rows: [row] };
      }

      if (sql.includes('FROM pos_shifts') && sql.includes('FOR UPDATE')) {
        const found = shifts.find((s) => s.id === params[2]);
        return { rows: found ? [found] : [] };
      }

      if (sql.includes('FROM pos_shifts') && sql.includes("status = 'OPEN'")) {
        const found = shifts.find(
          (s) =>
            s.business_id === params[1] &&
            s.status === 'OPEN' &&
            (params.length < 3 || s.terminal_label === params[2]),
        );
        return { rows: found ? [found] : [] };
      }

      if (sql.includes('FROM pos_shifts')) {
        return { rows: shifts };
      }

      if (
        sql.includes('FROM sales_orders so') &&
        sql.includes('sales_order_payments p')
      ) {
        return {
          rows: [
            {
              cashSalesPaise: String(totals.cashSalesPaise),
              upiSalesPaise: String(totals.upiSalesPaise),
              cardSalesPaise: String(totals.cardSalesPaise),
              creditSalesPaise: String(totals.creditSalesPaise),
            },
          ],
        };
      }

      if (sql.includes('FROM pos_customer_payments')) {
        return { rows: [{ total: String(totals.cashCollectionsPaise) }] };
      }

      if (sql.includes('FROM sales_returns')) {
        return { rows: [{ total: String(totals.cashRefundsPaise) }] };
      }

      if (sql.includes('FROM shop_expenses')) {
        return { rows: [{ total: String(totals.cashExpensesPaise) }] };
      }

      if (sql.includes('FROM vendor_bill_payments')) {
        return { rows: [{ total: String(totals.cashVendorPaymentsPaise) }] };
      }

      if (sql.includes('UPDATE pos_shifts')) {
        const [
          ,
          ,
          shiftId,
          closedCashierId,
          closedCashierName,
          closedUserId,
          expectedCashPaise,
          countedCashPaise,
          variancePaise,
          cashSalesPaise,
          upiSalesPaise,
          cardSalesPaise,
          creditSalesPaise,
          cashCollectionsPaise,
          cashRefundsPaise,
          cashExpensesPaise,
          cashVendorPaymentsPaise,
          closingNotes,
          closedAt,
        ] = params as [
          string,
          string,
          string,
          string | null,
          string | null,
          string | null,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          number,
          string | null,
          string,
        ];
        const target = shifts.find((s) => s.id === shiftId)!;
        Object.assign(target, {
          status: 'CLOSED' as const,
          closed_by_cashier_id: closedCashierId,
          closed_by_cashier_name: closedCashierName,
          closed_by_user_id: closedUserId,
          expected_cash_paise: expectedCashPaise,
          counted_cash_paise: countedCashPaise,
          variance_paise: variancePaise,
          cash_sales_paise: cashSalesPaise,
          upi_sales_paise: upiSalesPaise,
          card_sales_paise: cardSalesPaise,
          credit_sales_paise: creditSalesPaise,
          cash_collections_paise: cashCollectionsPaise,
          cash_refunds_paise: cashRefundsPaise,
          cash_expenses_paise: cashExpensesPaise,
          cash_vendor_payments_paise: cashVendorPaymentsPaise,
          closing_notes: closingNotes,
          closed_at: closedAt,
        });
        return { rows: [target] };
      }

      if (sql.includes('FROM sales_orders') && sql.includes('FOR UPDATE')) {
        const row = orders.get(params[1] as string);
        return { rows: row ? [row] : [] };
      }

      if (sql.includes('UPDATE sales_orders')) {
        const row = orders.get(params[1] as string);
        if (!row) return { rows: [] };
        if (sql.includes("last_print_attempt_outcome = 'FAILED'")) {
          row.receipt_print_count = Math.max(0, row.receipt_print_count - 1);
          row.last_print_attempt_outcome = 'FAILED';
        } else if (sql.includes("last_print_attempt_outcome = 'SUCCEEDED'")) {
          row.last_print_attempt_outcome = 'SUCCEEDED';
        } else {
          row.receipt_print_count += 1;
          row.last_printed_at = new Date().toISOString();
          row.last_print_attempt_id = (params[2] as string | null) ?? null;
          row.last_print_attempt_outcome = 'RESERVED';
        }
        return {
          rows: [
            {
              receipt_print_count: row.receipt_print_count,
              last_printed_at: row.last_printed_at,
            },
          ],
        };
      }

      return { rows: [] };
    }),
  };

  const db = {
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  } as unknown as DatabaseService;

  const cashiers = {
    resolveOptionalCashierInTx: vi.fn(async () => ({
      cashier: opts?.cashier ?? null,
      settings: { requireCashierPin: false, cashierDiscountLimitBps: 1000 },
    })),
  } as unknown as PosCashiersService;

  const audit = {
    record: vi.fn(async (event: Record<string, unknown>) => {
      auditEvents.push(event);
    }),
  } as unknown as AuditService;

  const service = new PosShiftsService(db, cashiers, audit);
  return { service, shifts, auditEvents, client };
}

describe('PosShiftsService', () => {
  it('opens a shift, blocks double-open on same terminal, and records audit event', async () => {
    const { service, auditEvents } = createHarness({
      cashier: { cashierId: 'cash-1', displayName: 'Asha', role: 'cashier' },
    });

    const shift = await service.openShift(
      'org-1',
      'biz-1',
      {
        terminalLabel: 'counter-1',
        openingFloatPaise: 200000,
        openingNotes: 'Morning float',
      },
      OWNER_USER.userId,
      { cashierToken: 'tok', user: OWNER_USER },
    );

    expect(shift.status).toBe('OPEN');
    expect(shift.terminalLabel).toBe('COUNTER-1');
    expect(shift.openingFloatPaise).toBe(200000);
    expect(shift.expectedCashPaise).toBe(200000);
    expect(shift.openedByCashierName).toBe('Asha');

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]).toMatchObject({
      category: 'pos',
      action: 'pos.shift.opened',
      resourceType: 'pos_shift',
      resourceId: shift.id,
    });

    await expect(
      service.openShift('org-1', 'biz-1', {
        terminalLabel: 'COUNTER-1',
        openingFloatPaise: 100000,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    // One OPEN shift per business: a second terminal cannot open either.
    await expect(
      service.openShift('org-1', 'biz-1', {
        terminalLabel: 'COUNTER-2',
        openingFloatPaise: 100000,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('closes shift with exact expected cash math and variance', async () => {
    const openRow: MockShiftRow = {
      id: 'shf-1',
      organization_id: 'org-1',
      business_id: 'biz-1',
      shift_number: 'SH-20261216-001',
      terminal_label: 'DEFAULT',
      opened_by_cashier_id: 'cash-1',
      opened_by_cashier_name: 'Asha',
      closed_by_cashier_id: null,
      closed_by_cashier_name: null,
      opened_by_user_id: OWNER_USER.userId,
      closed_by_user_id: null,
      opening_float_paise: 100000, // ₹1,000
      expected_cash_paise: 100000,
      counted_cash_paise: null,
      variance_paise: null,
      cash_sales_paise: 0,
      upi_sales_paise: 0,
      card_sales_paise: 0,
      credit_sales_paise: 0,
      cash_collections_paise: 0,
      cash_refunds_paise: 0,
      cash_expenses_paise: 0,
      cash_vendor_payments_paise: 0,
      status: 'OPEN',
      opening_notes: null,
      closing_notes: null,
      opened_at: '2026-12-16T04:00:00.000Z',
      closed_at: null,
    };

    const { service, auditEvents } = createHarness({
      existingShifts: [openRow],
      cashier: {
        cashierId: 'cash-mgr',
        displayName: 'Vikram',
        role: 'manager',
      },
      totals: {
        cashSalesPaise: 350000, // +₹3,500
        upiSalesPaise: 220000,
        cardSalesPaise: 150000,
        creditSalesPaise: 80000,
        cashCollectionsPaise: 50000, // +₹500
        cashRefundsPaise: 20000, // -₹200
        cashExpensesPaise: 30000, // -₹300
        cashVendorPaymentsPaise: 40000, // -₹400
      },
    });
    // Expected = 100000 + 350000 + 50000 - 20000 - 30000 - 40000 = 410000 (₹4,100)

    const live = await service.listShifts('org-1', 'biz-1');
    expect(live.activeShift?.expectedCashPaise).toBe(410000);
    expect(live.activeShift?.upiSalesPaise).toBe(220000);

    const closed = await service.closeShift(
      'org-1',
      'biz-1',
      'shf-1',
      { countedCashPaise: 408500, closingNotes: '₹15 short' },
      OWNER_USER.userId,
      { cashierToken: 'tok', user: OWNER_USER },
    );

    expect(closed.status).toBe('CLOSED');
    expect(closed.expectedCashPaise).toBe(410000);
    expect(closed.countedCashPaise).toBe(408500);
    expect(closed.variancePaise).toBe(-1500);
    expect(closed.closedByCashierName).toBe('Vikram');

    expect(auditEvents[0]).toMatchObject({
      category: 'pos',
      action: 'pos.shift.closed',
      resourceId: 'shf-1',
      metadata: expect.objectContaining({
        expectedCashPaise: 410000,
        countedCashPaise: 408500,
        variancePaise: -1500,
      }),
    });

    await expect(
      service.closeShift('org-1', 'biz-1', 'shf-1', {
        countedCashPaise: 410000,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('tracks receipt print count and flags reprints as DUPLICATE with audit trail', async () => {
    const { service, auditEvents } = createHarness({
      cashier: { cashierId: 'cash-1', displayName: 'Asha', role: 'cashier' },
    });

    const first = await service.recordReceiptPrint(
      'org-1',
      'ord-1',
      { transport: 'web_serial', view: 'receipt' },
      OWNER_USER.userId,
      { cashierToken: 'tok', user: OWNER_USER },
    );
    expect(first.receiptPrintCount).toBe(1);
    expect(first.isDuplicate).toBe(false);
    expect(auditEvents[0]).toMatchObject({
      action: 'pos.receipt.printed',
      metadata: expect.objectContaining({
        receiptPrintCount: 1,
        isDuplicate: false,
        transport: 'web_serial',
      }),
    });

    const second = await service.recordReceiptPrint(
      'org-1',
      'ord-1',
      { transport: 'browser', view: 'invoice' },
      OWNER_USER.userId,
      { cashierToken: 'tok', user: OWNER_USER },
    );
    expect(second.receiptPrintCount).toBe(2);
    expect(second.isDuplicate).toBe(true);
    expect(auditEvents[1]).toMatchObject({
      action: 'pos.receipt.reprinted',
      metadata: expect.objectContaining({
        receiptPrintCount: 2,
        isDuplicate: true,
        cashierName: 'Asha',
      }),
    });

    await expect(
      service.recordReceiptPrint('org-1', 'ord-missing', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('print attempts reserve/confirm/void idempotently; voided orders cannot print', async () => {
    const { service, auditEvents } = createHarness({
      cashier: { cashierId: 'cash-1', displayName: 'Asha', role: 'cashier' },
    });
    const print = (
      attemptId: string,
      outcome: 'RESERVED' | 'SUCCEEDED' | 'FAILED',
    ) =>
      service.recordReceiptPrint(
        'org-1',
        'ord-1',
        { transport: 'web_serial', view: 'receipt', attemptId, outcome },
        OWNER_USER.userId,
        { user: OWNER_USER },
      );

    const reserved = await print('attempt-1', 'RESERVED');
    expect(reserved.receiptPrintCount).toBe(1);
    expect(reserved.attemptOutcome).toBe('RESERVED');

    // Replay of the same reservation does not count again.
    const replay = await print('attempt-1', 'RESERVED');
    expect(replay.receiptPrintCount).toBe(1);

    // Hardware failure voids the reservation (fallback retry will reserve anew).
    const voided = await print('attempt-1', 'FAILED');
    expect(voided.receiptPrintCount).toBe(0);
    expect(voided.attemptOutcome).toBe('FAILED');
    expect(auditEvents).toContainEqual(
      expect.objectContaining({ action: 'pos.receipt.print_failed' }),
    );

    // Browser fallback is a fresh attempt and lands on copy #1.
    const fallback = await print('attempt-2', 'RESERVED');
    expect(fallback.receiptPrintCount).toBe(1);
    expect(fallback.isDuplicate).toBe(false);

    const confirmed = await print('attempt-2', 'SUCCEEDED');
    expect(confirmed.receiptPrintCount).toBe(1);
    expect(confirmed.attemptOutcome).toBe('SUCCEEDED');

    // Confirming again is a no-op.
    const reconfirmed = await print('attempt-2', 'SUCCEEDED');
    expect(reconfirmed.receiptPrintCount).toBe(1);

    // Next genuine print is copy #2 (DUPLICATE).
    const second = await print('attempt-3', 'RESERVED');
    expect(second.receiptPrintCount).toBe(2);
    expect(second.isDuplicate).toBe(true);

    await expect(
      service.recordReceiptPrint('org-1', 'ord-void', {}, OWNER_USER.userId, {
        user: OWNER_USER,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('audits manual cash drawer kicks', async () => {
    const { service, auditEvents } = createHarness({
      cashier: { cashierId: 'cash-1', displayName: 'Asha', role: 'cashier' },
    });

    const ack = await service.kickCashDrawer(
      'org-1',
      'biz-1',
      { reason: 'Make change for ₹500 note', transport: 'web_serial' },
      OWNER_USER.userId,
      { cashierToken: 'tok', user: OWNER_USER },
    );

    expect(ack.businessId).toBe('biz-1');
    expect(ack.cashierName).toBe('Asha');
    expect(ack.outcome).toBe('SUCCEEDED');
    expect(auditEvents[0]).toMatchObject({
      category: 'pos',
      action: 'pos.cash_drawer.opened',
      resourceType: 'business',
      resourceId: 'biz-1',
      metadata: expect.objectContaining({
        reason: 'Make change for ₹500 note',
        transport: 'web_serial',
        cashierName: 'Asha',
      }),
    });
  });
});
