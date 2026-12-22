import { describe, expect, it } from 'vitest';
import { evaluateMoneyInvariants } from './money-invariants.util.js';

describe('evaluateMoneyInvariants', () => {
  it('reports ok when orders and product ledgers reconcile', () => {
    const report = evaluateMoneyInvariants(
      'biz-1',
      [
        {
          id: 'ord-1',
          orderNumber: 'INV-1',
          subtotalPaise: 10_000,
          taxPaise: 500,
          discountPaise: 100,
          roundOffPaise: 0,
          totalPaise: 10_400,
          itemsSubtotalPaise: 10_000,
          paymentsSumPaise: 10_400,
          status: 'COMPLETED',
          postedFinanceTxCount: 1,
        },
      ],
      [{ id: 'p-1', sku: 'SKU-1', currentStock: 12, ledgerSum: 12 }],
    );
    expect(report.ok).toBe(true);
    expect(report.violationCount).toBe(0);
  });

  it('flags total drift, duplicate finance posting, and stock mismatch', () => {
    const report = evaluateMoneyInvariants(
      'biz-1',
      [
        {
          id: 'ord-bad',
          orderNumber: 'INV-BAD',
          subtotalPaise: 10_000,
          taxPaise: 500,
          discountPaise: 0,
          roundOffPaise: 0,
          totalPaise: 10_400,
          itemsSubtotalPaise: 9_900,
          paymentsSumPaise: 10_400,
          status: 'COMPLETED',
          postedFinanceTxCount: 2,
        },
      ],
      [{ id: 'p-bad', sku: 'SKU-BAD', currentStock: 10, ledgerSum: 8 }],
    );
    expect(report.ok).toBe(false);
    expect(report.violations.map((v) => v.rule)).toEqual([
      'order_total_arithmetic',
      'order_items_subtotal_mismatch',
      'duplicate_finance_posting',
      'product_stock_ledger_drift',
    ]);
  });
});
