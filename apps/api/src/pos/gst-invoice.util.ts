/**
 * GST invoice helpers for B2C retail POS sales.
 *
 * Money is handled in integer paise throughout; only the final display values
 * are converted to rupee strings. For an unregistered (B2C) recipient the
 * place of supply is the supplier's state, so tax is always split CGST + SGST.
 * The IGST column remains in the summary at zero for schema/exports parity.
 */
import type pg from 'pg';
import { getTodayKolkata } from '../common/date.util.js';
import { paiseToRupees } from '../common/money.util.js';
import type {
  GstTaxSummaryLine,
  PosDocumentType,
  SalesOrderItem,
} from '../common/types.js';

/** Indian financial year (April–March), e.g. 2026-27 for any date in FY 2026-27. */
export function indianFinancialYear(date: Date): string {
  const [year, month] = getTodayKolkata(date).split('-').map(Number);
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

function taxableValuePaise(item: SalesOrderItem): number {
  const embeddedTax = item.taxInclusive === false ? 0 : (item.taxPaise ?? 0);
  return item.totalPaise - embeddedTax;
}

/**
 * Build the HSN/rate slab summary printed on the tax invoice.
 *
 * The order-level discount is allocated across slabs in proportion to their
 * taxable value, with the final slab absorbing the rounding remainder so the
 * summary reconciles exactly with the charged order totals.
 */
export function buildGstTaxSummary(
  items: SalesOrderItem[],
  discountPaise: number,
  interState = false,
  additionalTaxPaise = 0,
): GstTaxSummaryLine[] {
  const groups = new Map<
    string,
    {
      hsnSacCode: string | null;
      gstRateBps: number;
      taxablePaise: number;
      taxPaise: number;
    }
  >();

  for (const item of items) {
    const key = `${item.hsnSacCode ?? ''}|${item.gstRateBps ?? 0}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        hsnSacCode: item.hsnSacCode ?? null,
        gstRateBps: item.gstRateBps ?? 0,
        taxablePaise: 0,
        taxPaise: 0,
      };
      groups.set(key, group);
    }
    group.taxablePaise += taxableValuePaise(item);
    group.taxPaise += item.taxPaise ?? 0;
  }

  const ordered = [...groups.values()];
  const totalTaxable = ordered.reduce(
    (sum, group) => sum + group.taxablePaise,
    0,
  );
  const totalDiscount = Math.max(0, Math.round(discountPaise));
  let discountRemaining = totalDiscount;

  const lines = ordered.map((group, index) => {
    const share =
      totalTaxable > 0 && index < ordered.length - 1
        ? Math.round((totalDiscount * group.taxablePaise) / totalTaxable)
        : Math.min(discountRemaining, group.taxablePaise);
    const allocatedDiscount = Math.max(0, Math.min(share, group.taxablePaise));
    discountRemaining -= allocatedDiscount;

    const netTaxable = Math.max(0, group.taxablePaise - allocatedDiscount);
    const cgstPaise = interState ? 0 : Math.round(group.taxPaise / 2);
    const sgstPaise = interState ? 0 : group.taxPaise - cgstPaise;
    const igstPaise = interState ? group.taxPaise : 0;

    return {
      hsnSacCode: group.hsnSacCode,
      gstRateBps: group.gstRateBps,
      taxableValueRupees: paiseToRupees(netTaxable),
      cgstRupees: paiseToRupees(cgstPaise),
      sgstRupees: paiseToRupees(sgstPaise),
      igstRupees: paiseToRupees(igstPaise),
      totalTaxRupees: paiseToRupees(group.taxPaise),
    };
  });

  // A cashier's manual tax adjustment is not tied to an item HSN, but it is
  // still part of the charged tax and must appear on the invoice.
  if (additionalTaxPaise > 0) {
    const cgstPaise = interState ? 0 : Math.round(additionalTaxPaise / 2);
    lines.push({
      hsnSacCode: 'MANUAL',
      gstRateBps: 0,
      taxableValueRupees: '0.00',
      cgstRupees: paiseToRupees(cgstPaise),
      sgstRupees: paiseToRupees(additionalTaxPaise - cgstPaise),
      igstRupees: paiseToRupees(interState ? additionalTaxPaise : 0),
      totalTaxRupees: paiseToRupees(additionalTaxPaise),
    });
  }

  return lines;
}

const ONES = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function belowThousandToWords(value: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (remainder >= 20) {
    const tens = TENS[Math.floor(remainder / 10)];
    const ones = remainder % 10 > 0 ? ONES[remainder % 10] : '';
    parts.push([tens, ones].filter(Boolean).join('-'));
  } else if (remainder > 0) {
    parts.push(ONES[remainder]);
  }
  return parts.join(' ');
}

function numberToWordsIndian(value: number): string {
  if (value === 0) return 'Zero';
  const groups = [
    { size: 10_000_000, label: 'Crore' },
    { size: 100_000, label: 'Lakh' },
    { size: 1_000, label: 'Thousand' },
    { size: 1, label: '' },
  ];
  const parts: string[] = [];
  let remaining = value;
  for (const group of groups) {
    const count = Math.floor(remaining / group.size);
    remaining %= group.size;
    if (count > 0) {
      parts.push(
        `${belowThousandToWords(count)}${group.label ? ` ${group.label}` : ''}`,
      );
    }
  }
  return parts.join(' ');
}

/** Amount in words as printed on Indian GST invoices. */
export function amountInWords(paise: number): string {
  const safePaise = Math.max(0, Math.round(paise));
  const rupees = Math.floor(safePaise / 100);
  const fraction = safePaise % 100;
  const words = numberToWordsIndian(rupees);
  const rupeeLabel = rupees === 1 ? 'Rupee' : 'Rupees';
  const paiseWords =
    fraction > 0 ? ` and ${numberToWordsIndian(fraction)} Paise` : '';
  return `${words} ${rupeeLabel}${paiseWords} Only`;
}

const DOC_TYPE_PREFIX: Record<PosDocumentType, string> = {
  TAX_INVOICE: 'INV',
  ESTIMATE: 'EST',
  CREDIT_NOTE: 'CN',
  ADVANCE_RECEIPT: 'ADV',
};

/** Normalize terminal prefix (e.g. "tab-1" -> "TAB1"); empty/blank defaults to ONLINE. */
export function sanitizeTerminalPrefix(raw?: string | null): string {
  const cleaned = (raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'ONLINE';
}

export interface DocumentNumberFormatOptions {
  customPrefix?: string | null;
  formatTemplate?: string | null;
  padding?: number | null;
  date?: Date;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function istDateParts(date: Date): {
  yyyy: string;
  yy: string;
  mm: string;
  dd: string;
} {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const yyyy = String(ist.getUTCFullYear());
  return {
    yyyy,
    yy: yyyy.slice(-2),
    mm: String(ist.getUTCMonth() + 1).padStart(2, '0'),
    dd: String(ist.getUTCDate()).padStart(2, '0'),
  };
}

export function sanitizeInvoicePrefix(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned.length > 0 ? cleaned : null;
}

export const DOCUMENT_NUMBER_TOKENS = [
  '{DOC}',
  '{PREFIX}',
  '{TERMINAL}',
  '{FY}',
  '{FY_SHORT}',
  '{YYYY}',
  '{YY}',
  '{MM}',
  '{DD}',
  '{SEQ}',
] as const;

const DOCUMENT_NUMBER_TOKEN_SET = new Set<string>(DOCUMENT_NUMBER_TOKENS);
const DOCUMENT_NUMBER_TEMPLATE_CHARS = /^[A-Za-z0-9_{}/.-]+$/;

/**
 * Validates a custom document-number format template. Returns an error
 * message when invalid, or null when acceptable.
 */
export function getDocumentNumberTemplateError(
  template: string | null | undefined,
  customPrefix?: string | null,
): string | null {
  const trimmed = template?.trim();
  if (!trimmed) return null;
  if (!DOCUMENT_NUMBER_TEMPLATE_CHARS.test(trimmed)) {
    return 'Format template may only contain letters, numbers, and - _ / . separators plus {TOKENS}.';
  }
  const tokens = Array.from(trimmed.matchAll(/\{([^{}]*)\}/g), (m) => m[0]);
  const stripped = trimmed.replace(/\{[^{}]*\}/g, '');
  if (/[{}]/.test(stripped)) {
    return 'Format template has unmatched braces.';
  }
  for (const token of tokens) {
    if (!DOCUMENT_NUMBER_TOKEN_SET.has(token)) {
      return `Unknown format template token ${token}. Allowed: ${DOCUMENT_NUMBER_TOKENS.join(' ')}.`;
    }
  }
  if (!trimmed.includes('{SEQ}')) {
    return 'Format template must include {SEQ} so each document number is unique.';
  }
  if (sanitizeInvoicePrefix(customPrefix)) {
    if (!trimmed.includes('{DOC}')) {
      return 'When a custom invoice prefix is set, the format template must include {DOC} so invoices, estimates, and credit notes never collide.';
    }
  } else if (!trimmed.includes('{DOC}') && !trimmed.includes('{PREFIX}')) {
    return 'Format template must include {DOC} or {PREFIX} to distinguish document types.';
  }
  return null;
}

/**
 * Reads the business's configured document-number formatting inside an open
 * transaction. Returns undefined when defaults should be used.
 */
export async function loadBusinessDocumentFormatOptionsInTx(
  client: pg.PoolClient,
  orgId: string,
  businessId: string,
): Promise<Omit<DocumentNumberFormatOptions, 'date'> | undefined> {
  const res = await client.query<{
    pos_invoice_prefix: string | null;
    pos_invoice_format: string | null;
    pos_invoice_padding: number | string | null;
  }>(
    `SELECT pos_invoice_prefix, pos_invoice_format, pos_invoice_padding
     FROM public.businesses
     WHERE organization_id = $1 AND id = $2
     LIMIT 1`,
    [orgId, businessId],
  );
  const row = res.rows[0];
  if (!row) return undefined;
  const padding =
    row.pos_invoice_padding == null ? null : Number(row.pos_invoice_padding);
  const hasCustom =
    Boolean(row.pos_invoice_prefix) ||
    Boolean(row.pos_invoice_format) ||
    (padding !== null && Number.isFinite(padding) && padding !== 6);
  if (!hasCustom) return undefined;
  return {
    customPrefix: row.pos_invoice_prefix ?? null,
    formatTemplate: row.pos_invoice_format ?? null,
    padding: padding ?? 6,
  };
}

export function formatDocumentNumber(
  documentType: PosDocumentType,
  financialYear: string,
  sequence: number,
  terminalPrefix = 'ONLINE',
  options?: DocumentNumberFormatOptions,
): string {
  const docCode = DOC_TYPE_PREFIX[documentType];
  const terminal = sanitizeTerminalPrefix(terminalPrefix);
  const rawPad = Number(options?.padding ?? 6);
  const pad = Number.isInteger(rawPad) ? Math.min(10, Math.max(3, rawPad)) : 6;
  const seqStr = String(sequence).padStart(pad, '0');
  const template = options?.formatTemplate?.trim();
  const customPrefix = sanitizeInvoicePrefix(options?.customPrefix);

  if (!template && !customPrefix && pad === 6) {
    return terminal === 'ONLINE'
      ? `${docCode}-${financialYear}-${seqStr}`
      : `${docCode}-${terminal}-${financialYear}-${seqStr}`;
  }

  const effectiveTemplate =
    template ||
    (terminal === 'ONLINE'
      ? '{PREFIX}-{FY}-{SEQ}'
      : '{PREFIX}-{TERMINAL}-{FY}-{SEQ}');
  const fyShort = financialYear
    .replace(/^(\d{2})(\d{2})-(\d{2})$/, '$2$3')
    .replace('-', '');
  const parts = istDateParts(options?.date ?? new Date());
  const effectivePrefix = customPrefix ?? docCode;

  return effectiveTemplate
    .replaceAll('{DOC}', docCode)
    .replaceAll('{PREFIX}', effectivePrefix)
    .replaceAll('{TERMINAL}', terminal === 'ONLINE' ? '' : terminal)
    .replaceAll('{FY_SHORT}', fyShort)
    .replaceAll('{FY}', financialYear)
    .replaceAll('{YYYY}', parts.yyyy)
    .replaceAll('{YY}', parts.yy)
    .replaceAll('{MM}', parts.mm)
    .replaceAll('{DD}', parts.dd)
    .replaceAll('{SEQ}', seqStr)
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Allocate the next sequential document number inside an open DB transaction.
 * Scoped by (organization_id, business_id, document_type, financial_year, terminal_prefix)
 * so online counters and offline devices never collide.
 */
export async function allocateDocumentNumberInTx(
  client: pg.PoolClient,
  orgId: string,
  businessId: string,
  documentType: PosDocumentType,
  date: Date,
  terminalPrefixInput?: string | null,
  formatOptions?: Omit<DocumentNumberFormatOptions, 'date'>,
): Promise<{
  number: string;
  terminalPrefix: string;
  financialYear: string;
  sequence: number;
}> {
  const financialYear = indianFinancialYear(date);
  const terminalPrefix = sanitizeTerminalPrefix(terminalPrefixInput);
  const effectiveFormatOptions =
    formatOptions ??
    (await loadBusinessDocumentFormatOptionsInTx(client, orgId, businessId));
  const result = await client.query<{ last_number: string | number }>(
    `INSERT INTO pos_invoice_sequences (
       organization_id, business_id, document_type, financial_year, terminal_prefix, last_number
     ) VALUES ($1, $2, $3, $4, $5, 1)
     ON CONFLICT (organization_id, business_id, document_type, financial_year, terminal_prefix)
     DO UPDATE SET last_number = pos_invoice_sequences.last_number + 1,
                   updated_at = CURRENT_TIMESTAMP
     RETURNING last_number`,
    [orgId, businessId, documentType, financialYear, terminalPrefix],
  );
  const sequence = Number(result.rows[0]?.last_number ?? 1);
  return {
    number: formatDocumentNumber(
      documentType,
      financialYear,
      sequence,
      terminalPrefix,
      effectiveFormatOptions ? { ...effectiveFormatOptions, date } : undefined,
    ),
    terminalPrefix,
    financialYear,
    sequence,
  };
}

/** Signed round-off in paise to nearest ₹1 (100 paise), within [-50, +50]. */
export function computeRoundOffPaise(rawTotalPaise: number): number {
  const rounded = Math.round(rawTotalPaise / 100) * 100;
  return rounded - rawTotalPaise;
}
