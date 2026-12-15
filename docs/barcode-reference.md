# Barcode reference catalog

`public.barcode_reference` is a shared, curated catalog of real product
barcodes (name, brand, pack size, category). Any signed-in tenant can read it to
prefill inventory after scanning a barcode; no tenant can write it.

## What belongs in it

Only real GS1 barcodes (GTIN-8, UPC-A/GTIN-12, EAN-13/GTIN-13, GTIN-14) with a
valid check digit. `products.barcode_kind` records the distinction:

- `gtin` — a real product barcode; eligible for the shared catalog.
- `custom` — a tenant-private internal code (for example `INT-0001`); never
  leaves the business.

The kind is auto-detected from the check digit, but a user may override it. A
barcode must always have a kind, and a kind always requires a barcode (enforced
by `chk_products_barcode_kind`).

## Operations-only writes

Both commands use `MIGRATION_DATABASE_URL`, then `DIRECT_URL`, then
`DATABASE_URL` (a direct or session connection). They run as the migration role,
not `nexestate_app`, because tenants only hold `SELECT` on the catalog.

Import or refresh curated datasets:

```bash
pnpm --filter api run db:import-barcodes /path/to/india-off.csv --india-only
```

Sync one business's real barcodes:

```bash
pnpm --filter api run db:sync-barcodes --business-id <business-id>
```

The sync is **insert-only**: it selects active products with
`barcode_kind = 'gtin'` and inserts them with `ON CONFLICT DO NOTHING`. An
existing row is never updated, so a collision cannot overwrite curated data or
publish a custom code. Re-running it is safe and reports how many rows were
added versus already present.
