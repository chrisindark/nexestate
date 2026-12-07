import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'csv-parse';
import { createMigrationClient } from './db-client.mjs';

const BATCH_SIZE = 1000;
const PROBE_BYTES = 64 * 1024;

function detectDelimiter(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(PROBE_BYTES);
    const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, 0);
    const firstLine = buffer.toString('utf8', 0, bytesRead).split(/\r?\n/, 1)[0] ?? '';
    return (firstLine.match(/\t/g)?.length ?? 0) >
      (firstLine.match(/,/g)?.length ?? 0)
      ? '\t'
      : ',';
  } finally {
    fs.closeSync(fd);
  }
}

function normalizeHeader(header) {
  return String(header)
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickField(record, keys) {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && String(value).trim() !== '') return String(value).trim();
  }
  return undefined;
}

function cleanCategory(raw) {
  if (!raw) return null;
  const parts = raw
    .split(',')
    .map((part) => part.trim().replace(/^[a-z]{2}:/i, '').replace(/-/g, ' '))
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts[parts.length - 1].slice(0, 128);
}

function clip(value, max = 60) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}…` : text;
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
      items.map((item) => item.barcode),
      items.map((item) => item.name),
      items.map((item) => item.brand),
      items.map((item) => item.packSize),
      items.map((item) => item.category),
      items.map((item) => item.source),
    ],
  );

  return items.length;
}

/** Counts skips by cause and keeps short examples so a bad dataset is debuggable. */
function recordSkip(skips, reason, sample) {
  const entry = skips.get(reason) ?? { count: 0, examples: [] };
  entry.count += 1;
  if (entry.examples.length < 3) entry.examples.push(sample);
  skips.set(reason, entry);
}

function printSummary({ totalRead, imported, skips, duplicates, dryRun }) {
  console.log(
    `\nDone${dryRun ? ' (dry run — no database writes)' : ''}. ` +
      `Rows read: ${totalRead}, Imported/Updated: ${imported}, ` +
      `Skipped: ${Array.from(skips.values()).reduce((sum, s) => sum + s.count, 0)}`,
  );

  if (skips.size === 0) {
    console.log('Skip reasons: none.');
  } else {
    console.log('Skip reasons:');
    for (const [reason, { count, examples }] of skips) {
      console.log(`  ${reason}: ${count} row(s)`);
      for (const example of examples) console.log(`    e.g. ${example}`);
    }
  }

  if (duplicates > 0) {
    console.log(`Duplicate barcodes collapsed within the file: ${duplicates}`);
  }
}

export async function main() {
  const args = process.argv.slice(2);
  const fileArg = args.find((arg) => !arg.startsWith('--'));
  const indiaOnly = args.includes('--india-only');
  const dryRun = args.includes('--dry-run');
  const sourceArg = args.find((arg) => arg.startsWith('--source='));
  const source = sourceArg ? sourceArg.split('=')[1] : 'openfoodfacts';

  if (!fileArg) {
    console.error(
      'Usage: node scripts/import-barcode-reference.mjs <path-to-csv-or-tsv> ' +
        '[--india-only] [--source=openfoodfacts] [--dry-run]',
    );
    process.exitCode = 1;
    return;
  }

  const resolvedPath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`File not found: ${resolvedPath}`);
  }

  const client = dryRun ? null : createMigrationClient();
  if (client) await client.connect();

  const parser = fs.createReadStream(resolvedPath, { encoding: 'utf8' }).pipe(
    parse({
      bom: true,
      delimiter: detectDelimiter(resolvedPath),
      columns: (headers) => headers.map(normalizeHeader),
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
      info: true,
    }),
  );

  const batch = new Map();
  const skips = new Map();
  let totalRead = 0;
  let imported = 0;
  let duplicates = 0;

  try {
    for await (const { record: rec, info } of parser) {
      totalRead += 1;
      const row = typeof info?.lines === 'number' ? `row ${info.lines}` : `row ${totalRead + 1}`;

      if (!rec || Array.isArray(rec)) {
        recordSkip(skips, 'malformed_row', row);
        continue;
      }

      if (indiaOnly) {
        const countries = `${rec.countries_tags ?? ''} ${rec.countries ?? ''}`.toLowerCase();
        if (
          !countries.includes('india') &&
          !countries.includes('en:india') &&
          !countries.includes('in:')
        ) {
          recordSkip(skips, 'non_india_country', `${row}: countries="${clip(countries)}"`);
          continue;
        }
      }

      const rawBarcode = pickField(rec, ['barcode', 'code', 'ean', 'gtin']);
      const name = pickField(rec, [
        'name',
        'product_name',
        'product_name_en',
        'generic_name',
      ]);
      const barcode = rawBarcode?.slice(0, 64);
      const displayName = name?.slice(0, 255);

      if (!barcode) {
        recordSkip(
          skips,
          'missing_barcode',
          `${row}: name="${clip(displayName)}", code="${clip(rawBarcode)}"`,
        );
        continue;
      }
      if (!displayName) {
        recordSkip(skips, 'missing_name', `${row}: barcode="${clip(barcode)}"`);
        continue;
      }

      if (batch.has(barcode)) duplicates += 1;
      batch.set(barcode, {
        barcode,
        name: displayName,
        brand: pickField(rec, ['brand', 'brands'])?.slice(0, 128) ?? null,
        packSize: pickField(rec, ['pack_size', 'quantity', 'net_weight', 'size'])?.slice(0, 64) ?? null,
        category: cleanCategory(
          pickField(rec, ['category', 'categories_en', 'categories', 'main_category_en']),
        ),
        source,
      });

      if (batch.size >= BATCH_SIZE) {
        if (dryRun) {
          imported += batch.size;
          batch.clear();
        } else {
          imported += await flushBatch(client, batch);
          process.stdout.write(`\rImported ${imported} reference barcodes...`);
        }
      }
    }

    if (dryRun) {
      imported += batch.size;
    } else {
      imported += await flushBatch(client, batch);
    }

    printSummary({ totalRead, imported, skips, duplicates, dryRun });
  } finally {
    parser.destroy();
    if (client) await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Barcode reference import failed:', err.message);
    process.exitCode = 1;
  });
}
