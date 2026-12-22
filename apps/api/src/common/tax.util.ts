/**
 * Pure integer-paise GST/Tax and TDS breakdown calculator shared across
 * commercial leases, rent charges, lodge folios, dormitory charges, and accounting packs.
 */

export interface TaxCalculationInput {
  amountPaise: number;
  gstRateBps?: number | null;
  taxInclusive?: boolean | null;
  tdsRateBps?: number | null;
  supplierState?: string | null;
  supplierTaxId?: string | null;
  recipientState?: string | null;
  recipientTaxId?: string | null;
}

export interface TaxBreakdown {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
  tdsPaise: number;
  interState: boolean;
}

const GSTIN_PREFIX_RE = /^([0-9]{2})[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Compute the official Indian GSTIN mod-36 check digit for a 14-character
 * GSTIN prefix. Returns null when the input is not 14 base-36 characters.
 */
export function computeGstinCheckDigit(gstin14: string): string | null {
  const normalized = gstin14.trim().toUpperCase();
  if (!/^[0-9A-Z]{14}$/.test(normalized)) return null;
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const value = GSTIN_CHARS.indexOf(normalized[i]!);
    if (value < 0) return null;
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  const checkIndex = (36 - (sum % 36)) % 36;
  return GSTIN_CHARS[checkIndex] ?? null;
}

/** True when the value matches the 15-character GSTIN shape (ignoring check digit). */
export function matchesGstinShape(value?: string | null): boolean {
  if (!value) return false;
  return GSTIN_PREFIX_RE.test(value.trim().toUpperCase());
}

/** True when the value matches GSTIN shape AND passes the mod-36 check digit. */
export function hasValidGstinCheckDigit(value?: string | null): boolean {
  if (!value) return false;
  const normalized = value.trim().toUpperCase();
  if (!GSTIN_PREFIX_RE.test(normalized)) return false;
  const expected = computeGstinCheckDigit(normalized.slice(0, 14));
  return expected !== null && normalized[14] === expected;
}

/**
 * Determine whether supply is inter-state (IGST) vs intra-state (CGST + SGST).
 * Compares 2-digit tax registration state prefixes when valid GSTINs are supplied,
 * otherwise falls back to case-insensitive trimmed state names.
 */
export function isInterStateSupply(params: {
  supplierState?: string | null;
  supplierTaxId?: string | null;
  recipientState?: string | null;
  recipientTaxId?: string | null;
}): boolean {
  const supCode = params.supplierTaxId
    ?.trim()
    .toUpperCase()
    .match(GSTIN_PREFIX_RE)?.[1];
  const recCode = params.recipientTaxId
    ?.trim()
    .toUpperCase()
    .match(GSTIN_PREFIX_RE)?.[1];

  if (supCode && recCode) {
    return supCode !== recCode;
  }

  const supState = params.supplierState?.trim().toLowerCase();
  const recState = params.recipientState?.trim().toLowerCase();
  if (supState && recState) {
    return supState !== recState;
  }

  return false;
}

/**
 * Compute deterministic minor-unit (paise) tax and TDS components for a single
 * charge or line item. Negative/zero amounts yield zero taxes cleanly.
 */
export function computeTaxBreakdown(input: TaxCalculationInput): TaxBreakdown {
  const safeAmount = Math.max(0, Math.round(input.amountPaise || 0));
  const gstRateBps = Math.max(
    0,
    Math.min(10000, Math.round(input.gstRateBps ?? 0)),
  );
  const tdsRateBps = Math.max(
    0,
    Math.min(10000, Math.round(input.tdsRateBps ?? 0)),
  );
  const taxInclusive = Boolean(input.taxInclusive);

  if (safeAmount === 0) {
    return {
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      taxPaise: 0,
      totalPaise: 0,
      tdsPaise: 0,
      interState: false,
    };
  }

  let taxablePaise: number;
  let taxPaise: number;
  let totalPaise: number;

  if (gstRateBps === 0) {
    taxablePaise = safeAmount;
    taxPaise = 0;
    totalPaise = safeAmount;
  } else if (taxInclusive) {
    totalPaise = safeAmount;
    taxablePaise = Math.round((safeAmount * 10000) / (10000 + gstRateBps));
    taxPaise = totalPaise - taxablePaise;
  } else {
    taxablePaise = safeAmount;
    taxPaise = Math.round((safeAmount * gstRateBps) / 10000);
    totalPaise = taxablePaise + taxPaise;
  }

  const interState = isInterStateSupply({
    supplierState: input.supplierState,
    supplierTaxId: input.supplierTaxId,
    recipientState: input.recipientState,
    recipientTaxId: input.recipientTaxId,
  });

  const cgstPaise = interState ? 0 : Math.round(taxPaise / 2);
  const sgstPaise = interState ? 0 : taxPaise - cgstPaise;
  const igstPaise = interState ? taxPaise : 0;

  // TDS (withholding tax) is calculated on the taxable rent value excluding GST.
  const tdsPaise =
    tdsRateBps > 0 ? Math.round((taxablePaise * tdsRateBps) / 10000) : 0;

  return {
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    taxPaise,
    totalPaise,
    tdsPaise,
    interState,
  };
}

export function extractGstinStateCode(taxId?: string | null): string | null {
  if (!taxId) return null;
  const m = taxId.trim().toUpperCase().match(GSTIN_PREFIX_RE);
  return m ? m[1] : null;
}

/** True when the value is a valid 15-character GSTIN (shape + mod-36 check digit). */
export function isValidGstin(value?: string | null): boolean {
  return hasValidGstinCheckDigit(value);
}

/**
 * Counterparty tax IDs are free-form (GSTIN, PAN, or non-IN identifiers), so
 * only GSTIN-shaped values (15 characters starting with a 2-digit state code)
 * are validated for shape and mod-36 check digit; anything else is accepted as-is.
 */
export function isAcceptableTaxId(value?: string | null): boolean {
  if (!value) return true;
  const normalized = value.trim().toUpperCase();
  if (normalized === '') return true;
  if (normalized.length === 15 && /^\d{2}/.test(normalized)) {
    return hasValidGstinCheckDigit(normalized);
  }
  return true;
}

const INDIAN_STATE_CODE_BY_NAME: Record<string, string> = {
  'jammu and kashmir': '01',
  'jammu & kashmir': '01',
  'j&k': '01',
  'himachal pradesh': '02',
  punjab: '03',
  chandigarh: '04',
  uttarakhand: '05',
  uttaranchal: '05',
  haryana: '06',
  delhi: '07',
  'nct of delhi': '07',
  'new delhi': '07',
  rajasthan: '08',
  'uttar pradesh': '09',
  bihar: '10',
  sikkim: '11',
  'arunachal pradesh': '12',
  nagaland: '13',
  manipur: '14',
  mizoram: '15',
  tripura: '16',
  meghalaya: '17',
  assam: '18',
  'west bengal': '19',
  jharkhand: '20',
  odisha: '21',
  orissa: '21',
  chhattisgarh: '22',
  'madhya pradesh': '23',
  gujarat: '24',
  'dadra and nagar haveli and daman and diu': '25',
  'dadra and nagar haveli': '25',
  'daman and diu': '25',
  maharashtra: '27',
  'andhra pradesh': '37',
  karnataka: '29',
  goa: '30',
  lakshadweep: '31',
  kerala: '32',
  'tamil nadu': '33',
  puducherry: '34',
  pondicherry: '34',
  'andaman and nicobar islands': '35',
  telangana: '36',
  ladakh: '38',
};

/**
 * Resolve a free-form state name (or an already-numeric 2-digit code) to the
 * 2-digit GST state code used for place-of-supply reporting. Returns null
 * when the name is not a recognized Indian state/UT name.
 */
export function stateCodeFromName(stateName?: string | null): string | null {
  if (!stateName) return null;
  const normalized = stateName.trim().toLowerCase().replace(/\s+/g, ' ');
  if (normalized === '') return null;
  if (/^\d{2}$/.test(normalized)) return normalized;
  return INDIAN_STATE_CODE_BY_NAME[normalized] ?? null;
}
