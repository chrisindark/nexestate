import { formatPaise, rupeesToPaiseExact } from '@nexestate/api-client';
import type { SplitTenderMethod } from '@nexestate/types';

export interface SplitLegInput {
  paymentMethod: SplitTenderMethod;
  amountRupees: string;
  tenderedRupees?: string;
  isPending: boolean;
  externalReference: string;
}

export interface SplitPaymentPayload {
  paymentMethod: SplitTenderMethod;
  amountPaise: number;
  tenderedPaise?: number;
  paymentState?: 'PENDING' | 'CAPTURED';
  externalReference?: string;
}

export type BuildSplitPaymentsResult =
  | { ok: true; payments: SplitPaymentPayload[] }
  | { ok: false; error: string };

/**
 * Validate the split-tender legs entered at the counter and build the
 * checkout payload. Pure logic (extracted from PosView) so the tender
 * rules are unit-testable without rendering the checkout screen:
 * every leg must be positive, cash tendered defaults to the leg amount
 * when left blank (no change entry in split mode), a cash tender below
 * the leg amount is rejected, and the legs must sum to the bill total.
 */
export function buildSplitPaymentsPayload(
  legs: SplitLegInput[],
  totalPaise: number,
): BuildSplitPaymentsResult {
  const built: SplitPaymentPayload[] = [];
  let sum = 0;
  for (const leg of legs) {
    const amt = rupeesToPaiseExact(leg.amountRupees || '0');
    if (Number.isNaN(amt) || amt <= 0) {
      return {
        ok: false,
        error: 'Every split tender leg must have a positive amount.',
      };
    }
    sum += amt;
    let cashTenderedPaise: number | undefined;
    if (leg.paymentMethod === 'CASH') {
      cashTenderedPaise = leg.tenderedRupees?.trim()
        ? rupeesToPaiseExact(leg.tenderedRupees)
        : amt;
      if (Number.isNaN(cashTenderedPaise) || cashTenderedPaise < amt) {
        return {
          ok: false,
          error: 'Cash tendered must be at least the cash leg amount.',
        };
      }
    }
    built.push({
      paymentMethod: leg.paymentMethod,
      amountPaise: amt,
      ...(cashTenderedPaise !== undefined
        ? { tenderedPaise: cashTenderedPaise }
        : {}),
      ...(leg.paymentMethod === 'UPI' || leg.paymentMethod === 'CARD'
        ? {
            paymentState: leg.isPending
              ? ('PENDING' as const)
              : ('CAPTURED' as const),
            ...(leg.externalReference.trim()
              ? { externalReference: leg.externalReference.trim() }
              : {}),
          }
        : {}),
    });
  }
  if (sum !== totalPaise) {
    return {
      ok: false,
      error: `Split tender total (${formatPaise(sum)}) must match bill total (${formatPaise(totalPaise)}).`,
    };
  }
  return { ok: true, payments: built };
}
