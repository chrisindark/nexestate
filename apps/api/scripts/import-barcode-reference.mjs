import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createMigrationClient } from './db-client.mjs';

const BATCH_SIZE = 1000;

function parseDelimitedLine(line, delimiter) {
  const cells = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

function normalizeHeader(header) {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickField(record, keys) {
  for (const key of keys) {
    const val = record[key];
    if (val !== undefined && val !== '') return val;
  }
  return undefined;
}

function cleanCategory(raw) {
  if (!raw) return null;
  const parts = raw
    .split(',')
    .map((p) => p.trim().replace(/^[a-z]{2}:/i, '').replace(/-/g, ' '))
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts[parts.length - 1].slice(0, 128);
}

async function flushBatch(client, batchMap) {
  if (batchMap.size === 0) return 0;
  const items = Array.from(batchMap.values());
  batchMap.clear();

  await client.query(
    `INSERT INTO public.barcode_reference (
       barcode, name, brand, pack_size, category, source, created_at, updated_at
     )
     SELECT u.barcode, u.name, u.brand, u.pack_size, u.category, u.source, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
     FROM UNNEST(
       $1::varchar[],
       $2::varchar[],
       $3::varchar[],
       $4::varchar[],
       $5::varchar[],
       $6::varchar[]
     ) AS u(barcode, name, brand, pack_size, category, source)
     ON CONFLICT (barcode) DO UPDATE SET
       name = EXCLUDED.name,
       brand = COALESCE(EXCLUDED.brand, barcode_reference.brand),
       pack_size = COALESCE(EXCLUDED.pack_size, barcode_reference.pack_size),
       category = COALESCE(EXCLUDED.category, barcode_reference.category),
       source = EXCLUDED.source,
       updated_at = CURRENT_TIMESTAMP`,
    [
      items.map((x) => x.barcode),
      items.map((x) => x.name),
      items.map((x) => x.brand),
      items.map((x) => x.packSize),
      items.map((x) => x.category),
      items.map((x) => x.source),
    ],
  );

  return items.length;
}

async function main() {
  const args = process.argv.slice(2);
  const fileArg = args.find((a) => !a.startsWith('--'));
  const indiaOnly = args.includes('--india-only');
  const sourceArg = args.find((a) => a.startsWith('--source='));
  const source = sourceArg ? sourceArg.split('=')[1] : 'openfoodfacts';

  if (!fileArg) {
    console.error(
      'Usage: node scripts/import-barcode-reference.mjs <path-to-csv-or-tsv> [--india-only] [--source=openfoodfacts]',
    );
    process.exitCode = 1;
    return;
  }

  const resolvedPath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`File not found: ${resolvedPath}`);
  }

  const client = createMigrationClient();
  await client.connect();

  const stream = fs.createReadStream(resolvedPath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let headers = null;
  let delimiter = ',';
  const batch = new Map();
  let totalRead = 0;
  let imported = 0;
  let skipped = 0;

  try {
    for await (const line of rl) {
      if (!line.trim()) continue;

      if (!headers) {
        delimiter = (line.match(/\t/g)?.length ?? 0) > (line.match(/,/g)?.length ?? 0) ? '\t' : ',';
        headers = parseDelimitedLine(line, delimiter).map(normalizeHeader);
        continue;
      }

      totalRead += 1;
      const cells = parseDelimitedLine(line, delimiter);
      const rec = {};
      for (let i = 0; i < headers.length; i += 1) {
        if (headers[i]) rec[headers[i]] = (cells[i] ?? '').trim();
      }

      if (indiaOnly) {
        const countries = `${rec.countries_tags ?? ''} ${rec.countries ?? ''}`.toLowerCase();
        if (!countries.includes('india') && !countries.includes('en:india') && !countries.includes('in:')) {
          skipped += 1;
          continue;
        }
      }

      const barcode = pickField(rec, ['barcode', 'code', 'ean', 'gtin'])?.slice(0, 64);
      const name = pickField(rec, ['name', 'product_name', 'product_name_en', 'generic_name'])?.slice(
        0,
        255,
      );

      if (!barcode || !name) {
        skipped += 1;
        continue;
      }

      const brand = pickField(rec, ['brand', 'brands'])?.slice(0, 128) ?? null;
      const packSize =
        pickField(rec, ['pack_size', 'quantity', 'net_weight', 'size'])?.slice(0, 64) ?? null;
      const category = cleanCategory(
        pickField(rec, ['category', 'categories_en', 'categories', 'main_category_en']),
      );

      batch.set(barcode, { barcode, name, brand, packSize, category, source });

      if (batch.size >= BATCH_SIZE) {
        imported += await flushBatch(client, batch);
        process.stdout.write(`\rImported ${imported} reference barcodes...`);
      }
    }

    imported += await flushBatch(client, batch);
    console.log(
      `\nDone. Rows read: ${totalRead}, Imported/Updated: ${imported}, Skipped: ${skipped}`,
    );
  } finally {
    rl.close();
    await client.end();
  }
}

main().catch((err) => {
  console.error('Barcode reference import failed:', err.message);
  process.exitCode = 1;
});
