import { describe, expect, it } from 'vitest';
import {
  autoDetectBarcodeKind,
  buildInternalEan13,
  generateInternalEan13,
  isInternalEan13,
  isValidGtin,
} from './barcode.util.js';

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

  it('treats generated 200-prefix internal EAN-13 codes as tenant-private custom', () => {
    const code = buildInternalEan13('123456789');
    expect(isValidGtin(code)).toBe(true);
    expect(isInternalEan13(code)).toBe(true);
    expect(autoDetectBarcodeKind(code)).toBe('custom');
  });
});

describe('internal EAN-13 generator', () => {
  it('builds a valid 13-digit EAN-13 with internal 200 prefix and check digit', () => {
    const code = buildInternalEan13('000000001');
    expect(code).toMatch(/^200\d{10}$/);
    expect(isValidGtin(code)).toBe(true);
    expect(isInternalEan13(code)).toBe(true);
  });

  it('generates valid internal EAN-13 codes from the default and custom digit sources', () => {
    const generated = generateInternalEan13();
    expect(generated).toMatch(/^200\d{10}$/);
    expect(isValidGtin(generated)).toBe(true);
    expect(isInternalEan13(generated)).toBe(true);

    let next = 0;
    const deterministic = generateInternalEan13(() => {
      next += 1;
      return next;
    });
    expect(deterministic).toBe(buildInternalEan13('123456789'));
    expect(isValidGtin(deterministic)).toBe(true);
  });

  it('rejects malformed internal codes', () => {
    expect(isInternalEan13('4006381333931')).toBe(false);
    expect(isInternalEan13('2000000000000')).toBe(false);
    expect(isInternalEan13(null)).toBe(false);
  });
});
