/**
 * Pure integer-paise statutory GST Input Tax Credit (ITC) netting calculator
 * following India CGST Section 49(5) & Rule 88A cross-utilization order:
 *
 *   1. IGST credit offsets IGST output first.
 *   2. Remaining IGST credit offsets CGST output, then SGST output.
 *   3. Only after IGST credit is exhausted:
 *      - CGST credit offsets remaining CGST output, then remaining IGST output.
 *        (CGST credit NEVER offsets SGST output.)
 *      - SGST credit offsets remaining SGST output, then remaining IGST output.
 *        (SGST credit NEVER offsets CGST output.)
 *
 * Note: This provides an operational working estimate for CA review and never
 * submits statutory returns automatically.
 */

export interface TaxHeadAmounts {
  igstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
}

export interface ItcBillInput {
  taxPaise: number;
  cgstPaise?: number | null;
  sgstPaise?: number | null;
  igstPaise?: number | null;
  itcEligible?: boolean | null;
  interState?: boolean;
}

export interface ItcUtilizationBreakdown {
  igstToIgstPaise: number;
  igstToCgstPaise: number;
  igstToSgstPaise: number;
  cgstToCgstPaise: number;
  cgstToIgstPaise: number;
  sgstToSgstPaise: number;
  sgstToIgstPaise: number;
}

export interface ItcNettingSummary {
  output: TaxHeadAmounts & { totalPaise: number };
  inputItc: TaxHeadAmounts & {
    totalPaise: number;
    ineligibleTaxPaise: number;
    explicitSplitCount: number;
    estimatedFromTotalCount: number;
  };
  utilization: ItcUtilizationBreakdown;
  netCashPayable: TaxHeadAmounts & { totalPaise: number };
  itcCarryForward: TaxHeadAmounts & { totalPaise: number };
}

function clampNonNegativeInt(value: number | null | undefined): number {
  if (!Number.isFinite(value ?? 0)) return 0;
  return Math.max(0, Math.round(value ?? 0));
}

export function computeItcNetting(params: {
  output: TaxHeadAmounts;
  inputBills: ItcBillInput[];
}): ItcNettingSummary {
  // Negative net output (e.g. credit notes exceeding sales) is clamped at 0 payable.
  const outIgstRaw = Math.max(0, Math.round(params.output.igstPaise || 0));
  const outCgstRaw = Math.max(0, Math.round(params.output.cgstPaise || 0));
  const outSgstRaw = Math.max(0, Math.round(params.output.sgstPaise || 0));

  let inIgst = 0;
  let inCgst = 0;
  let inSgst = 0;
  let ineligibleTaxPaise = 0;
  let explicitSplitCount = 0;
  let estimatedFromTotalCount = 0;

  for (const bill of params.inputBills) {
    const taxTotal = clampNonNegativeInt(bill.taxPaise);
    if (taxTotal === 0) continue;

    if (bill.itcEligible === false) {
      ineligibleTaxPaise += taxTotal;
      continue;
    }

    const billCgst = clampNonNegativeInt(bill.cgstPaise);
    const billSgst = clampNonNegativeInt(bill.sgstPaise);
    const billIgst = clampNonNegativeInt(bill.igstPaise);
    const explicitSum = billCgst + billSgst + billIgst;

    if (explicitSum === taxTotal) {
      inCgst += billCgst;
      inSgst += billSgst;
      inIgst += billIgst;
      explicitSplitCount += 1;
      continue;
    }

    // Legacy or partial split: add any recorded head amounts, then allocate
    // the remainder deterministically using interState supply determination.
    const remainder = Math.max(0, taxTotal - explicitSum);
    inCgst += billCgst;
    inSgst += billSgst;
    inIgst += billIgst;
    if (remainder > 0) {
      if (bill.interState) {
        inIgst += remainder;
      } else {
        const half = Math.round(remainder / 2);
        inCgst += half;
        inSgst += remainder - half;
      }
      estimatedFromTotalCount += 1;
    } else {
      explicitSplitCount += 1;
    }
  }

  let remOutIgst = outIgstRaw;
  let remOutCgst = outCgstRaw;
  let remOutSgst = outSgstRaw;

  let remInIgst = inIgst;
  let remInCgst = inCgst;
  let remInSgst = inSgst;

  // Step 1: IGST ITC -> IGST -> CGST -> SGST
  const igstToIgstPaise = Math.min(remInIgst, remOutIgst);
  remInIgst -= igstToIgstPaise;
  remOutIgst -= igstToIgstPaise;

  const igstToCgstPaise = Math.min(remInIgst, remOutCgst);
  remInIgst -= igstToCgstPaise;
  remOutCgst -= igstToCgstPaise;

  const igstToSgstPaise = Math.min(remInIgst, remOutSgst);
  remInIgst -= igstToSgstPaise;
  remOutSgst -= igstToSgstPaise;

  // Step 2: CGST ITC -> CGST -> IGST (never SGST)
  const cgstToCgstPaise = Math.min(remInCgst, remOutCgst);
  remInCgst -= cgstToCgstPaise;
  remOutCgst -= cgstToCgstPaise;

  const cgstToIgstPaise = Math.min(remInCgst, remOutIgst);
  remInCgst -= cgstToIgstPaise;
  remOutIgst -= cgstToIgstPaise;

  // Step 3: SGST ITC -> SGST -> IGST (never CGST)
  const sgstToSgstPaise = Math.min(remInSgst, remOutSgst);
  remInSgst -= sgstToSgstPaise;
  remOutSgst -= sgstToSgstPaise;

  const sgstToIgstPaise = Math.min(remInSgst, remOutIgst);
  remInSgst -= sgstToIgstPaise;
  remOutIgst -= sgstToIgstPaise;

  return {
    output: {
      igstPaise: outIgstRaw,
      cgstPaise: outCgstRaw,
      sgstPaise: outSgstRaw,
      totalPaise: outIgstRaw + outCgstRaw + outSgstRaw,
    },
    inputItc: {
      igstPaise: inIgst,
      cgstPaise: inCgst,
      sgstPaise: inSgst,
      totalPaise: inIgst + inCgst + inSgst,
      ineligibleTaxPaise,
      explicitSplitCount,
      estimatedFromTotalCount,
    },
    utilization: {
      igstToIgstPaise,
      igstToCgstPaise,
      igstToSgstPaise,
      cgstToCgstPaise,
      cgstToIgstPaise,
      sgstToSgstPaise,
      sgstToIgstPaise,
    },
    netCashPayable: {
      igstPaise: remOutIgst,
      cgstPaise: remOutCgst,
      sgstPaise: remOutSgst,
      totalPaise: remOutIgst + remOutCgst + remOutSgst,
    },
    itcCarryForward: {
      igstPaise: remInIgst,
      cgstPaise: remInCgst,
      sgstPaise: remInSgst,
      totalPaise: remInIgst + remInCgst + remInSgst,
    },
  };
}
