import { createMigrationClient } from './db-client.mjs';

/**
 * Ops-only sync of one business's real GTIN products into the shared,
 * curated barcode_reference catalog.
 *
 * Insert-only: a barcode already present in the catalog is never updated, so
 * an existing reference (or another tenant's earlier contribution) cannot be
 * overwritten. Custom/internal barcodes are excluded by barcode_kind.
 *
 * Usage:
 *   pnpm --filter api run db:sync-barcodes --business-id <business-id>
 */
async function main() {
  const args = process.argv.slice(2);
  const flagIndex = args.indexOf('--business-id');
  const businessId = (
    flagIndex >= 0
      ? args[flagIndex + 1]
      : args.find((arg) => arg.startsWith('--business-id='))?.split('=')[1]
  )?.trim();

  if (!businessId) {
    console.error(
      'Usage: pnpm --filter api run db:sync-barcodes --business-id <business-id>',
    );
    process.exitCode = 1;
    return;
  }

  const client = createMigrationClient();
  await client.connect();

  try {
    const business = await client.query(
      'SELECT id, name FROM public.businesses WHERE id = $1',
      [businessId],
    );
    if (!business.rows[0]) {
      throw new Error(`Business '${businessId}' not found.`);
    }

    const eligible = await client.query(
      `SELECT COUNT(DISTINCT barcode)::int AS cnt
       FROM public.products
       WHERE business_id = $1
         AND is_active = TRUE
         AND barcode_kind = 'gtin'
         AND NULLIF(BTRIM(barcode), '') IS NOT NULL`,
      [businessId],
    );

    const inserted = await client.query(
      `INSERT INTO public.barcode_reference (
         barcode, name, brand, pack_size, category, source, created_at, updated_at
       )
       SELECT DISTINCT ON (p.barcode)
         p.barcode, p.name, p.brand, p.pack_size, p.category,
         'merchant_catalog', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
       FROM public.products p
       WHERE p.business_id = $1
         AND p.is_active = TRUE
         AND p.barcode_kind = 'gtin'
         AND NULLIF(BTRIM(p.barcode), '') IS NOT NULL
       ORDER BY p.barcode, p.created_at
       ON CONFLICT (barcode) DO NOTHING
       RETURNING barcode`,
      [businessId],
    );

    const total = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM public.barcode_reference',
    );

    console.log(
      `Synced ${business.rows[0].name}: ${inserted.rowCount} new barcode(s) added, ` +
        `${eligible.rows[0].cnt - inserted.rowCount} already present (unchanged). ` +
        `Catalog now holds ${total.rows[0].cnt} barcode(s).`,
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Barcode reference sync failed:', err.message);
  process.exitCode = 1;
});
