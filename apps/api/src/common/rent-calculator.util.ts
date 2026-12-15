import {
  addDaysYmd,
  addMonthsToYm,
  clampDueDate,
  daysInMonth,
  diffDaysBetween,
  diffDaysInclusive,
  formatYmd,
  parseYmd,
} from './date.util.js';

export type BillingFrequency = 'monthly' | 'quarterly' | 'annual';
export type BillingTiming = 'prepaid' | 'postpaid';
export type RentChargeStatus =
  'pending' | 'partially_paid' | 'paid' | 'waived' | 'void';

export interface DerivedRentPeriod {
  chargeType: 'rent' | 'prorated_rent';
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  baseAmountPaise: number;
}

export interface LeaseTermSnapshot {
  effectiveFrom: string;
  effectiveTo?: string | null;
  monthlyRentPaise: number;
  billingFrequency: BillingFrequency;
  dueDay: number;
  billingTiming?: BillingTiming;
}

/**
 * Exact integer-paise half-up proration using BigInt (zero floating-point arithmetic).
 */
export function computeProratedAmountPaise(
  fullPeriodAmountPaise: number,
  occupiedDays: number,
  totalPeriodDays: number,
): number {
  if (fullPeriodAmountPaise < 0 || occupiedDays <= 0 || totalPeriodDays <= 0) {
    return 0;
  }
  if (occupiedDays >= totalPeriodDays) {
    return fullPeriodAmountPaise;
  }
  const num = BigInt(Math.round(fullPeriodAmountPaise)) * BigInt(occupiedDays);
  const den = BigInt(totalPeriodDays);
  return Number((num * 2n + den) / (2n * den));
}

/**
 * Computes exact net charge amount (base + adjustments), clamped at 0.
 */
export function computeNetChargePaise(
  baseAmountPaise: number,
  adjustmentPaise: number,
): number {
  const sum = baseAmountPaise + adjustmentPaise;
  return sum > 0 ? sum : 0;
}

export function deriveChargeStatus(
  netAmountPaise: number,
  paidAmountPaise: number,
  currentStatus?: RentChargeStatus,
): RentChargeStatus {
  if (currentStatus === 'void') return 'void';
  if (netAmountPaise === 0) {
    return currentStatus === 'waived' || paidAmountPaise === 0
      ? 'waived'
      : 'paid';
  }
  if (paidAmountPaise >= netAmountPaise) return 'paid';
  if (paidAmountPaise > 0) return 'partially_paid';
  return 'pending';
}

export function isChargeOverdue(
  dueDate: string,
  gracePeriodDays: number,
  status: RentChargeStatus,
  todayKolkata: string,
): boolean {
  if (status !== 'pending' && status !== 'partially_paid') {
    return false;
  }
  const effectiveDueEnd = addDaysYmd(dueDate, Math.max(0, gracePeriodDays));
  return todayKolkata > effectiveDueEnd;
}

export function daysOverdue(
  dueDate: string,
  gracePeriodDays: number,
  status: RentChargeStatus,
  todayKolkata: string,
): number {
  if (!isChargeOverdue(dueDate, gracePeriodDays, status, todayKolkata)) {
    return 0;
  }
  const effectiveDueEnd = addDaysYmd(dueDate, Math.max(0, gracePeriodDays));
  return Math.max(0, diffDaysBetween(effectiveDueEnd, todayKolkata));
}

function resolveActiveTerm(
  terms: LeaseTermSnapshot[],
  dateYmd: string,
  fallback: LeaseTermSnapshot,
): LeaseTermSnapshot {
  let matched: LeaseTermSnapshot | undefined;
  for (const term of terms) {
    if (
      term.effectiveFrom <= dateYmd &&
      (!term.effectiveTo || dateYmd < term.effectiveTo)
    ) {
      matched = term;
    }
  }
  if (matched) return matched;
  // If date precedes all recorded term snapshots, fall back to the earliest snapshot
  return terms[0] ?? fallback;
}

/**
 * Generates reproducible rent billing periods up to `upToDate` (inclusive of period start)
 * using calendar-month boundaries, clamped month-end due dates, integer-paise proration,
 * and historical lease term snapshots when terms change mid-lease.
 *
 * Due-date anchoring depends on billing timing (default prepaid):
 * - prepaid: `dueDay` falls in the first month of the billing cycle
 *   (pay for the current month during that month).
 * - postpaid: `dueDay` falls in the month after the period ends
 *   (pay for a used month after that month concludes).
 * Overdue status is unchanged: it derives from the stored due date plus
 * grace, so a postpaid charge is never overdue during its own period.
 */
