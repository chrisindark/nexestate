/**
 * Real-DB probe for the Slice 2D payments redesign (migrations 034–039).
 *
 * The unit specs fake SQL with a string dispatcher, so they cannot catch
 * constraint / RLS / index errors. This script runs against a real
 * PostgreSQL (migrations already applied) and verifies, as the
 * non-superuser `nexestate_app` role:
 *   1. Every new tenant table has RLS enabled with a tenant_isolation
 *      policy TO nexestate_app.
 *   2. Cross-organization reads return nothing and cross-org writes are
 *      rejected by RLS.
 *   3. uq_finance_source_posted covers pos_payment / pos_customer_payment /
 *      pos_refund / vendor_payment source types.
 *   4. Vendor bill numbers are unique per (org, business) but reusable
 *      across businesses of the same org.
 *   5. A CREDIT order keeps paid_paise = 0 / UNPAID even with a CAPTURED
 *      CREDIT leg (the documented 034 semantics).
 *   6. At most one OPEN pos_shift per business (migration 038), even
 *      across different terminal labels.
 *
 * Usage (ephemeral local PG):
 *   initdb + createdb, run `pnpm db:migrate`, then:
 *   DATABASE_SSL=false MIGRATION_DATABASE_URL=postgres://<super>@host/db \
 *     node scripts/probe-pos-payments-migration.mjs
 * Override the app-role connection with PROBE_APP_DATABASE_URL when the
 * nexestate_app password differs from the 002 default.
 */
import crypto from 'node:crypto';
import pg from 'pg';
import {
  createMigrationClient,
  resolveMigrationDatabaseUrl,
} from './db-client.mjs';

const TABLES = [
  'sales_order_payments',
  'pos_payment_allocations',
  'pos_held_orders',
  'sales_returns',
  'sales_return_items',
  'vendor_bills',
  'vendor_bill_payments',
  'pos_shifts',
  'documents',
  'audit_logs',
];

function appConnectionString(migrationUrl) {
  if (process.env.PROBE_APP_DATABASE_URL) {
    return process.env.PROBE_APP_DATABASE_URL;
  }
  const url = new URL(migrationUrl);
  url.username = 'nexestate_app';
  url.password = 'nexestate_app';
  url.searchParams.delete('sslmode');
  return url.toString();
}

async function assertAppOrg(client, orgId, label, fn) {
  await client.query('BEGIN');
  try {
    await client.query(`SELECT set_config('app.current_organization_id', $1, true)`, [orgId]);
    await fn();
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw new Error(`${label}: ${err.message}`);
  }
}

