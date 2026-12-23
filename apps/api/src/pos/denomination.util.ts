export const INR_DENOMINATIONS_PAISE = [
  50_000, // ₹500
  20_000, // ₹200
  10_000, // ₹100
  5_000, // ₹50
  2_000, // ₹20
  1_000, // ₹10
  500, // ₹5
  200, // ₹2
  100, // ₹1
] as const;

export interface DenominationBreakdown {
  /** Keyed by rupee string value: "500", "200", ..., "1" */
  counts: Record<string, number>;
  totalPaise: number;
}

/**
 * Computes exact integer-paise cash count from rupee note/coin counts.
 */
export function computeDenominationTotalPaise(
  counts: Record<string, number>,
): DenominationBreakdown {
  const normalized: Record<string, number> = {};
  let totalPaise = 0;

  for (const denomPaise of INR_DENOMINATIONS_PAISE) {
    const key = String(denomPaise / 100);
    const rawQty = Number(counts[key] ?? 0);
    const qty = Number.isInteger(rawQty) && rawQty > 0 ? rawQty : 0;
    if (qty > 0) {
      normalized[key] = qty;
      totalPaise += qty * denomPaise;
    }
  }

  return { counts: normalized, totalPaise };
}
