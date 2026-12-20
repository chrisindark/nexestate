import { describe, expect, it } from 'vitest';
import { formatDigestMoney, renderDigestHtml } from './digests.service.js';

describe('digests rendering', () => {
  it('formats owner digest money using workspace currency and locale', () => {
    expect(formatDigestMoney(125_000, 'USD', 'en-US')).toContain('$1,250.00');
    expect(formatDigestMoney(125_000, 'INR', 'en-IN')).toContain('1,250.00');
  });

  it('renders digest text and HTML with optional sections toggled', () => {
    const out = renderDigestHtml(
      'Grand Heights',
      {
        periodStart: '2026-12-01',
        periodEnd: '2026-12-07',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        rentCollectedPaise: 5_000_000,
        lodgeCollectedPaise: 1_000_000,
        dormCollectedPaise: 500_000,
        posRevenuePaise: 250_000,
        totalCollectedPaise: 6_750_000,
        pendingDuesPaise: 800_000,
        occupancyPercent: 85,
        totalSpaces: 20,
        occupiedSpaces: 17,
        openMaintenanceTickets: 3,
        urgentMaintenanceTickets: 1,
        totalExpensesPaise: 120_000,
        topExpenses: [{ category: 'SUPPLIES', amountPaise: 120_000 }],
      },
      'en-IN',
      {
        includePosRevenue: true,
        includeMaintenance: true,
        includeExpenses: false,
      },
    );

    expect(out.subject).toContain('Grand Heights');
    expect(out.text).toContain('POS / Cafe Revenue');
    expect(out.text).toContain('Open Maintenance Tickets: 3 (1 urgent)');
    expect(out.text).not.toContain('Total Expenses');
    expect(out.html).not.toContain('Top Expense Categories');
  });
});
