import { isValidEan13 } from './barcode-svg';

export const INTERNAL_EAN13_PREFIX = '200';

export function computeEan13CheckDigit(base12: string): string {
  if (!/^\d{12}$/.test(base12)) {
    throw new Error('EAN-13 base must be exactly 12 digits');
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(base12[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

export function buildInternalEan13(bodyDigits: string): string {
  if (!/^\d{9}$/.test(bodyDigits)) {
    throw new Error('Internal EAN-13 body must be exactly 9 digits');
  }
  const base12 = `${INTERNAL_EAN13_PREFIX}${bodyDigits}`;
  return `${base12}${computeEan13CheckDigit(base12)}`;
}

export function isInternalEan13(raw: string | null | undefined): boolean {
  const code = raw?.trim() ?? '';
  return (
    code.length === 13 &&
    code.startsWith(INTERNAL_EAN13_PREFIX) &&
    isValidEan13(code)
  );
}

function seedToNineDigits(seed: string): string {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  let digits = '';
  let state = hash;
  for (let i = 0; i < 9; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    digits += String(state % 10);
  }
  return digits;
}

/**
 * Generates a valid internal-use EAN-13 (`200` + 9 digits + check digit).
 * With a seed (e.g. product id) it is stable across renders/devices; without
 * one it is random. Callers persisting a new code must still check uniqueness.
 */
export function generateInternalBarcode(seed?: string): string {
  if (seed && seed.length > 0) {
    return buildInternalEan13(seedToNineDigits(seed));
  }
  let body = '';
  for (let i = 0; i < 9; i += 1) {
    body += String(Math.floor(Math.random() * 10));
  }
  return buildInternalEan13(body);
}