export function deriveLeaseRentPeriods(params: {
  startDate: string;
  endDate?: string | null;
  monthlyRentPaise: number;
  billingFrequency: BillingFrequency;
  dueDay: number;
  billingTiming?: BillingTiming;
  upToDate: string;
  termHistory?: LeaseTermSnapshot[];
}): DerivedRentPeriod[] {
  const {
    startDate,
    endDate,
    monthlyRentPaise,
    billingFrequency,
    dueDay,
    billingTiming,
    upToDate,
    termHistory,
  } = params;
  const effectiveHorizon = endDate && endDate < upToDate ? endDate : upToDate;
  if (effectiveHorizon < startDate) {
    return [];
  }

  const fallbackTerm: LeaseTermSnapshot = {
    effectiveFrom: startDate,
    effectiveTo: null,
    monthlyRentPaise,
    billingFrequency,
    dueDay,
    billingTiming: billingTiming ?? 'prepaid',
  };
  const terms =
    termHistory && termHistory.length > 0 ? termHistory : [fallbackTerm];

  const startParts = parseYmd(startDate);
  const periods: DerivedRentPeriod[] = [];

  let cursorYm = { year: startParts.year, month: startParts.month };

  while (true) {
    const periodMonthStart = formatYmd(cursorYm.year, cursorYm.month, 1);
    const periodStart =
      periodMonthStart < startDate ? startDate : periodMonthStart;
    if (periodStart > effectiveHorizon) {
      break;
    }

    const cycleTerm = resolveActiveTerm(terms, periodStart, fallbackTerm);
    const stepMonths =
      cycleTerm.billingFrequency === 'annual'
        ? 12
        : cycleTerm.billingFrequency === 'quarterly'
          ? 3
          : 1;

    const endAnchorYm = addMonthsToYm(
      cursorYm.year,
      cursorYm.month,
      stepMonths - 1,
    );
    const naturalPeriodEnd = formatYmd(
      endAnchorYm.year,
      endAnchorYm.month,
      daysInMonth(endAnchorYm.year, endAnchorYm.month),
    );
    const periodEnd =
      endDate && endDate < naturalPeriodEnd ? endDate : naturalPeriodEnd;

    if (periodEnd < periodStart) {
      break;
    }

    // Anchor due_day by billing timing, clamped into the anchor month:
    // prepaid -> first month of the cycle, never earlier than periodStart;
    // postpaid -> month after periodEnd (always after the period itself).
    let dueDate: string;
    if (cycleTerm.billingTiming === 'postpaid') {
      const periodEndParts = parseYmd(periodEnd);
      const anchorYm = addMonthsToYm(
        periodEndParts.year,
        periodEndParts.month,
        1,
      );
      dueDate = clampDueDate(anchorYm.year, anchorYm.month, cycleTerm.dueDay);
    } else {
      const clampedDue = clampDueDate(
        cursorYm.year,
        cursorYm.month,
        cycleTerm.dueDay,
      );
      dueDate = clampedDue < periodStart ? periodStart : clampedDue;
    }

    // Sum exact monthly rent or prorate partial edge months / mid-month term changes cleanly without floats
    let baseAmountPaise = 0;
    let isProrated = false;

    for (let m = 0; m < stepMonths; m++) {
      const ym = addMonthsToYm(cursorYm.year, cursorYm.month, m);
      const mStart = formatYmd(ym.year, ym.month, 1);
      const mDays = daysInMonth(ym.year, ym.month);
      const mEnd = formatYmd(ym.year, ym.month, mDays);

      const overlapStart = periodStart > mStart ? periodStart : mStart;
      const overlapEnd = periodEnd < mEnd ? periodEnd : mEnd;
      if (overlapEnd < overlapStart) {
        continue;
      }

      const occupiedDays = diffDaysInclusive(overlapStart, overlapEnd);
      if (occupiedDays < mDays) {
        isProrated = true;
      }

      // Split month overlap at any term effectiveFrom boundary inside (overlapStart, overlapEnd]
      const boundaries = new Set<string>([overlapStart]);
      for (const term of terms) {
        if (
          term.effectiveFrom > overlapStart &&
          term.effectiveFrom <= overlapEnd
        ) {
          boundaries.add(term.effectiveFrom);
        }
      }
      const sortedStarts = Array.from(boundaries).sort();

      for (let i = 0; i < sortedStarts.length; i++) {
        const segStart = sortedStarts[i];
        const segEnd =
          i + 1 < sortedStarts.length
            ? addDaysYmd(sortedStarts[i + 1], -1)
            : overlapEnd;
        if (segEnd < segStart) continue;

        const segTerm = resolveActiveTerm(terms, segStart, cycleTerm);
        const segDays = diffDaysInclusive(segStart, segEnd);
        if (segDays === mDays) {
          baseAmountPaise += segTerm.monthlyRentPaise;
        } else {
          baseAmountPaise += computeProratedAmountPaise(
            segTerm.monthlyRentPaise,
            segDays,
            mDays,
          );
        }
      }
    }

    periods.push({
      chargeType: isProrated ? 'prorated_rent' : 'rent',
      periodStart,
      periodEnd,
      dueDate,
      baseAmountPaise,
    });

    if (endDate && periodEnd >= endDate) {
      break;
    }
    cursorYm = addMonthsToYm(cursorYm.year, cursorYm.month, stepMonths);
  }

  return periods;
}
