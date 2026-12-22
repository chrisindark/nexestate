/**
 * Deterministic minor-unit (integer paise) largest-remainder allocation.
 * Guarantees `sum(result) === amountPaise` down to 0 paise discrepancy.
 */
export function allocateMinorUnits(
  amountPaise: number,
  weights: number[],
): number[] {
  const safeTotal = Math.trunc(amountPaise);
  if (weights.length === 0) return [];
  if (weights.length === 1) return [safeTotal];

  const sign = safeTotal < 0 ? -1 : 1;
  const absTotal = Math.abs(safeTotal);
  const weightSum = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (weightSum <= 0) {
    throw new Error('Weights must sum to a positive number.');
  }

  const shares = weights.map((rawW, index) => {
    const w = Math.max(0, rawW);
    const numerator = BigInt(absTotal) * BigInt(Math.round(w * 1000));
    const denominator = BigInt(Math.round(weightSum * 1000));
    const quotient = Number(numerator / denominator);
    const remainder = numerator % denominator;
    return { index, quotient, remainder };
  });

  let allocated = shares.reduce((acc, s) => acc + s.quotient, 0);
  const leftover = absTotal - allocated;

  shares.sort((a, b) => {
    if (b.remainder > a.remainder) return 1;
    if (b.remainder < a.remainder) return -1;
    return a.index - b.index;
  });

  for (let i = 0; i < leftover; i++) {
    shares[i].quotient += 1;
    allocated += 1;
  }

  shares.sort((a, b) => a.index - b.index);
  return shares.map((s) => sign * s.quotient);
}

export interface SplitBillShare {
  shareIndex: number;
  label: string;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
}

export function splitBillEvenly(params: {
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  sharesCount: number;
}): SplitBillShare[] {
  if (params.sharesCount < 2 || !Number.isInteger(params.sharesCount)) {
    throw new Error('sharesCount must be an integer >= 2.');
  }
  const weights = Array.from({ length: params.sharesCount }, () => 1);
  return splitBillByWeights({
    ...params,
    labels: weights.map((_, i) => `Guest ${i + 1}`),
    weights,
  });
}

export function splitBillByWeights(params: {
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  weights: number[];
  labels?: string[];
}): SplitBillShare[] {
  const subtotals = allocateMinorUnits(params.subtotalPaise, params.weights);
  const taxes = allocateMinorUnits(params.taxPaise, params.weights);
  const discounts = allocateMinorUnits(params.discountPaise, params.weights);

  return params.weights.map((_, i) => ({
    shareIndex: i,
    label: params.labels?.[i] ?? `Guest ${i + 1}`,
    subtotalPaise: subtotals[i],
    taxPaise: taxes[i],
    discountPaise: discounts[i],
    totalPaise: subtotals[i] + taxes[i] - discounts[i],
  }));
}
