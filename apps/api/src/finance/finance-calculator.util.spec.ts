import { describe, expect, it } from 'vitest';
import type { FinanceTransaction } from '../common/types.js';
import {
  buildFinanceTransactionsCsv,
  computeAccountBalancePaise,
  computeCashFlowTotals,
} from './finance-calculator.util.js';

describe('Finance Calculator Utilities (Phase 3)', () => {
  it('computes account balance across income, expense, refund, transfers, and ignores reversed rows', () => {
    const balance = computeAccountBalancePaise(100_000, 'acc-bank', [
      {
        transactionType: 'income',
        accountId: 'acc-bank',
        amountPaise: 500_000,
        status: 'posted',
      },
      {
        transactionType: 'expense',
        accountId: 'acc-bank',
        amountPaise: 125_000,
        status: 'posted',
      },
      {
        transactionType: 'refund',
        accountId: 'acc-bank',
        amountPaise: 25_000,
        status: 'posted',
      },
      {
        transactionType: 'transfer',
        accountId: 'acc-bank',
        transferAccountId: 'acc-cash',
        amountPaise: 50_000,
        status: 'posted',
      },
      {
        transactionType: 'transfer',
        accountId: 'acc-upi',
        transferAccountId: 'acc-bank',
        amountPaise: 30_000,
        status: 'posted',
      },
      {
        transactionType: 'income',
        accountId: 'acc-bank',
        amountPaise: 999_999,
        status: 'reversed',
      },
    ]);

    // 100,000 + 500,000 - 125,000 - 25,000 - 50,000 + 30,000 = 430,000
    expect(balance).toBe(430_000);
  });

  it('computes net cash flow without double-counting reconciled sources', () => {
    const summary = computeCashFlowTotals({
      directIncomePaise: 400_000,
      refundsPaise: 50_000,
      postedRentPaymentsPaise: 2_500_000,
      completedPosSalesPaise: 180_000,
      directExpensePaise: 320_000,
      shopExpensesPaise: 45_000,
    });

    expect(summary.netDirectIncomePaise).toBe(350_000);
    expect(summary.totalIncomePaise).toBe(3_030_000);
    expect(summary.totalExpensePaise).toBe(365_000);
    expect(summary.netCashFlowPaise).toBe(2_665_000);
  });

  it('exports CSV safely with formula-injection neutralization', () => {
    const sample: FinanceTransaction[] = [
      {
        id: 'fin-1',
        organizationId: 'org-1',
        transactionNumber: 'FIN-202611-0001-ABCD',
        transactionDate: '2026-11-28',
        transactionType: 'expense',
        accountId: 'acc-1',
        accountName: 'Primary Bank Account',
        categoryId: 'cat-1',
        categoryName: 'Property Maintenance',
        amountPaise: 125_050,
        paymentMethod: 'UPI',
        counterparty: '=SUM(A1:A2)',
        propertyName: 'Residency, Heights',
        sourceType: 'manual',
        status: 'posted',
        notes: 'Quote "urgent" repair',
        createdAt: '2026-11-28T07:00:00.000Z',
      },
    ];

    const csv = buildFinanceTransactionsCsv(sample);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('FIN-202611-0001-ABCD');
    expect(lines[1]).toContain('1250.50');
    expect(lines[1]).toContain("'=SUM(A1:A2)");
    expect(lines[1]).toContain('"Residency, Heights"');
    expect(lines[1]).toContain('"Quote ""urgent"" repair"');
  });
});
