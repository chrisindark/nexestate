import { describe, expect, it } from 'vitest';
import { computeItcNetting } from './gst-netting.util.js';

describe('computeItcNetting (Rule 88A / Sec 49(5))', () => {
  it('offsets IGST -> IGST -> CGST -> SGST first, and never cross-utilizes CGST against SGST', () => {
    const result = computeItcNetting({
      output: {
        igstPaise: 5_000,
        cgstPaise: 10_000,
        sgstPaise: 10_000,
      },
      inputBills: [
        {
          taxPaise: 18_000,
          igstPaise: 18_000,
          cgstPaise: 0,
          sgstPaise: 0,
          itcEligible: true,
        },
        {
          taxPaise: 6_000,
          cgstPaise: 6_000,
          sgstPaise: 0,
          igstPaise: 0,
          itcEligible: true,
        },
      ],
    });

    // IGST 18k -> IGST 5k, CGST 10k, SGST 3k.
    // CGST 6k has 0 CGST output left and 0 IGST output left; MUST NOT offset SGST 7k!
    expect(result.utilization).toEqual({
      igstToIgstPaise: 5_000,
      igstToCgstPaise: 10_000,
      igstToSgstPaise: 3_000,
      cgstToCgstPaise: 0,
      cgstToIgstPaise: 0,
      sgstToSgstPaise: 0,
      sgstToIgstPaise: 0,
    });
    expect(result.netCashPayable).toEqual({
      igstPaise: 0,
      cgstPaise: 0,
      sgstPaise: 7_000,
      totalPaise: 7_000,
    });
    expect(result.itcCarryForward).toEqual({
      igstPaise: 0,
      cgstPaise: 6_000,
      sgstPaise: 0,
      totalPaise: 6_000,
    });
    expect(result.inputItc.explicitSplitCount).toBe(2);
    expect(result.inputItc.estimatedFromTotalCount).toBe(0);
  });

  it('never lets SGST credit offset CGST liability and allows CGST/SGST -> IGST after IGST ITC is zero', () => {
    const result = computeItcNetting({
      output: {
        igstPaise: 10_000,
        cgstPaise: 5_000,
        sgstPaise: 2_000,
      },
      inputBills: [
        {
          taxPaise: 9_000,
          cgstPaise: 0,
          sgstPaise: 9_000,
          igstPaise: 0,
          itcEligible: true,
        },
        {
          taxPaise: 1_000,
          cgstPaise: 1_000,
          sgstPaise: 0,
          igstPaise: 0,
          itcEligible: true,
        },
      ],
    });

    // CGST 1k -> CGST 1k (4k CGST still payable; SGST cannot cover it).
    // SGST 9k -> SGST 2k, then remaining 7k SGST -> IGST 7k (3k IGST still payable).
    expect(result.utilization.sgstToSgstPaise).toBe(2_000);
    expect(result.utilization.sgstToIgstPaise).toBe(7_000);
    expect(result.netCashPayable).toEqual({
      igstPaise: 3_000,
      cgstPaise: 4_000,
      sgstPaise: 0,
      totalPaise: 7_000,
    });
    expect(result.itcCarryForward.totalPaise).toBe(0);
  });

  it('excludes ineligible tax bills and flags legacy bills estimated from total tax', () => {
    const result = computeItcNetting({
      output: {
        igstPaise: 0,
        cgstPaise: 1_000,
        sgstPaise: 1_000,
      },
      inputBills: [
        {
          taxPaise: 1_000,
          interState: false,
          itcEligible: true,
        },
        {
          taxPaise: 500,
          itcEligible: false,
        },
      ],
    });

    expect(result.inputItc.explicitSplitCount).toBe(0);
    expect(result.inputItc.estimatedFromTotalCount).toBe(1);
    expect(result.inputItc.ineligibleTaxPaise).toBe(500);
    expect(result.inputItc.cgstPaise).toBe(500);
    expect(result.inputItc.sgstPaise).toBe(500);
    expect(result.netCashPayable.totalPaise).toBe(1_000);
  });
});
