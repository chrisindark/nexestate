import crypto from 'node:crypto';
import type { BarcodeKind } from '../common/types.js';

const GTIN_LENGTHS = new Set([8, 12, 13, 14]);

/** GS1 internal-use EAN-13 prefix reserved for in-store / restricted codes. */
export const INTERNAL_EAN13_PREFIX = '200';

function gtinCheckDigit(base: string): string {
  let sum = 0;
  for (let i = 0; i < base.length; i += 1) {
    const weight = (base.length - 1 - i) % 2 === 0 ? 3 : 1;
    sum += Number(base[i]) * weight;
  }
  return String((10 - (sum % 10)) % 10);
}

/** Builds a valid 13-digit EAN-13 from a 9-digit internal body ("200" + 9 digits). */
export function buildInternalEan13(bodyDigits: string): string {
  if (!/^\d{9}$/.test(bodyDigits)) {
    throw new Error('Internal EAN-13 body must be exactly 9 digits');
  }
  const base12 = `${INTERNAL_EAN13_PREFIX}${bodyDigits}`;
  return `${base12}${gtinCheckDigit(base12)}`;
}

/**
 * Generates a random internal EAN-13 (`200` + 9 digits + check digit).
 * Callers must still verify uniqueness inside the tenant/business scope.
 */
export function generateInternalEan13(
  digitSource: () => number = () => crypto.randomInt(0, 10),
): string {
  let body = '';
  for (let i = 0; i < 9; i += 1) {
    const raw = Number(digitSource());
    const digit = Number.isFinite(raw)
      ? Math.max(0, Math.min(9, Math.trunc(raw)))
      : 0;
    body += String(digit);
  }
  return buildInternalEan13(body);
}

export function isInternalEan13(raw: string | null | undefined): boolean {
  const code = raw?.trim() ?? '';
  return (
    code.length === 13 &&
    code.startsWith(INTERNAL_EAN13_PREFIX) &&
    isValidGtin(code)
  );
}

/**
 * Validates a GS1 barcode (GTIN-8, UPC-A/GTIN-12, EAN-13/GTIN-13, GTIN-14)
 * using the standard mod-10 check digit. Non-numeric or other lengths are not
 * real product barcodes.
 */
export function isValidGtin(raw: string | null | undefined): boolean {
  const code = raw?.trim() ?? '';
  if (!/^\d+$/.test(code) || !GTIN_LENGTHS.has(code.length)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < code.length - 1; i += 1) {
    const distanceFromRight = code.length - 2 - i;
    const weight = distanceFromRight % 2 === 0 ? 3 : 1;
    sum += Number(code[i]) * weight;
  }

  const expected = (10 - (sum % 10)) % 10;
  return expected === Number(code[code.length - 1]);
}

/**
 * Classifies a barcode without user input: a valid GTIN is shared/catalog
 * eligible, anything else is a tenant-private custom code.
 */
export function autoDetectBarcodeKind(
  barcode: string | null | undefined,
): BarcodeKind | null {
  const code = barcode?.trim();
  if (!code) return null;
  return isValidGtin(code) && !isInternalEan13(code) ? 'gtin' : 'custom';
}