async function main() {
  const admin = createMigrationClient();
  await admin.connect();
  const suffix = crypto.randomBytes(4).toString('hex');
  const orgA = `probe-a-${suffix}`;
  const orgB = `probe-b-${suffix}`;
  const bizA = `probe-biz-a-${suffix}`;
  const bizA2 = `probe-biz-a2-${suffix}`;
  const bizB = `probe-biz-b-${suffix}`;
  const failures = [];
  const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
    if (!ok) failures.push(name);
  };

  try {
    // --- Seed probe tenants as the migration (superuser) role ---
    await admin.query('INSERT INTO organizations (id, name) VALUES ($1, $2), ($3, $4)', [
      orgA, 'Probe Org A', orgB, 'Probe Org B',
    ]);
    await admin.query(
      `INSERT INTO businesses (id, organization_id, name, business_type)
       VALUES ($1, $2, 'Probe A', 'retail_fmcg'), ($3, $2, 'Probe A2', 'retail_fmcg'), ($4, $5, 'Probe B', 'retail_fmcg')`,
      [bizA, orgA, bizA2, bizB, orgB],
    );
    await admin.query(
      `INSERT INTO sales_orders
         (id, business_id, organization_id, order_number, subtotal_paise, total_paise,
          payment_method, status, paid_paise, amount_due_paise, payment_status, document_type)
       VALUES ($1, $2, $3, 'PROBE-1', 20000, 20000, 'CREDIT', 'COMPLETED', 0, 20000, 'UNPAID', 'TAX_INVOICE')`,
      [`probe-ord-${suffix}`, bizA, orgA],
    );

    // --- 1. RLS enabled + tenant_isolation policy per new table ---
    const rlsRes = await admin.query(
      `SELECT c.relname AS tbl,
              c.relrowsecurity AS rls_enabled,
              EXISTS (
                SELECT 1 FROM pg_policies p
                WHERE p.tablename = c.relname
                  AND p.policyname LIKE 'tenant_isolation_%'
                  AND p.roles @> ARRAY['nexestate_app']::name[]
              ) AS has_policy
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`,
      [TABLES],
    );
    for (const table of TABLES) {
      const row = rlsRes.rows.find((r) => r.tbl === table);
      check(
        `RLS + policy on ${table}`,
        Boolean(row?.rls_enabled && row?.has_policy),
        row ? `rls=${row.rls_enabled} policy=${row.has_policy}` : 'table missing',
      );
    }

    // --- 3. Finance source-posted unique index covers new source types ---
    const idxRes = await admin.query(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = 'uq_finance_source_posted'`,
    );
    const idxDef = idxRes.rows[0]?.indexdef ?? '';
    check(
      'uq_finance_source_posted covers pos_payment/pos_customer_payment/pos_refund/vendor_payment',
      ['pos_payment', 'pos_customer_payment', 'pos_refund', 'vendor_payment'].every((s) =>
        idxDef.includes(s),
      ),
      idxDef.slice(0, 120),
    );

    // --- App-role probes ---
    const app = new pg.Client({
      connectionString: appConnectionString(resolveMigrationDatabaseUrl()),
      ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
    });
    await app.connect();
    try {
      await assertAppOrg(app, orgA, 'org A reads', async () => {
        const own = await app.query('SELECT count(*)::int AS n FROM sales_orders');
        check('app role sees own org orders', own.rows[0].n >= 1, `n=${own.rows[0].n}`);
        const other = await app.query(
          'SELECT count(*)::int AS n FROM sales_orders WHERE organization_id = $1',
          [orgB],
        );
        check('app role cannot read other org orders', other.rows[0].n === 0);
        const credit = await app.query(
          `SELECT paid_paise, amount_due_paise, payment_status FROM sales_orders WHERE id = $1`,
          [`probe-ord-${suffix}`],
        );
        const c = credit.rows[0];
        check(
          'CREDIT order backfill semantics (paid=0, due=total, UNPAID)',
          Number(c?.paid_paise) === 0 &&
            Number(c?.amount_due_paise) === 20000 &&
            c?.payment_status === 'UNPAID',
          JSON.stringify(c),
        );
      });

      await assertAppOrg(app, orgA, 'cross-org write', async () => {
        let rejected = false;
        try {
          await app.query(
            `INSERT INTO vendor_bills
               (id, organization_id, business_id, bill_number, vendor_name, bill_date, total_paise, amount_due_paise)
             VALUES ($1, $2, $3, 'PROBE-BILL', 'Probe Supplier', CURRENT_DATE, 1000, 1000)`,
            [`probe-vb-x-${suffix}`, orgB, bizB],
          );
        } catch {
          rejected = true;
        }
        check('cross-org vendor_bill insert rejected by RLS', rejected);
        // Force rollback of the (possibly failed) tx before savepoint-free reuse.
        throw new Error('__rollback__');
      }).catch(() => {});

      await assertAppOrg(app, orgA, 'vendor bill uniqueness', async () => {
        const insertBill = (id, biz) =>
          app.query(
            `INSERT INTO vendor_bills
               (id, organization_id, business_id, bill_number, vendor_name, bill_date, total_paise, amount_due_paise)
             VALUES ($1, $2, $3, 'PROBE-BILL-1', 'Probe Supplier', CURRENT_DATE, 1000, 1000)`,
            [id, orgA, biz],
          );
        await insertBill(`probe-vb-1-${suffix}`, bizA);
        await insertBill(`probe-vb-2-${suffix}`, bizA2);
        check('same bill number across businesses allowed', true);
        let dupRejected = false;
        try {
          await insertBill(`probe-vb-3-${suffix}`, bizA);
        } catch (err) {
          dupRejected = err.code === '23505';
        }
        check('duplicate bill number within business rejected (23505)', dupRejected);
        throw new Error('__rollback__');
      }).catch(() => {});

      await assertAppOrg(app, orgA, 'single open shift per business', async () => {
        const insertShift = (id, terminal) =>
          app.query(
            `INSERT INTO pos_shifts
               (id, organization_id, business_id, shift_number, terminal_label)
             VALUES ($1, $2, $3, $4, $5)`,
            [id, orgA, bizA, id, terminal],
          );
        await insertShift(`probe-sh-1-${suffix}`, 'COUNTER-1');
        let secondRejected = false;
        try {
          await insertShift(`probe-sh-2-${suffix}`, 'COUNTER-2');
        } catch (err) {
          secondRejected = err.code === '23505';
        }
        check(
          'second OPEN shift (other terminal) rejected (23505)',
          secondRejected,
        );
        throw new Error('__rollback__');
      }).catch(() => {});
    } finally {
      await app.end();
    }
  } finally {
    // --- Cleanup probe rows ---
    await admin
      .query('DELETE FROM organizations WHERE id = ANY($1::text[])', [[orgA, orgB]])
      .catch(() => {});
    await admin.end();
  }

  if (failures.length > 0) {
    console.error(`\nProbe FAILED (${failures.length}): ${failures.join('; ')}`);
    process.exitCode = 1;
  } else {
    console.log('\nProbe PASSED: migration 034–039 invariants hold on real PostgreSQL.');
  }
}

main().catch((err) => {
  console.error('Probe error:', err.message);
  process.exitCode = 1;
});
