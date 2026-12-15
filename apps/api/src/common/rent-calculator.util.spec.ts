import { describe, expect, it } from 'vitest';
import {
  clampDueDate,
  daysInMonth,
  diffDaysInclusive,
  getTodayKolkata,
} from './date.util.js';
import {
  computeNetChargePaise,
  computeProratedAmountPaise,
  daysOverdue,
  deriveChargeStatus,
  deriveLeaseRentPeriods,
  isChargeOverdue,
} from './rent-calculator.util.js';

describe('Date & Rent Calculator Utilities (Phase 2)', () => {
  it('handles leap years and month-end due day clamping deterministically', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(clampDueDate(2026, 2, 31)).toBe('2026-02-28');
    expect(clampDueDate(2028, 2, 31)).toBe('2028-02-29');
    expect(clampDueDate(2026, 4, 31)).toBe('2026-04-30');
    expect(clampDueDate(2026, 11, 5)).toBe('2026-11-05');
  });

  it('computes exact integer-paise proration without floating point drift', () => {
    // 10,000 INR = 1,000,000 paise; 15 days of 30-day month = 500,000 paise
    expect(computeProratedAmountPaise(1_000_000, 15, 30)).toBe(500_000);
    // Odd amount: 10001 paise * 1 / 3 = 3333.666 -> rounds half-up to 3334 paise
    expect(computeProratedAmountPaise(10_001, 1, 3)).toBe(3334);
    // Exact full month returns exact base amount
    expect(computeProratedAmountPaise(1_550_000, 31, 31)).toBe(1_550_000);
    expect(diffDaysInclusive('2026-11-15', '2026-11-30')).toBe(16);
  });

  it('derives monthly rent periods with mid-month start & mid-month end proration', () => {
    const periods = deriveLeaseRentPeriods({
      startDate: '2026-11-16',
      endDate: '2027-01-10',
      monthlyRentPaise: 3_000_000, // ₹30,000
      billingFrequency: 'monthly',
      dueDay: 5,
      upToDate: '2027-02-01',
    });

    expect(periods).toHaveLength(3);
    // Nov 16..30 = 15 of 30 days = ₹15,000, dueDay=5 < 16 so dueDate clamps to startDate
    expect(periods[0]).toEqual({
      chargeType: 'prorated_rent',
      periodStart: '2026-11-16',
      periodEnd: '2026-11-30',
      dueDate: '2026-11-16',
      baseAmountPaise: 1_500_000,
    });
    // Dec 1..31 = full month ₹30,000, due Dec 5
    expect(periods[1]).toEqual({
      chargeType: 'rent',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      dueDate: '2026-12-05',
      baseAmountPaise: 3_000_000,
    });
    // Jan 1..10 = 10 of 31 days
    expect(periods[2]).toEqual({
      chargeType: 'prorated_rent',
      periodStart: '2027-01-01',
      periodEnd: '2027-01-10',
      dueDate: '2027-01-05',
      baseAmountPaise: computeProratedAmountPaise(3_000_000, 10, 31),
    });
  });

  it('derives quarterly and annual billing schedules accurately', () => {
    const quarterly = deriveLeaseRentPeriods({
      startDate: '2026-01-01',
      endDate: '2026-06-30',
      monthlyRentPaise: 1_000_000,
      billingFrequency: 'quarterly',
      dueDay: 31,
      upToDate: '2026-06-30',
    });

    expect(quarterly).toHaveLength(2);
    expect(quarterly[0]).toEqual({
      chargeType: 'rent',
      periodStart: '2026-01-01',
      periodEnd: '2026-03-31',
      dueDate: '2026-01-31',
      baseAmountPaise: 3_000_000,
    });
    expect(quarterly[1]).toEqual({
      chargeType: 'rent',
      periodStart: '2026-04-01',
      periodEnd: '2026-06-30',
      dueDate: '2026-04-30',
      baseAmountPaise: 3_000_000,
    });
  });

  it('evaluates adjustments, partial/full payment status, and Asia/Kolkata overdue boundaries', () => {
    expect(computeNetChargePaise(1_000_000, -250_000)).toBe(750_000);
    expect(computeNetChargePaise(1_000_000, -1_500_000)).toBe(0);

    expect(deriveChargeStatus(750_000, 0)).toBe('pending');
    expect(deriveChargeStatus(750_000, 300_000)).toBe('partially_paid');
    expect(deriveChargeStatus(750_000, 750_000)).toBe('paid');
    expect(deriveChargeStatus(0, 0)).toBe('waived');

    // Due Nov 5 with 3-day grace -> overdue starting Nov 9
    expect(isChargeOverdue('2026-11-05', 3, 'pending', '2026-11-08')).toBe(
      false,
    );
    expect(isChargeOverdue('2026-11-05', 3, 'pending', '2026-11-09')).toBe(
      true,
    );
    expect(daysOverdue('2026-11-05', 3, 'partially_paid', '2026-11-12')).toBe(
      4,
    );
    expect(isChargeOverdue('2026-11-05', 0, 'paid', '2026-11-20')).toBe(false);

    // Asia/Kolkata boundary check: 2026-11-26T19:00:00Z is 2026-11-27 00:30 IST
    expect(getTodayKolkata(new Date('2026-11-26T19:00:00.000Z'))).toBe(
      '2026-11-27',
    );
  });

  it('derives annual schedules, leap-year proration, and historical lease term changes', () => {
    const annual = deriveLeaseRentPeriods({
      startDate: '2028-02-15', // 2028 is leap year (29 days in Feb)
      endDate: '2029-02-14',
      monthlyRentPaise: 2_900_000, // ₹29,000/mo -> 15/29 days in Feb 2028 = ₹15,00,000 paise
      billingFrequency: 'annual',
      dueDay: 31,
      upToDate: '2029-02-14',
    });

    expect(annual).toHaveLength(2);
    expect(annual[0].chargeType).toBe('prorated_rent');
    expect(annual[0].periodStart).toBe('2028-02-15');
    expect(annual[0].periodEnd).toBe('2029-01-31');
    expect(annual[0].dueDate).toBe('2028-02-29'); // clamped to leap day
    expect(annual[0].baseAmountPaise).toBe(1_500_000 + 11 * 2_900_000);

    // Term history change across months and mid-month escalation
    const withTerms = deriveLeaseRentPeriods({
      startDate: '2026-10-16',
      endDate: '2026-12-31',
      monthlyRentPaise: 4_000_000,
      billingFrequency: 'monthly',
      dueDay: 5,
      upToDate: '2026-12-31',
      termHistory: [
        {
          effectiveFrom: '2026-10-16',
          effectiveTo: '2026-11-16',
          monthlyRentPaise: 3_100_000,
          billingFrequency: 'monthly',
          dueDay: 5,
        },
        {
          effectiveFrom: '2026-11-16',
          effectiveTo: null,
          monthlyRentPaise: 4_000_000,
          billingFrequency: 'monthly',
          dueDay: 5,
        },
      ],
    });

    expect(withTerms).toHaveLength(3);
    // Oct 16..31 = 16/31 * 3,100,000 = 1,600,000
    expect(withTerms[0].baseAmountPaise).toBe(1_600_000);
    // Nov 1..15 (3,100,000 * 15/30 = 1,550,000) + Nov 16..30 (4,000,000 * 15/30 = 2,000,000) = 3,550,000
    expect(withTerms[1].baseAmountPaise).toBe(3_550_000);
    // Dec 1..31 full month at new rent = 4,000,000
    expect(withTerms[2].baseAmountPaise).toBe(4_000_000);
  });

  it('anchors postpaid due dates in the month after the period, never during it', () => {
    const postpaid = deriveLeaseRentPeriods({
      startDate: '2026-11-16',
      endDate: '2027-01-10',
      monthlyRentPaise: 3_000_000,
      billingFrequency: 'monthly',
      dueDay: 5,
      billingTiming: 'postpaid',
      upToDate: '2027-02-01',
    });

    expect(postpaid).toHaveLength(3);
    // Nov 16..30 prorated, due in December (after the used period ends)
    expect(postpaid[0].dueDate).toBe('2026-12-05');
    // Dec full month due Jan 5, so mid-December it cannot be overdue
    expect(postpaid[1].dueDate).toBe('2027-01-05');
    expect(postpaid[1].periodEnd).toBe('2026-12-31');
    expect(
      isChargeOverdue(postpaid[1].dueDate, 0, 'pending', '2026-12-15'),
    ).toBe(false);
    expect(
      isChargeOverdue(postpaid[1].dueDate, 0, 'pending', '2027-01-06'),
    ).toBe(true);
    // Jan 1..10 prorated tail, due Feb 5
    expect(postpaid[2].dueDate).toBe('2027-02-05');

    // Quarterly postpaid: Jan..Mar quarter due in April
    const quarterly = deriveLeaseRentPeriods({
      startDate: '2026-01-01',
      endDate: '2026-06-30',
      monthlyRentPaise: 1_000_000,
      billingFrequency: 'quarterly',
      dueDay: 7,
      billingTiming: 'postpaid',
      upToDate: '2026-06-30',
    });
    expect(quarterly.map((p) => p.dueDate)).toEqual([
      '2026-04-07',
      '2026-07-07',
    ]);

    // Postpaid dueDay=31 clamps into the following month (Feb 2027 -> 28th)
    const clamped = deriveLeaseRentPeriods({
      startDate: '2027-01-01',
      endDate: '2027-01-31',
      monthlyRentPaise: 1_000_000,
      billingFrequency: 'monthly',
      dueDay: 31,
      billingTiming: 'postpaid',
      upToDate: '2027-01-31',
    });
    expect(clamped[0].dueDate).toBe('2027-02-28');
  });

  it('honours a prepaid -> postpaid switch from term history snapshots', () => {
    const switched = deriveLeaseRentPeriods({
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      monthlyRentPaise: 4_000_000,
      billingFrequency: 'monthly',
      dueDay: 5,
      upToDate: '2026-12-31',
      termHistory: [
        {
          effectiveFrom: '2026-10-01',
          effectiveTo: '2026-12-01',
          monthlyRentPaise: 4_000_000,
          billingFrequency: 'monthly',
          dueDay: 5,
          billingTiming: 'prepaid',
        },
        {
          effectiveFrom: '2026-12-01',
          effectiveTo: null,
          monthlyRentPaise: 4_000_000,
          billingFrequency: 'monthly',
          dueDay: 5,
          billingTiming: 'postpaid',
        },
      ],
    });

    expect(switched.map((p) => p.dueDate)).toEqual([
      '2026-10-05',
      '2026-11-05',
      '2027-01-05',
    ]);
  });
});
