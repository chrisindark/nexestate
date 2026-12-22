import { describe, expect, it } from 'vitest';
import {
  computeGstinCheckDigit,
  computeTaxBreakdown,
  extractGstinStateCode,
  hasValidGstinCheckDigit,
  isAcceptableTaxId,
  isInterStateSupply,
  isValidGstin,
  matchesGstinShape,
  stateCodeFromName,
} from './tax.util.js';

describe('tax.util', () => {
  it('computes intra-state exclusive GST and TDS accurately in integer paise', () => {
    const res = computeTaxBreakdown({
      amountPaise: 5_000_000, // 50,000.00
      gstRateBps: 1800, // 18%
      taxInclusive: false,
      tdsRateBps: 1000, // 10%
      supplierState: 'Karnataka',
      recipientState: 'Karnataka',
    });

    expect(res).toEqual({
      taxablePaise: 5_000_000,
      cgstPaise: 450_000,
      sgstPaise: 450_000,
      igstPaise: 0,
      taxPaise: 900_000,
      totalPaise: 5_900_000,
      tdsPaise: 500_000,
      interState: false,
    });
  });

  it('computes inter-state IGST and odd-paise CGST/SGST splits deterministically', () => {
    const inter = computeTaxBreakdown({
      amountPaise: 1_000_000,
      gstRateBps: 1200,
      supplierTaxId: '29AABCU9603R1ZJ',
      recipientTaxId: '27AAACB1234C1ZF',
    });
    expect(inter.interState).toBe(true);
    expect(inter.igstPaise).toBe(120_000);
    expect(inter.cgstPaise).toBe(0);
    expect(inter.sgstPaise).toBe(0);
    expect(inter.totalPaise).toBe(1_120_000);

    const odd = computeTaxBreakdown({
      amountPaise: 105,
      gstRateBps: 500,
      taxInclusive: true,
    });
    expect(odd.taxablePaise + odd.taxPaise).toBe(105);
    expect(odd.cgstPaise + odd.sgstPaise).toBe(odd.taxPaise);
    expect(extractGstinStateCode('29AABCU9603R1ZJ')).toBe('29');
    expect(
      isInterStateSupply({
        supplierState: 'Karnataka',
        recipientState: 'Maharashtra',
      }),
    ).toBe(true);
  });

  it('validates GSTIN shape and mod-36 check digit and resolves state codes', () => {
    expect(computeGstinCheckDigit('29AABCU9603R1Z')).toBe('J');
    expect(computeGstinCheckDigit('27AAACB1234C1Z')).toBe('F');
    expect(computeGstinCheckDigit('short')).toBeNull();

    expect(matchesGstinShape('29AABCU9603R1ZM')).toBe(true);
    expect(hasValidGstinCheckDigit('29AABCU9603R1ZM')).toBe(false);
    expect(hasValidGstinCheckDigit('29AABCU9603R1ZJ')).toBe(true);

    expect(isValidGstin('29AABCU9603R1ZJ')).toBe(true);
    expect(isValidGstin('29AABCU9603R1ZM')).toBe(false); // bad mod-36 check digit
    expect(isValidGstin('29AABCU9603R1Z')).toBe(false);
    expect(isValidGstin(null)).toBe(false);

    // Only 15-char values starting with a state code are validated for GSTIN shape + check digit;
    // PANs and other free-form IDs pass through untouched.
    expect(isAcceptableTaxId('29AABCU9603R1ZJ')).toBe(true);
    expect(isAcceptableTaxId('29AABCU9603R1ZM')).toBe(false);
    expect(isAcceptableTaxId('29AABCU9603R1Z!')).toBe(false);
    expect(isAcceptableTaxId('ABCDE1234F')).toBe(true);
    expect(isAcceptableTaxId('VAT-998877')).toBe(true);
    expect(isAcceptableTaxId('')).toBe(true);
    expect(isAcceptableTaxId(null)).toBe(true);
    expect(isAcceptableTaxId(undefined)).toBe(true);

    expect(stateCodeFromName('Karnataka')).toBe('29');
    expect(stateCodeFromName(' 09 ')).toBe('09');
    expect(stateCodeFromName('orissa')).toBe('21');
    expect(stateCodeFromName('Jammu & Kashmir')).toBe('01');
    expect(stateCodeFromName('Atlantis')).toBeNull();
    expect(stateCodeFromName(null)).toBeNull();
    expect(stateCodeFromName('')).toBeNull();
  });
});
