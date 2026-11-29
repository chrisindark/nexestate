/**
 * Lightweight RFC-4180 CSV / TSV parser and Indian POS row normalization helpers.
 */

export function parseCsvTable(rawText: string, delimiter?: ',' | '\t'): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  if (!text.trim()) return [];

  const firstNewline = text.indexOf('\n');
  const headerSample = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const resolvedDelimiter =
    delimiter ??
    ((headerSample.match(/\t/g)?.length ?? 0) > (headerSample.match(/,/g)?.length ?? 0)
      ? '\t'
      : ',');

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === resolvedDelimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
      continue;
    }

    if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      i += 1;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      continue;
    }

    currentCell += ch;
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

export function normalizeCsvHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseCsvRecords(rawText: string, delimiter?: ',' | '\t'): Array<{
  rowNumber: number;
  values: Record<string, string>;
}> {
  const table = parseCsvTable(rawText, delimiter);
  if (table.length < 2) return [];

  const headers = table[0].map(normalizeCsvHeader);
  const records: Array<{ rowNumber: number; values: Record<string, string> }> = [];

  for (let i = 1; i < table.length; i += 1) {
    const row = table[i];
    const values: Record<string, string> = {};
    for (let col = 0; col < headers.length; col += 1) {
      const key = headers[col];
      if (!key) continue;
      values[key] = (row[col] ?? '').trim();
    }
    records.push({ rowNumber: i + 1, values });
  }

  return records;
}

export function firstPresentValue(
  record: Record<string, string>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const val = record[key];
    if (val !== undefined && val.trim() !== '') {
      return val.trim();
    }
  }
  return undefined;
}

export function cleanOpenFoodFactsCategory(raw?: string): string | undefined {
  if (!raw) return undefined;
  const parts = raw
    .split(',')
    .map((part) => part.trim().replace(/^[a-z]{2}:/i, '').replace(/-/g, ' '))
    .filter(Boolean);
  if (parts.length === 0) return undefined;
  const leaf = parts[parts.length - 1];
  return leaf.slice(0, 128);
}

export function parseRupeesInputToPaise(raw?: string | number | null): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 100);
  }
  const cleaned = raw.trim().replace(/[₹,\s]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function parseBooleanFlag(raw?: string | boolean | null, defaultValue = true): boolean {
  if (typeof raw === 'boolean') return raw;
  if (!raw) return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (['false', '0', 'no', 'n', 'exclusive', 'excl'].includes(normalized)) {
    return false;
  }
  if (['true', '1', 'yes', 'y', 'inclusive', 'incl'].includes(normalized)) {
    return true;
  }
  return defaultValue;
}
