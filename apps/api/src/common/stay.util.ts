import { diffDaysBetween, parseYmd } from './date.util.js';

/**
 * Checks whether two half-open stay intervals [startA, endA) and [startB, endB) overlap.
 * Same-day turnover (endA === startB or endB === startA) is NOT an overlap.
 */
export function halfOpenStaysOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  parseYmd(startA);
  parseYmd(endA);
  parseYmd(startB);
  parseYmd(endB);
  return startA < endB && endA > startB;
}

/**
 * Checks whether two bed allocation intervals overlap when endDate may be null (open-ended).
 * Uses inclusive dates except when an ended allocation finishes on the exact day a new one starts
 * (`endA === startB` is treated as non-overlapping handoff unless both are open on the same day).
 */
export function openEndedAllocationsOverlap(
  startA: string,
  endA: string | null | undefined,
  startB: string,
  endB: string | null | undefined,
): boolean {
  parseYmd(startA);
  parseYmd(startB);
  if (endA) parseYmd(endA);
  if (endB) parseYmd(endB);

  const aBeforeB = endA !== null && endA !== undefined && endA <= startB;
  const bBeforeA = endB !== null && endB !== undefined && endB <= startA;
  return !aBeforeB && !bBeforeA;
}

/**
 * Computes nights between check-in and check-out calendar dates (minimum 1 night for valid stay).
 */
export function computeStayNights(checkInDate: string, checkOutDate: string): number {
  const nights = diffDaysBetween(checkInDate, checkOutDate);
  if (nights <= 0) {
    throw new Error('checkOutDate must be after checkInDate.');
  }
  return nights;
}

/**
 * Computes folio totals from posted charges and posted payments.
 */
export function computeFolioBalance(
  charges: Array<{ totalPaise: number; status: 'posted' | 'void' }>,
  payments: Array<{ amountPaise: number; status: 'posted' | 'reversed' }>,
): {
  totalChargesPaise: number;
  totalPaymentsPaise: number;
  balanceDuePaise: number;
} {
  const totalChargesPaise = charges
    .filter((c) => c.status === 'posted')
    .reduce((sum, c) => sum + c.totalPaise, 0);
  const totalPaymentsPaise = payments
    .filter((p) => p.status === 'posted')
    .reduce((sum, p) => sum + p.amountPaise, 0);
  return {
    totalChargesPaise,
    totalPaymentsPaise,
    balanceDuePaise: totalChargesPaise - totalPaymentsPaise,
  };
}
