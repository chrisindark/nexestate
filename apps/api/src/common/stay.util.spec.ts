import { describe, expect, it } from 'vitest';
import {
  computeFolioBalance,
  computeStayNights,
  halfOpenStaysOverlap,
  openEndedAllocationsOverlap,
} from './stay.util.js';

describe('Stay & Allocation Utilities (Phase 4 & 5)', () => {
  it('detects overlapping stays while permitting same-day check-out / check-in turnover', () => {
    // 2026-12-01..2026-12-05 vs 2026-12-05..2026-12-08 -> same-day turnover allowed
    expect(
      halfOpenStaysOverlap('2026-12-01', '2026-12-05', '2026-12-05', '2026-12-08'),
    ).toBe(false);

    // 2026-12-01..2026-12-05 vs 2026-12-04..2026-12-07 -> overlaps on night of Dec 4
    expect(
      halfOpenStaysOverlap('2026-12-01', '2026-12-05', '2026-12-04', '2026-12-07'),
    ).toBe(true);
  });

  it('detects open-ended bed allocation overlaps while allowing move-out/move-in handoff', () => {
    expect(
      openEndedAllocationsOverlap('2026-12-01', null, '2026-12-10', '2026-12-20'),
    ).toBe(true);
    expect(
      openEndedAllocationsOverlap('2026-12-01', '2026-12-10', '2026-12-10', null),
    ).toBe(false);
    expect(
      openEndedAllocationsOverlap('2026-12-01', '2026-12-15', '2026-12-10', '2026-12-20'),
    ).toBe(true);
  });

  it('computes stay nights and folio balances excluding void/reversed entries', () => {
    expect(computeStayNights('2026-12-01', '2026-12-04')).toBe(3);
    expect(() => computeStayNights('2026-12-04', '2026-12-04')).toThrow();

    const folio = computeFolioBalance(
      [
        { totalPaise: 450_000, status: 'posted' },
        { totalPaise: -50_000, status: 'posted' },
        { totalPaise: 100_000, status: 'void' },
      ],
      [
        { amountPaise: 250_000, status: 'posted' },
        { amountPaise: 150_000, status: 'reversed' },
      ],
    );

    expect(folio.totalChargesPaise).toBe(400_000);
    expect(folio.totalPaymentsPaise).toBe(250_000);
    expect(folio.balanceDuePaise).toBe(150_000);
  });
});
