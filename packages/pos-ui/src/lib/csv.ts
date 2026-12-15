export const PRODUCTS_CSV_TEMPLATE =
  'name,sku,barcode,barcode_kind,category,unit,brand,pack_size,cost_price_rupees,mrp_rupees,selling_price_rupees,gst_percent,tax_inclusive,hsn_sac_code,current_stock,low_stock_threshold\n';

export interface ParsedCsvPreview {
  headers: string[];
  rows: Array<Record<string, string>>;
  totalRows: number;
}

export function parseCsvPreview(rawText: string, maxPreviewRows = 8): ParsedCsvPreview {
  const text = rawText.replace(/^\uFEFF/, '');
  if (!text.trim()) {
    return { headers: [], rows: [], totalRows: 0 };
  }

  const firstNewline = text.indexOf('\n');
  const headerLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const delimiter =
    (headerLine.match(/\t/g)?.length ?? 0) > (headerLine.match(/,/g)?.length ?? 0)
      ? '\t'
      : ',';

  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
      continue;
    }

    if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) table.push(row);
      row = [];
      cell = '';
      i += 1;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) table.push(row);
      row = [];
      cell = '';
      continue;
    }

    cell += ch;
  }

  row.push(cell.trim());
  if (row.some((c) => c !== '')) table.push(row);

  if (table.length === 0) {
    return { headers: [], rows: [], totalRows: 0 };
  }

  const headers = table[0].map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, ''),
  );

  const previewRows: Array<Record<string, string>> = [];
  const limit = Math.min(table.length, 1 + maxPreviewRows);
  for (let i = 1; i < limit; i += 1) {
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      if (headers[c]) record[headers[c]] = table[i][c] ?? '';
    }
    previewRows.push(record);
  }

  return {
    headers,
    rows: previewRows,
    totalRows: Math.max(0, table.length - 1),
  };
}

export function suggestSku(name?: string, barcode?: string): string {
  const base = (name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const codeSuffix = (barcode || '').replace(/[^A-Z0-9]/gi, '').slice(-6);
  if (base && codeSuffix) return `${base}-${codeSuffix}`.slice(0, 64);
  if (base) return base;
  if (codeSuffix) return `SKU-${codeSuffix}`;
  return '';
}
