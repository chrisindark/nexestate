import { formatPaise } from '@/lib/api';

export interface FormattedAuditDiff {
  key: string;
  label: string;
  before: string;
  after: string;
}

const FIELD_LABELS: Record<string, string> = {
  roomId: 'Room',
  bedId: 'Bed',
  checkInDate: 'Check-in',
  checkOutDate: 'Check-out',
  startDate: 'Start date',
  endDate: 'End date',
  billingCycle: 'Billing cycle',
  adultsCount: 'Adults',
  childrenCount: 'Children',
  nightlyRatePaise: 'Nightly rate',
  feeAmountPaise: 'Fee amount',
  securityDepositPaise: 'Security deposit',
  dueDay: 'Due day',
  sacCode: 'SAC code',
  gstRateBps: 'GST rate',
  taxInclusive: 'Rate includes tax',
  notes: 'Notes',
};

const PAISE_FIELDS = new Set([
  'nightlyRatePaise',
  'feeAmountPaise',
  'securityDepositPaise',
]);

function formatBps(bps: number): string {
  const pct = (bps / 100).toFixed(2).replace(/\.?0+$/, '');
  return `${pct}%`;
}

function formatValue(
  key: string,
  val: unknown,
  lookups?: { room?: (id: string) => string; bed?: (id: string) => string },
): string {
  if (val === null || val === undefined || val === '') {
    if (key === 'endDate') return 'Ongoing';
    return '—';
  }
  if (key === 'roomId' && typeof val === 'string') {
    return lookups?.room?.(val) ?? val;
  }
  if (key === 'bedId' && typeof val === 'string') {
    return lookups?.bed?.(val) ?? val;
  }
  if (PAISE_FIELDS.has(key) && typeof val === 'number') {
    return formatPaise(val);
  }
  if (key === 'gstRateBps' && typeof val === 'number') {
    return formatBps(val);
  }
  if (key === 'taxInclusive' && typeof val === 'boolean') {
    return val ? 'Yes' : 'No';
  }
  if (typeof val === 'boolean') {
    return val ? 'Yes' : 'No';
  }
  return String(val);
}

/**
 * Extracts all `{ before, after }` field diffs stored in
 * `lodge_reservation_audit_logs.changes` / `dorm_allocation_audit_logs.changes`.
 */
export function formatHospitalityAuditDiffs(
  changes: Record<string, unknown> | undefined,
  lookups?: { room?: (id: string) => string; bed?: (id: string) => string },
): FormattedAuditDiff[] {
  if (!changes || typeof changes !== 'object') return [];
  const diffs: FormattedAuditDiff[] = [];

  for (const [key, raw] of Object.entries(changes)) {
    if (
      key === 'tariffAdjustment' ||
      key === 'chargeAdjustment' ||
      key === 'previousCheckedInAt'
    ) {
      continue;
    }
    if (
      raw &&
      typeof raw === 'object' &&
      !Array.isArray(raw) &&
      'before' in raw &&
      'after' in raw
    ) {
      const entry = raw as { before: unknown; after: unknown };
      diffs.push({
        key,
        label: FIELD_LABELS[key] ?? key,
        before: formatValue(key, entry.before, lookups),
        after: formatValue(key, entry.after, lookups),
      });
    }
  }
  return diffs;
}

export interface ChargeTaxFields {
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  taxablePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  taxPaise?: number;
}

/**
 * Formats a concise single-line SAC + GST + taxable/tax breakdown for folio
 * and bed-ledger charge rows.
 */
export function formatChargeTaxSummary(charge: ChargeTaxFields): string | null {
  const parts: string[] = [];
  const gstBps = charge.gstRateBps ?? 0;
  const taxPaise = charge.taxPaise ?? 0;
  const sac = charge.sacCode?.trim();

  if (sac) parts.push(`SAC ${sac}`);

  if (gstBps > 0 || taxPaise > 0) {
    parts.push(
      `GST ${formatBps(gstBps)} (${charge.taxInclusive ? 'incl.' : 'excl.'})`,
    );
    if (typeof charge.taxablePaise === 'number') {
      parts.push(`Taxable ${formatPaise(charge.taxablePaise)}`);
    }
    const taxSplit: string[] = [];
    if ((charge.cgstPaise ?? 0) > 0) {
      taxSplit.push(`CGST ${formatPaise(charge.cgstPaise ?? 0)}`);
    }
    if ((charge.sgstPaise ?? 0) > 0) {
      taxSplit.push(`SGST ${formatPaise(charge.sgstPaise ?? 0)}`);
    }
    if ((charge.igstPaise ?? 0) > 0) {
      taxSplit.push(`IGST ${formatPaise(charge.igstPaise ?? 0)}`);
    }
    if (taxSplit.length > 0) {
      parts.push(`Tax ${formatPaise(taxPaise)} (${taxSplit.join(' + ')})`);
    } else if (taxPaise > 0) {
      parts.push(`Tax ${formatPaise(taxPaise)}`);
    }
  } else if (parts.length > 0) {
    parts.push('No GST');
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}
