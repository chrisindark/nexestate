import { describe, expect, it, vi } from 'vitest';
import { FinanceService } from './finance.service.js';

function setup() {
  const client = {
    query: vi.fn(async () => ({ rows: [] as Record<string, unknown>[] })),
  };
  const db = {
    tenantQuery: vi.fn(async () => ({ rows: [] as Record<string, unknown>[] })),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const service = new FinanceService(db as never);
  return { service, db, client };
}

function ledgerSql(queries: Array<{ sql: string; params?: unknown[] }>) {
  const ledger = queries.find((q) =>
    q.sql.includes('FROM finance_transactions ft'),
  );
  if (!ledger) throw new Error('ledger query not found');
  return ledger.sql;
}

describe('FinanceService domain scoping', () => {
  it('filters property transactions to ledger rows without a business allocation', async () => {
    const { service, db } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    db.tenantQuery.mockImplementation(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
    );

    await service.getTransactions('org-1', { domain: 'property' });

    const sql = ledgerSql(queries);
    expect(sql).toContain('ft.business_id IS NULL');
    expect(sql).not.toContain('ft.business_id IS NOT NULL');
  });

  it('filters business transactions to ledger rows with a business allocation', async () => {
    const { service, db } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    db.tenantQuery.mockImplementation(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
    );

    await service.getTransactions('org-1', { domain: 'business' });

    const sql = ledgerSql(queries);
    expect(sql).toContain('ft.business_id IS NOT NULL');
    expect(sql).not.toContain('ft.business_id IS NULL');
  });

  it('leaves the combined view unfiltered by business allocation', async () => {
    const { service, db } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    db.tenantQuery.mockImplementation(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
    );

    await service.getTransactions('org-1', { domain: 'all' });

    const sql = ledgerSql(queries);
    expect(sql).not.toContain('ft.business_id IS NULL');
    expect(sql).not.toContain('ft.business_id IS NOT NULL');
  });

  it('excludes POS and shop sources from the property summary and reports its domain', async () => {
    const { service, client } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [] };
    });

    const summary = await service.getSummary(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      undefined,
      'property',
    );

    expect(summary.domain).toBe('property');
    expect(
      queries.find((q) => q.sql.includes('FROM rent_payments'))?.sql,
    ).not.toContain('AND FALSE');
    expect(
      queries.find((q) => q.sql.includes('FROM sales_orders'))?.sql,
    ).toContain('AND FALSE');
    expect(
      queries.find((q) => q.sql.includes('FROM shop_expenses'))?.sql,
    ).toContain('AND FALSE');
    expect(
      queries.find(
        (q) =>
          q.sql.includes('FROM finance_transactions') &&
          q.sql.includes('directIncomePaise'),
      )?.sql,
    ).toContain('business_id IS NULL');
  });

  it('excludes rent, lodge and dorm sources from the business summary', async () => {
    const { service, client } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [] };
    });

    const summary = await service.getSummary(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      undefined,
      'business',
    );

    expect(summary.domain).toBe('business');
    expect(
      queries.find((q) => q.sql.includes('FROM rent_payments'))?.sql,
    ).toContain('AND FALSE');
    expect(
      queries.find((q) => q.sql.includes('FROM lodge_payments'))?.sql,
    ).toContain('AND FALSE');
    expect(
      queries.find((q) => q.sql.includes('FROM dorm_payments'))?.sql,
    ).toContain('AND FALSE');
    expect(
      queries.find((q) => q.sql.includes('FROM sales_orders'))?.sql,
    ).not.toContain('AND FALSE');
  });

  it('scopes summary income, expenses, categories, and deposits to a single property while keeping accounts org-wide', async () => {
    const { service, client, db } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    db.tenantQuery.mockImplementation(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        if (sql.includes('FROM finance_accounts')) {
          return {
            rows: [
              {
                id: 'acc-1',
                organizationId: 'org-1',
                name: 'Main Bank',
                accountType: 'bank',
                openingBalancePaise: 50000,
                currentBalancePaise: 50000,
                status: 'active',
                notes: null,
                createdAt: '2026-12-01T00:00:00Z',
                updatedAt: '2026-12-01T00:00:00Z',
              },
            ],
          };
        }
        queries.push({ sql, params });
        return { rows: [] };
      },
    );
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [] };
    });

    const summary = await service.getSummary(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      { businessIds: 'all', propertyIds: 'all' },
      'all',
      'prop-1',
    );

    expect(summary.propertyId).toBe('prop-1');
    expect(summary.totalAccountBalancePaise).toBe(50000);

    const directTotals = queries.find(
      (q) =>
        q.sql.includes('FROM finance_transactions') &&
        q.sql.includes('directIncomePaise'),
    );
    expect(directTotals?.sql).toContain(
      'finance_transactions.property_id = ANY($4::text[])',
    );
    expect(directTotals?.sql).not.toContain('business_id IS NOT NULL');
    expect(directTotals?.params).toEqual([
      'org-1',
      '2026-12-01',
      '2026-12-31',
      ['prop-1'],
    ]);

    const categoryQuery = queries.find((q) =>
      q.sql.includes('FROM finance_transactions ft'),
    );
    expect(categoryQuery?.sql).toContain('ft.property_id = ANY($4::text[])');

    const rentQuery = queries.find((q) => q.sql.includes('FROM rent_payments'));
    expect(rentQuery?.sql).toContain('b.property_id = ANY($4::text[])');

    const lodgeQuery = queries.find((q) =>
      q.sql.includes('FROM lodge_payments'),
    );
    expect(lodgeQuery?.sql).toContain('b.property_id = ANY($4::text[])');
    expect(lodgeQuery?.sql).not.toContain('rm.business_id IS NOT NULL');

    const dormQuery = queries.find((q) => q.sql.includes('FROM dorm_payments'));
    expect(dormQuery?.sql).toContain('b.property_id = ANY($4::text[])');
    expect(dormQuery?.sql).not.toContain('db.business_id IS NOT NULL');

    const depositQuery = queries.find((q) =>
      q.sql.includes('FROM deposit_transactions'),
    );
    expect(depositQuery?.sql).toContain('b.property_id = ANY($4::text[])');
    expect(depositQuery?.sql).toContain('b.property_id = ANY($5::text[])');
    expect(depositQuery?.params).toEqual([
      'org-1',
      '2026-12-01',
      '2026-12-31',
      ['prop-1'],
      ['prop-1'],
    ]);

    expect(
      queries.find((q) => q.sql.includes('FROM sales_orders'))?.sql,
    ).toContain('AND FALSE');
    expect(
      queries.find((q) => q.sql.includes('FROM shop_expenses'))?.sql,
    ).toContain('AND FALSE');
  });

  it('scopes reconciliation report queries to a single property', async () => {
    const { service, client } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [] };
    });

    const report = await service.getReconciliationReport(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      'property',
      'prop-1',
    );

    expect(report.propertyId).toBe('prop-1');

    const rentQuery = queries.find((q) =>
      q.sql.includes('FROM rent_payments rp'),
    );
    expect(rentQuery?.sql).toContain('b.property_id = $4');
    expect(rentQuery?.params).toEqual([
      'org-1',
      '2026-12-01',
      '2026-12-31',
      'prop-1',
    ]);

    const lodgeQuery = queries.find((q) =>
      q.sql.includes('FROM lodge_payments lp'),
    );
    expect(lodgeQuery?.sql).toContain('b.property_id = $4');

    const dormQuery = queries.find((q) =>
      q.sql.includes('FROM dorm_payments dp'),
    );
    expect(dormQuery?.sql).toContain('b.property_id = $4');

    const depositsQuery = queries.find((q) =>
      q.sql.includes('FROM deposit_transactions'),
    );
    expect(depositsQuery?.sql).toContain('b.property_id = $4');
    expect(depositsQuery?.params).toEqual([
      'org-1',
      '2026-12-01',
      '2026-12-31',
      'prop-1',
    ]);

    expect(
      queries.find((q) => q.sql.includes('FROM sales_orders so'))?.sql,
    ).toContain('AND FALSE');
    expect(
      queries.find((q) => q.sql.includes('FROM shop_expenses se'))?.sql,
    ).toContain('AND FALSE');
  });
});
