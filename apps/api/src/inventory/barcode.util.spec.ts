import { describe, expect, it } from 'vitest';
import { autoDetectBarcodeKind, isValidGtin } from './barcode.util.js';

describe('isValidGtin', () => {
  it('accepts real GTIN-8, GTIN-12, GTIN-13 and GTIN-14 values', () => {
    expect(isValidGtin('96385074')).toBe(true);
    expect(isValidGtin('036000291452')).toBe(true);
    expect(isValidGtin('4006381333931')).toBe(true);
    expect(isValidGtin('10036000291459')).toBe(true);
  });

  it('rejects wrong check digits, lengths and non-numeric codes', () => {
    expect(isValidGtin('4006381333932')).toBe(false);
    expect(isValidGtin('123456789')).toBe(false);
    expect(isValidGtin('CUSTOM-123')).toBe(false);
    expect(isValidGtin('')).toBe(false);
    expect(isValidGtin(null)).toBe(false);
  });
});

describe('autoDetectBarcodeKind', () => {
  it('classifies valid GTINs as gtin', () => {
    expect(autoDetectBarcodeKind('4006381333931')).toBe('gtin');
  });

  it('classifies anything else as tenant-private custom', () => {
    expect(autoDetectBarcodeKind('INT-0001')).toBe('custom');
    expect(autoDetectBarcodeKind('8901063012999')).toBe('custom');
  });

  it('returns null for a missing barcode', () => {
    expect(autoDetectBarcodeKind('')).toBeNull();
    expect(autoDetectBarcodeKind(undefined)).toBeNull();
  });
});
