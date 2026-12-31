#!/usr/bin/env node
/**
 * Read-only CLI audit script: checks sales order arithmetic,
 * duplicate Finance postings, and product stock vs. inventory_transactions sum.
 * Exits non-zero when any invariant violation is found.
 *
 * Usage:
 *   DATABASE_URL=... ORG_ID=... BUSINESS_ID=... node apps/api/scripts/audit-money-invariants.mjs
 */
import pg from 'pg';
import { loadApiEnv } from './env.mjs';

loadApiEnv();

const dbUrl = process.env.DATABASE_URL;
const orgId = process.env.ORG_ID;
const businessId = process.env.BUSINESS_ID;

if (!dbUrl || !orgId || !businessId) {
  console.error('Usage: DATABASE_URL=... ORG_ID=... BUSINESS_ID=... node apps/api/scripts/audit-money-invariants.mjs');
  process.exit(2);
}

const client = new pg.Client({ connectionString: dbUrl });
await client.connect();

try {
  await client.query('BEGIN');
  await client.query("SELECT set_config('app.current_organization_id', $1, true)", [orgId]);

  const orderRes = await client.query(
    `SELECT
       so.id,
       so.order_number AS "orderNumber",
       so.subtotal_paise AS "subtotalPaise",
       so.tax_paise AS "taxPaise",
       so.discount_paise AS "discountPaise",
       COALESCE(so.round_off_paise, 0) AS "roundOffPaise",
       so.total_paise AS "totalPaise",
       COALESCE((SELECT SUM(soi.total_paise) FROM public.sales_order_items soi WHERE soi.sales_order_id = so.id), 0) AS "itemsSubtotalPaise",
       so.status,
       (SELECT COUNT(*)::int FROM public.finance_transactions ft
        WHERE ft.organization_id = so.organization_id
          AND ft.source_type = 'pos_sale' AND ft.source_id = so.id
          AND ft.status = 'posted') AS "postedFinanceTxCount"
     FROM public.sales_orders so
     WHERE so.organization_id = $1 AND so.business_id = $2`,
    [orgId, businessId],
  );

  const prodRes = await client.query(
    `SELECT
       p.id,
       p.sku,
       p.current_stock AS "currentStock",
       COALESCE((SELECT SUM(it.quantity)::int FROM public.inventory_transactions it WHERE it.product_id = p.id), 0) AS "ledgerSum"
     FROM public.products p
     WHERE p.organization_id = $1 AND p.business_id = $2 AND p.is_active = TRUE`,
    [orgId, businessId],
  );

  await client.query('COMMIT');

  const violations = [];
  for (const o of orderRes.rows) {
    const expected = Number(o.subtotalPaise) + Number(o.taxPaise) - Number(o.discountPaise) + Number(o.roundOffPaise);
    if (expected !== Number(o.totalPaise) && Number(o.subtotalPaise) > 0) {
      violations.push({ rule: 'order_total_arithmetic', id: o.id, expected, actual: Number(o.totalPaise) });
    }
    if (Number(o.itemsSubtotalPaise) !== Number(o.subtotalPaise)) {
      violations.push({ rule: 'order_items_subtotal_mismatch', id: o.id, expected: Number(o.itemsSubtotalPaise), actual: Number(o.subtotalPaise) });
    }
    if (o.status === 'COMPLETED' && Number(o.postedFinanceTxCount) > 1) {
      violations.push({ rule: 'duplicate_finance_posting', id: o.id, expected: 1, actual: Number(o.postedFinanceTxCount) });
    }
  }
  for (const p of prodRes.rows) {
    if (Number(p.currentStock) !== Number(p.ledgerSum)) {
      violations.push({ rule: 'product_stock_ledger_drift', id: p.id, sku: p.sku, expected: Number(p.ledgerSum), actual: Number(p.currentStock) });
    }
  }

  console.log(JSON.stringify({ ok: violations.length === 0, violations }, null, 2));
  process.exit(violations.length === 0 ? 0 : 1);
} finally {
  await client.end();
}
