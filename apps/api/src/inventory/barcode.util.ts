import type { BarcodeKind } from '../common/types.js';

const GTIN_LENGTHS = new Set([8, 12, 13, 14]);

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
  return isValidGtin(code) ? 'gtin' : 'custom';
}
