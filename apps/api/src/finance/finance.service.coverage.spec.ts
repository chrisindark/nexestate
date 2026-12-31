import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { FinanceTransaction } from '../common/types.js';
import { FinanceService } from './finance.service.js';

type Row = Record<string, unknown>;
type Handler = (sql: string, params?: unknown[]) => Row[] | undefined;

function setup(cache?: unknown) {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  let handler: Handler | undefined;
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: handler?.(sql, params) ?? [] };
    }),
  };
  let tenantHandler: Handler | undefined;
  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: tenantHandler?.(sql, params) ?? [] };
      },
    ),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const service = new FinanceService(db as never, cache as never);
  return {
    service,
    db,
    client,
    queries,
    onClient: (fn: Handler) => {
      handler = fn;
    },
    onTenant: (fn: Handler) => {
      tenantHandler = fn;
    },
  };
}

function txRow(overrides: Row = {}): Row {
  return {
    id: 'fin-1',
    organizationId: 'org-1',
    transactionNumber: 'FIN-202612-0001-ABCD',
    transactionDate: '2026-12-10',
    transactionType: 'income',
    accountId: 'acc-1',
    accountName: 'Main Bank',
    transferAccountId: null,
    transferAccountName: undefined,
    categoryId: 'cat-1',
    categoryName: 'Other Income',
    categoryKind: 'income',
    amountPaise: '25000',
    paymentMethod: 'UPI',
    counterparty: 'Tenant',
    referenceNumber: 'REF-1',
    attachmentUrl: null,
    attachmentName: null,
    propertyId: null,
    propertyName: undefined,
    businessId: null,
    businessName: undefined,
    leaseId: null,
    leaseNumber: undefined,
    sourceType: 'manual',
    sourceId: null,
    relatedTransactionId: null,
    status: 'posted',
    reversedAt: null,
    reversalReason: null,
    reversedBy: null,
    recordedBy: 'user-1',
    notes: null,
    createdAt: '2026-12-10T10:00:00Z',
    ...overrides,
  };
}

function activeAccountRow(id = 'acc-1'): Row {
  return { id, status: 'active' };
}

function validationHandler(
  options: {
    accountStatus?: string | null;
    transferStatus?: string | null;
    categoryKind?: string | null;
    missing?:
      'account' | 'transfer' | 'category' | 'property' | 'business' | 'lease';
  } = {},
): Handler {
  return (sql, params) => {
    if (sql.includes('FROM finance_accounts WHERE')) {
      const accountId = params?.[1];
      if (options.missing === 'account' && accountId === 'acc-1') return [];
      if (options.missing === 'transfer' && accountId === 'acc-2') return [];
      const status =
        accountId === 'acc-2'
          ? (options.transferStatus ?? 'active')
          : (options.accountStatus ?? 'active');
      return status === null ? [] : [{ id: String(accountId), status }];
    }
    if (sql.includes('FROM finance_categories WHERE')) {
      if (options.missing === 'category') return [];
      return [
        {
          id: String(params?.[1]),
          kind: options.categoryKind ?? 'income',
        },
      ];
    }
    if (sql.includes('FROM properties WHERE')) {
      return options.missing === 'property' ? [] : [{ id: 'prop-1' }];
    }
    if (sql.includes('FROM businesses WHERE')) {
      return options.missing === 'business' ? [] : [{ id: 'biz-1' }];
    }
    if (sql.includes('FROM leases WHERE')) {
      return options.missing === 'lease' ? [] : [{ id: 'lse-1' }];
    }
    return undefined;
  };
}

describe('FinanceService accounts and categories', () => {
  it('maps account rows and preserves numeric balances', async () => {
    const { service, onTenant } = setup();
    onTenant((sql) =>
      sql.includes('FROM finance_accounts fa')
        ? [
            {
              id: 'acc-1',
              organizationId: 'org-1',
              name: 'Main Bank',
              accountType: 'bank',
              openingBalancePaise: '1000',
              currentBalancePaise: '2500',
              status: 'active',
              notes: null,
              createdAt: '2026-12-01T00:00:00Z',
              updatedAt: '2026-12-01T00:00:00Z',
            },
          ]
        : undefined,
    );

    const accounts = await service.getAccounts('org-1');
    expect(accounts).toEqual([
      {
        id: 'acc-1',
        organizationId: 'org-1',
        name: 'Main Bank',
        accountType: 'bank',
        openingBalancePaise: 1000,
        currentBalancePaise: 2500,
        status: 'active',
        notes: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ]);
  });

  it('creates an account, maps 23505 to Conflict, and rejects missing created row', async () => {
    const { service, onTenant, queries } = setup();
    let insertedId = '';
    onTenant((sql, params) => {
      if (sql.includes('INSERT INTO finance_accounts (')) {
        insertedId = String(params?.[0]);
        return [];
      }
      if (sql.includes('FROM finance_accounts fa')) {
        if (!insertedId) return [];
        return [
          {
            id: insertedId,
            organizationId: params?.[0] ?? 'org-1',
            name: 'Cash',
            accountType: 'cash',
            openingBalancePaise: 0,
            currentBalancePaise: 0,
            status: 'active',
            notes: null,
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        ];
      }
      return undefined;
    });

    const created = await service.createAccount('org-1', {
      name: '  Cash  ',
      accountType: 'cash',
      notes: '  drawer ',
    });
    expect(created.id).toBe(insertedId);
    const insert = queries.find(
      (q) =>
        q.sql.includes('INSERT INTO finance_accounts (') &&
        q.params?.length === 6,
    );
    expect(insert?.params?.[2]).toBe('Cash');
    expect(insert?.params?.[5]).toBe('drawer');

    onTenant(() => {
      throw Object.assign(new Error('duplicate'), { code: '23505' });
    });
    await expect(
      service.createAccount('org-1', { name: 'Cash', accountType: 'cash' }),
    ).rejects.toBeInstanceOf(ConflictException);

    onTenant((sql) =>
      sql.includes('FROM finance_accounts fa') ? [] : undefined,
    );
    await expect(
      service.createAccount('org-1', { name: 'New', accountType: 'cash' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists categories with optional kind and maps rows', async () => {
    const { service, onTenant, queries } = setup();
    onTenant((sql) =>
      sql.includes('FROM finance_categories')
        ? [
            {
              id: 'cat-1',
              organizationId: 'org-1',
              name: 'Other Income',
              kind: 'income',
              isSystem: true,
              status: 'active',
              createdAt: '2026-12-01T00:00:00Z',
              updatedAt: '2026-12-01T00:00:00Z',
            },
          ]
        : undefined,
    );

    const categories = await service.getCategories('org-1', 'income');
    expect(categories[0]).toMatchObject({
      id: 'cat-1',
      isSystem: true,
      kind: 'income',
    });
    const query = queries.find((q) =>
      q.sql.includes('FROM finance_categories'),
    );
    expect(query?.sql).toContain('kind = $2');
    expect(query?.params).toEqual(['org-1', 'income']);
  });

  it('creates a category and maps duplicate names to Conflict', async () => {
    const { service, onTenant } = setup();
    onTenant((sql) =>
      sql.includes('INSERT INTO finance_categories')
        ? [
            {
              id: 'cat-2',
              organizationId: 'org-1',
              name: 'Repairs',
              kind: 'expense',
              isSystem: false,
              status: 'active',
              createdAt: '2026-12-01T00:00:00Z',
              updatedAt: '2026-12-01T00:00:00Z',
            },
          ]
        : undefined,
    );

    const category = await service.createCategory('org-1', {
      name: ' Repairs ',
      kind: 'expense',
    });
    expect(category).toMatchObject({ id: 'cat-2', isSystem: false });

    onTenant((sql) => {
      if (sql.includes('INSERT INTO finance_categories')) {
        throw Object.assign(new Error('dup'), { code: '23505' });
      }
      return undefined;
    });
    await expect(
      service.createCategory('org-1', { name: 'Repairs', kind: 'expense' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('FinanceService transaction reads and filters', () => {
  it('builds all transaction filters with scope clauses and maps rows', async () => {
    const { service, onTenant, queries } = setup();
    onTenant((sql) =>
      sql.includes('FROM finance_transactions ft')
        ? [
            txRow({
              transactionDate: new Date(2026, 11, 10),
              reversedAt: new Date('2026-12-11T00:00:00Z'),
              notes: 'note',
            }),
          ]
        : undefined,
    );

    const rows = await service.getTransactions('org-1', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      transactionType: 'income',
      status: 'posted',
      accountId: 'acc-1',
      categoryId: 'cat-1',
      propertyId: 'prop-1',
      businessId: 'biz-1',
      leaseId: 'lse-1',
      domain: 'business',
      scope: { businessIds: ['biz-1'], propertyIds: ['prop-1'] },
    });
    expect(rows[0]).toMatchObject({
      id: 'fin-1',
      transactionDate: '2026-12-10',
      reversedAt: '2026-12-11T00:00:00.000Z',
      amountPaise: 25000,
      accountName: 'Main Bank',
    });
    const query = queries.find((q) =>
      q.sql.includes('FROM finance_transactions ft'),
    );
    expect(query?.sql).toContain('ft.business_id = ANY($2::text[])');
    expect(query?.sql).toContain('ft.property_id = ANY($3::text[])');
    expect(query?.sql).toContain('ft.transaction_date >= $4::date');
    expect(query?.sql).toContain(
      'ft.account_id = $8 OR ft.transfer_account_id = $8',
    );
    expect(query?.params).toEqual([
      'org-1',
      ['biz-1'],
      ['prop-1'],
      '2026-12-01',
      '2026-12-31',
      'income',
      'posted',
      'acc-1',
      'cat-1',
      'prop-1',
      'biz-1',
      'lse-1',
    ]);
  });

  it('supports all-scope filters and returns empty when scope arrays are empty', async () => {
    const { service, onTenant, queries } = setup();
    const rows = await service.getTransactions('org-1', {
      scope: { businessIds: 'all', propertyIds: ['prop-1'] },
    });
    expect(rows).toEqual([]);
    const query = queries.find((q) =>
      q.sql.includes('FROM finance_transactions ft'),
    );
    expect(query?.sql).toContain('ft.business_id IS NOT NULL');
    expect(query?.sql).toContain('ft.property_id = ANY($2::text[])');

    const empty = await service.getTransactions('org-1', {
      scope: { businessIds: [], propertyIds: [] },
    });
    expect(empty).toEqual([]);

    onTenant(() => [txRow()]);
    await service.getTransactions('org-1', { domain: 'property' });
  });

  it('rejects invalid date filters', async () => {
    const { service } = setup();
    await expect(
      service.getTransactions('org-1', { fromDate: '2026-13-01' }),
    ).rejects.toThrow(/date/);
  });

  it('returns a transaction by id and throws when missing', async () => {
    const { service, onTenant } = setup();
    onTenant((sql) =>
      sql.includes('WHERE ft.organization_id = $1 AND ft.id = $2')
        ? [txRow({ transferAccountId: 'acc-2', transferAccountName: 'UPI' })]
        : undefined,
    );
    const tx = await service.getTransactionById('org-1', 'fin-1');
    expect(tx.transferAccountName).toBe('UPI');
    expect(tx.amountPaise).toBe(25000);

    onTenant(() => []);
    await expect(
      service.getTransactionById('org-1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('FinanceService createTransaction validation', () => {
  function createSetup(options: Parameters<typeof validationHandler>[0] = {}) {
    const ctx = setup();
    ctx.onClient((sql, params) => {
      const validation = validationHandler(options)(sql, params);
      if (validation !== undefined) return validation;
      if (sql.includes('COUNT(*)::int AS cnt FROM finance_transactions')) {
        return [{ cnt: 3 }];
      }
      return undefined;
    });
    ctx.onTenant((sql) =>
      sql.includes('FROM finance_transactions ft') ? [txRow()] : undefined,
    );
    return ctx;
  }

  const dto = {
    transactionType: 'income' as const,
    accountId: 'acc-1',
    categoryId: 'cat-1',
    amountPaise: 5000,
    transactionDate: '2026-12-10',
    propertyId: 'prop-1',
    businessId: 'biz-1',
    leaseId: 'lse-1',
    counterparty: '  Alice ',
    referenceNumber: ' REF ',
    attachmentUrl: ' https://file ',
    attachmentName: ' receipt.pdf ',
    notes: ' note ',
  };

  it('creates an income transaction with trimmed optional fields', async () => {
    const { service, queries, onTenant } = createSetup();
    const tx = await service.createTransaction('org-1', dto, 'user-1');
    expect(tx.id).toBe('fin-1');
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(insert?.params?.slice(2, 5)).toEqual([
      expect.stringMatching(/^FIN-202612-0004-/),
      '2026-12-10',
      'income',
    ]);
    expect(insert?.params?.[9]).toBe('UPI');
    expect(insert?.params?.[10]).toBe('Alice');
    expect(insert?.params?.[11]).toBe('REF');
    expect(insert?.params?.[21]).toBe('note');
    expect(insert?.params?.[20]).toBe('user-1');

    onTenant(() => [txRow({ transactionType: 'transfer' })]);
    await service.createTransaction('org-1', {
      transactionType: 'transfer',
      accountId: 'acc-1',
      transferAccountId: 'acc-2',
      amountPaise: 1000,
      transactionDate: '2026-12-10',
    });
  });

  it('rejects a missing or archived source account', async () => {
    const missing = createSetup({ missing: 'account' });
    await expect(
      missing.service.createTransaction('org-1', dto),
    ).rejects.toBeInstanceOf(NotFoundException);

    const archived = createSetup({ accountStatus: 'archived' });
    await expect(
      archived.service.createTransaction('org-1', dto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('validates transfer destination accounts', async () => {
    const base = {
      transactionType: 'transfer' as const,
      accountId: 'acc-1',
      amountPaise: 1000,
      transactionDate: '2026-12-10',
    };

    const noDest = createSetup();
    await expect(
      noDest.service.createTransaction('org-1', base),
    ).rejects.toThrow('transferAccountId is required');

    const same = createSetup();
    await expect(
      same.service.createTransaction('org-1', {
        ...base,
        transferAccountId: 'acc-1',
      }),
    ).rejects.toThrow('must differ');

    const missingDest = createSetup({ missing: 'transfer' });
    await expect(
      missingDest.service.createTransaction('org-1', {
        ...base,
        transferAccountId: 'acc-2',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const archivedDest = createSetup({ transferStatus: 'archived' });
    await expect(
      archivedDest.service.createTransaction('org-1', {
        ...base,
        transferAccountId: 'acc-2',
      }),
    ).rejects.toThrow('Destination account is archived');
  });

  it('validates category requirement, existence, and kind match', async () => {
    const { service } = createSetup();
    await expect(
      service.createTransaction('org-1', {
        transactionType: 'expense',
        accountId: 'acc-1',
        amountPaise: 100,
      }),
    ).rejects.toThrow('categoryId is required');

    const missing = createSetup({ missing: 'category' });
    await expect(
      missing.service.createTransaction('org-1', dto),
    ).rejects.toBeInstanceOf(NotFoundException);

    const wrongKind = createSetup({ categoryKind: 'expense' });
    await expect(
      wrongKind.service.createTransaction('org-1', dto),
    ).rejects.toThrow('does not match income');
  });

  it('validates property, business, and lease references', async () => {
    const noProperty = createSetup({ missing: 'property' });
    await expect(
      noProperty.service.createTransaction('org-1', dto),
    ).rejects.toBeInstanceOf(NotFoundException);

    const noBusiness = createSetup({ missing: 'business' });
    await expect(
      noBusiness.service.createTransaction('org-1', dto),
    ).rejects.toBeInstanceOf(NotFoundException);

    const noLease = createSetup({ missing: 'lease' });
    await expect(
      noLease.service.createTransaction('org-1', dto),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('FinanceService reverse, correct, and refund', () => {
  it('reverses a posted transaction and rejects missing or reversed rows', async () => {
    const { service, queries, onClient, onTenant } = setup();
    onClient((sql) =>
      sql.includes('SELECT id, status FROM finance_transactions')
        ? [{ id: 'fin-1', status: 'posted' }]
        : undefined,
    );
    onTenant((sql) =>
      sql.includes('FROM finance_transactions ft') ? [txRow()] : undefined,
    );

    const result = await service.reverseTransaction(
      'org-1',
      'fin-1',
      { reason: '  duplicate  ' },
      'user-2',
    );
    expect(result.id).toBe('fin-1');
    const update = queries.find((q) =>
      q.sql.includes("SET status = 'reversed'"),
    );
    expect(update?.params).toEqual(['duplicate', 'user-2', 'org-1', 'fin-1']);

    onClient(() => []);
    await expect(
      service.reverseTransaction('org-1', 'x', { reason: 'r' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    onClient((sql) =>
      sql.includes('SELECT id, status FROM finance_transactions')
        ? [{ id: 'fin-1', status: 'reversed' }]
        : undefined,
    );
    await expect(
      service.reverseTransaction('org-1', 'fin-1', { reason: 'r' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('corrects an income transaction by reversing and inserting a correction', async () => {
    const { service, queries, onClient, onTenant } = setup();
    const existing = {
      id: 'fin-1',
      status: 'posted',
      transaction_type: 'income',
      source_type: 'manual',
      account_id: 'acc-1',
      category_id: 'cat-1',
      amount_paise: '5000',
      payment_method: 'UPI',
      counterparty: 'Alice',
      reference_number: 'REF',
      attachment_url: null,
      attachment_name: null,
      property_id: null,
      business_id: null,
      lease_id: null,
      transaction_date: '2026-12-01',
      notes: 'old note',
    };
    onClient((sql, params) => {
      if (sql.includes('SELECT * FROM finance_transactions')) return [existing];
      if (sql.includes('COUNT(*)::int AS cnt FROM finance_transactions')) {
        return [{ cnt: 5 }];
      }
      return validationHandler()(sql, params);
    });
    onTenant((sql) =>
      sql.includes('FROM finance_transactions ft') ? [txRow()] : undefined,
    );

    const corrected = await service.correctTransaction(
      'org-1',
      'fin-1',
      {
        reason: ' fix ',
        amountPaise: 6000,
        counterparty: '  ',
        notes: '  new note ',
      },
      'user-1',
    );
    expect(corrected.id).toBe('fin-1');
    const update = queries.find(
      (q) =>
        q.sql.includes("SET status = 'reversed'") &&
        q.sql.includes('Superseded') === false &&
        q.sql.includes('finance_transactions'),
    );
    expect(update?.params?.[0]).toBe('Superseded by correction: fix');
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(insert?.params?.[19]).toBe('fin-1');
    expect(insert?.params?.[17]).toBe('correction');
    expect(insert?.params?.[8]).toBe(6000);
  });

  it('corrects a transfer transaction and propagates validation errors', async () => {
    const { service, queries, onClient, onTenant } = setup();
    const existing = {
      id: 'fin-1',
      status: 'posted',
      transaction_type: 'transfer',
      source_type: 'manual',
      account_id: 'acc-1',
      transfer_account_id: 'acc-2',
      category_id: null,
      amount_paise: 1000,
      payment_method: 'CASH',
      counterparty: null,
      reference_number: null,
      attachment_url: null,
      attachment_name: null,
      property_id: 'prop-1',
      business_id: 'biz-1',
      lease_id: 'lse-1',
      transaction_date: '2026-12-01',
      notes: null,
    };
    onClient((sql, params) => {
      if (sql.includes('SELECT * FROM finance_transactions')) return [existing];
      if (sql.includes('COUNT(*)::int AS cnt FROM finance_transactions')) {
        return [{ cnt: 1 }];
      }
      return validationHandler()(sql, params);
    });
    onTenant((sql) =>
      sql.includes('FROM finance_transactions ft') ? [txRow()] : undefined,
    );

    await service.correctTransaction(
      'org-1',
      'fin-1',
      {
        reason: 'keep transfer',
        propertyId: null,
        businessId: null,
        leaseId: null,
      },
      'user-1',
    );
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(insert?.params?.[6]).toBe('acc-2');
    expect(insert?.params?.[7]).toBeNull();
    expect(insert?.params?.[14]).toBeNull();

    onClient((sql) =>
      sql.includes('SELECT * FROM finance_transactions') ? [] : undefined,
    );
    await expect(
      service.correctTransaction('org-1', 'missing', { reason: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    onClient((sql) =>
      sql.includes('SELECT * FROM finance_transactions')
        ? [{ ...existing, status: 'reversed' }]
        : undefined,
    );
    await expect(
      service.correctTransaction('org-1', 'fin-1', { reason: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);

    onClient((sql) =>
      sql.includes('SELECT * FROM finance_transactions')
        ? [{ ...existing, transaction_type: 'refund' }]
        : undefined,
    );
    await expect(
      service.correctTransaction('org-1', 'fin-1', { reason: 'x' }),
    ).rejects.toThrow('Refund transactions cannot be corrected');

    onClient((sql) =>
      sql.includes('SELECT * FROM finance_transactions')
        ? [{ ...existing, source_type: 'rent_payment' }]
        : undefined,
    );
    await expect(
      service.correctTransaction('org-1', 'fin-1', { reason: 'x' }),
    ).rejects.toThrow('must be reversed and re-reconciled');
  });

  it('refunds income transactions within the remaining refundable amount', async () => {
    const { service, queries, onClient, onTenant } = setup();
    const existing = {
      id: 'fin-1',
      status: 'posted',
      transaction_type: 'income',
      account_id: 'acc-1',
      category_id: 'cat-1',
      amount_paise: '10000',
      payment_method: 'CASH',
      counterparty: 'Bob',
      property_id: null,
      business_id: null,
      lease_id: null,
      transaction_number: 'FIN-1',
    };
    onClient((sql, params) => {
      if (sql.includes('SELECT * FROM finance_transactions')) return [existing];
      if (sql.includes('AS refunded')) return [{ refunded: '4000' }];
      if (sql.includes('COUNT(*)::int AS cnt FROM finance_transactions')) {
        return [{ cnt: 2 }];
      }
      return validationHandler()(sql, params);
    });
    onTenant((sql) =>
      sql.includes('FROM finance_transactions ft') ? [txRow()] : undefined,
    );

    const refund = await service.refundTransaction(
      'org-1',
      'fin-1',
      { amountPaise: 5000, reason: ' partial ', transactionDate: '2026-12-12' },
      'user-1',
    );
    expect(refund.id).toBe('fin-1');
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(insert?.params?.[4]).toBe('refund');
    expect(insert?.params?.[8]).toBe(5000);

    await expect(
      service.refundTransaction('org-1', 'fin-1', {
        amountPaise: 7000,
        reason: 'too much',
      }),
    ).rejects.toThrow('exceeds remaining refundable');

    onClient((sql) =>
      sql.includes('SELECT * FROM finance_transactions') ? [] : undefined,
    );
    await expect(
      service.refundTransaction('org-1', 'missing', {
        amountPaise: 100,
        reason: 'r',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    onClient((sql) =>
      sql.includes('SELECT * FROM finance_transactions')
        ? [{ ...existing, status: 'reversed' }]
        : undefined,
    );
    await expect(
      service.refundTransaction('org-1', 'fin-1', {
        amountPaise: 100,
        reason: 'r',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    onClient((sql) =>
      sql.includes('SELECT * FROM finance_transactions')
        ? [{ ...existing, transaction_type: 'expense' }]
        : undefined,
    );
    await expect(
      service.refundTransaction('org-1', 'fin-1', {
        amountPaise: 100,
        reason: 'r',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('FinanceService source reconciliation', () => {
  function reconcileSetup(
    sourceHandler: Handler,
    options: Parameters<typeof validationHandler>[0] = {},
  ) {
    const ctx = setup();
    ctx.onClient((sql, params) => {
      const validation = validationHandler(options)(sql, params);
      if (validation !== undefined) return validation;
      const source = sourceHandler(sql, params);
      if (source !== undefined) return source;
      if (sql.includes('COUNT(*)::int AS cnt FROM finance_transactions')) {
        return [{ cnt: 1 }];
      }
      return undefined;
    });
    ctx.onTenant((sql) =>
      sql.includes('FROM finance_transactions ft') ? [txRow()] : undefined,
    );
    return ctx;
  }

  it('reconciles a rent payment and rejects missing, reversed, or duplicate receipts', async () => {
    const pay = {
      id: 'pay-1',
      receipt_number: 'RCPT-1',
      payment_date: '2026-12-05',
      amount_paise: '15000',
      payment_method: 'UPI',
      reference_number: null,
      status: 'posted',
      lease_id: 'lse-1',
      tenant_name: 'Alice',
    };
    const { service, queries } = reconcileSetup((sql) => {
      if (sql.includes('FROM rent_payments rp')) return [pay];
      if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
      if (sql.includes('SELECT p.id AS property_id'))
        return [{ property_id: 'prop-1' }];
      return undefined;
    });
    const tx = await service.reconcileRentPayment(
      'org-1',
      'pay-1',
      { accountId: 'acc-1' },
      'user-1',
    );
    expect(tx.id).toBe('fin-1');
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(insert?.params?.[17]).toBe('rent_payment');
    expect(insert?.params?.[18]).toBe('pay-1');
    expect(insert?.params?.[11]).toBe('RCPT-1');

    const missing = reconcileSetup((sql) =>
      sql.includes('FROM rent_payments rp') ? [] : undefined,
    );
    await expect(
      missing.service.reconcileRentPayment('org-1', 'pay-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const reversed = reconcileSetup((sql) =>
      sql.includes('FROM rent_payments rp')
        ? [{ ...pay, status: 'reversed' }]
        : undefined,
    );
    await expect(
      reversed.service.reconcileRentPayment('org-1', 'pay-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const duplicate = reconcileSetup((sql) => {
      if (sql.includes('INSERT INTO finance_transactions (')) {
        throw Object.assign(new Error('dup'), { code: '23505' });
      }
      if (sql.includes('FROM rent_payments rp')) return [pay];
      if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
      return undefined;
    });
    await expect(
      duplicate.service.reconcileRentPayment('org-1', 'pay-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reconciles POS orders with payment method mapping and status checks', async () => {
    const order = {
      id: 'ord-1',
      business_id: 'biz-1',
      order_number: 'SO-1',
      total_paise: '12000',
      payment_method: 'CARD',
      status: 'COMPLETED',
      order_date: '2026-12-06',
      business_name: 'Cafe',
    };
    const { service, queries } = reconcileSetup((sql) => {
      if (sql.includes('FROM sales_orders so')) return [order];
      if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
      return undefined;
    });
    await service.reconcilePosOrder('org-1', 'ord-1', { accountId: 'acc-1' });
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(insert?.params?.[9]).toBe('CARD');
    expect(insert?.params?.[15]).toBe('biz-1');
    expect(insert?.params?.[17]).toBe('pos_sale');

    const otherMethod = reconcileSetup((sql) => {
      if (sql.includes('FROM sales_orders so')) {
        return [{ ...order, payment_method: 'WALLET' }];
      }
      if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
      return undefined;
    });
    await otherMethod.service.reconcilePosOrder('org-1', 'ord-1', {
      accountId: 'acc-1',
    });
    const otherInsert = otherMethod.queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(otherInsert?.params?.[9]).toBe('OTHER');

    const pending = reconcileSetup((sql) =>
      sql.includes('FROM sales_orders so')
        ? [{ ...order, status: 'PENDING' }]
        : undefined,
    );
    await expect(
      pending.service.reconcilePosOrder('org-1', 'ord-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const missing = reconcileSetup((sql) =>
      sql.includes('FROM sales_orders so') ? [] : undefined,
    );
    await expect(
      missing.service.reconcilePosOrder('org-1', 'ord-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reconciles shop expenses with payment mode mapping', async () => {
    const expense = {
      id: 'exp-1',
      business_id: 'biz-1',
      expense_date: '2026-12-07',
      category: 'Supplies',
      amount_paise: '8000',
      payment_mode: 'CASH',
      payee: 'Vendor',
      notes: 'bulk',
    };
    const { service, queries } = reconcileSetup(
      (sql) => {
        if (sql.includes('FROM shop_expenses se')) return [expense];
        if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
        return undefined;
      },
      { categoryKind: 'expense' },
    );
    await service.reconcileShopExpense('org-1', 'exp-1', {
      accountId: 'acc-1',
      notes: '  ',
    });
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO finance_transactions ('),
    );
    expect(insert?.params?.[9]).toBe('CASH');
    expect(insert?.params?.[21]).toContain(
      'Reconciled shop expense (Supplies): bulk',
    );

    const upi = reconcileSetup(
      (sql) => {
        if (sql.includes('FROM shop_expenses se')) {
          return [{ ...expense, payment_mode: 'UPI' }];
        }
        if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
        return undefined;
      },
      { categoryKind: 'expense' },
    );
    await upi.service.reconcileShopExpense('org-1', 'exp-1', {
      accountId: 'acc-1',
    });
    expect(
      upi.queries.find((q) =>
        q.sql.includes('INSERT INTO finance_transactions ('),
      )?.params?.[9],
    ).toBe('UPI');

    const card = reconcileSetup(
      (sql) => {
        if (sql.includes('FROM shop_expenses se')) {
          return [{ ...expense, payment_mode: 'CARD' }];
        }
        if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
        return undefined;
      },
      { categoryKind: 'expense' },
    );
    await card.service.reconcileShopExpense('org-1', 'exp-1', {
      accountId: 'acc-1',
    });
    expect(
      card.queries.find((q) =>
        q.sql.includes('INSERT INTO finance_transactions ('),
      )?.params?.[9],
    ).toBe('OTHER');

    const missing = reconcileSetup(
      (sql) => (sql.includes('FROM shop_expenses se') ? [] : undefined),
      { categoryKind: 'expense' },
    );
    await expect(
      missing.service.reconcileShopExpense('org-1', 'exp-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reconciles lodge and dorm payments with property context', async () => {
    const lodgePay = {
      id: 'lp-1',
      receipt_number: 'LP-1',
      payment_date: '2026-12-08',
      amount_paise: '9000',
      payment_method: 'CASH',
      reference_number: null,
      status: 'posted',
      reservation_number: 'LR-1',
      guest_name: 'Guest',
      property_id: 'prop-1',
    };
    const lodge = reconcileSetup((sql) => {
      if (sql.includes('FROM lodge_payments lp')) return [lodgePay];
      if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
      return undefined;
    });
    await lodge.service.reconcileLodgePayment('org-1', 'lp-1', {
      accountId: 'acc-1',
    });
    expect(
      lodge.queries.find((q) =>
        q.sql.includes('INSERT INTO finance_transactions ('),
      )?.params?.[11],
    ).toBe('LP-1');

    const lodgeMissing = reconcileSetup((sql) =>
      sql.includes('FROM lodge_payments lp') ? [] : undefined,
    );
    await expect(
      lodgeMissing.service.reconcileLodgePayment('org-1', 'lp-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const lodgeReversed = reconcileSetup((sql) =>
      sql.includes('FROM lodge_payments lp')
        ? [{ ...lodgePay, status: 'reversed' }]
        : undefined,
    );
    await expect(
      lodgeReversed.service.reconcileLodgePayment('org-1', 'lp-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    const dormPay = {
      id: 'dp-1',
      receipt_number: 'DP-1',
      payment_date: '2026-12-09',
      amount_paise: '9500',
      payment_method: 'UPI',
      reference_number: 'REF-9',
      status: 'posted',
      allocation_number: 'DA-1',
      resident_name: 'Resident',
      property_id: 'prop-1',
    };
    const dorm = reconcileSetup((sql) => {
      if (sql.includes('FROM dorm_payments dp')) return [dormPay];
      if (sql.includes('FROM finance_categories')) return [{ id: 'cat-1' }];
      return undefined;
    });
    await dorm.service.reconcileDormPayment('org-1', 'dp-1', {
      accountId: 'acc-1',
    });
    expect(
      dorm.queries.find((q) =>
        q.sql.includes('INSERT INTO finance_transactions ('),
      )?.params?.[11],
    ).toBe('REF-9');

    const missing = reconcileSetup((sql) =>
      sql.includes('FROM dorm_payments dp') ? [] : undefined,
    );
    await expect(
      missing.service.reconcileDormPayment('org-1', 'dp-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const reversed = reconcileSetup((sql) =>
      sql.includes('FROM dorm_payments dp')
        ? [{ ...dormPay, status: 'reversed' }]
        : undefined,
    );
    await expect(
      reversed.service.reconcileDormPayment('org-1', 'dp-1', {
        accountId: 'acc-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('FinanceService reports and lookups', () => {
  it('resolves source scopes for each source type', async () => {
    const { service, onTenant } = setup();
    onTenant((sql) => {
      if (sql.includes('FROM sales_orders WHERE')) {
        return [{ business_id: 'biz-1' }];
      }
      if (sql.includes('FROM shop_expenses WHERE')) return [];
      if (sql.includes('FROM lodge_payments lp')) {
        return [{ business_id: 'biz-2', property_id: 'prop-2' }];
      }
      if (sql.includes('FROM dorm_payments dp'))
        return [{ business_id: null, property_id: 'prop-3' }];
      if (sql.includes('FROM rent_payments rp')) {
        return [{ property_id: 'prop-1' }, { property_id: 'prop-4' }];
      }
      return undefined;
    });

    await expect(
      service.getSourceScope('org-1', 'pos_order', 'o1'),
    ).resolves.toEqual({ businessIds: ['biz-1'], propertyIds: [] });
    await expect(
      service.getSourceScope('org-1', 'shop_expense', 'e1'),
    ).resolves.toEqual({ businessIds: [], propertyIds: [] });
    await expect(
      service.getSourceScope('org-1', 'lodge_payment', 'l1'),
    ).resolves.toEqual({ businessIds: ['biz-2'], propertyIds: ['prop-2'] });
    await expect(
      service.getSourceScope('org-1', 'dorm_payment', 'd1'),
    ).resolves.toEqual({ businessIds: [], propertyIds: ['prop-3'] });
    await expect(
      service.getSourceScope('org-1', 'rent_payment', 'r1'),
    ).resolves.toEqual({ businessIds: [], propertyIds: ['prop-1', 'prop-4'] });
  });

  it('exports transactions as CSV via the calculator', async () => {
    const { service } = setup();
    const tx = {
      id: 'fin-1',
      organizationId: 'org-1',
      transactionNumber: 'FIN-202612-0001-ABCD',
      transactionDate: '2026-12-10',
      transactionType: 'income',
      accountId: 'acc-1',
      accountName: 'Main Bank',
      transferAccountId: null,
      categoryId: 'cat-1',
      categoryName: 'Other Income',
      amountPaise: 25000,
      paymentMethod: 'UPI',
      counterparty: '=SUM(A1)',
      referenceNumber: 'REF-1',
      attachmentUrl: null,
      attachmentName: null,
      propertyId: null,
      businessId: null,
      leaseId: null,
      sourceType: 'manual',
      sourceId: null,
      relatedTransactionId: null,
      status: 'posted',
      reversedAt: null,
      reversalReason: null,
      reversedBy: null,
      recordedBy: null,
      notes: 'line, with comma',
      createdAt: '2026-12-10T10:00:00Z',
    } as unknown as FinanceTransaction;
    vi.spyOn(service, 'getTransactions').mockResolvedValue([tx]);

    const csv = await service.exportTransactionsCsv('org-1', {
      fromDate: '2026-12-01',
      domain: 'property',
    });
    expect(csv).toContain('Transaction No,Date,Type');
    expect(csv).toContain('FIN-202612-0001-ABCD,2026-12-10,income');
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain('"line, with comma"');
  });

  it('validates date ranges and caches summaries when a cache is provided', async () => {
    const remember = vi.fn(
      async (_key: unknown, loader: () => Promise<unknown>) => loader(),
    );
    const { service, onClient, onTenant } = setup({ remember });
    onTenant((sql) =>
      sql.includes('FROM finance_accounts fa') ? [] : undefined,
    );
    onClient(() => []);

    const summary = await service.getSummary(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      undefined,
      'all',
    );
    expect(summary.totalIncomePaise).toBe(0);
    expect(remember).toHaveBeenCalledTimes(1);
    expect(remember.mock.calls[0][0]).toMatchObject({
      orgId: 'org-1',
      namespace: 'finance',
    });

    await expect(
      service.getSummary('org-1', '2026-12-31', '2026-12-01'),
    ).rejects.toThrow('toDate cannot be earlier than fromDate');
  });

  it('aggregates source categories, entity allocations, and scoped filters in summaries', async () => {
    const { service, onClient } = setup();
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    onClient((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('AS "directIncomePaise"')) {
        return [
          {
            directIncomePaise: '50000',
            refundsPaise: '2000',
            directExpensePaise: '10000',
            transfersPaise: '3000',
          },
        ];
      }
      if (
        sql.includes('FROM rent_payments') &&
        sql.includes('COUNT(*)::int AS count')
      ) {
        return [{ count: 2, total: '40000' }];
      }
      if (
        sql.includes('FROM sales_orders') &&
        sql.includes('COUNT(*)::int AS count')
      ) {
        return [{ count: 3, total: '30000' }];
      }
      if (
        sql.includes('FROM lodge_payments lp') &&
        sql.includes('COUNT(*)::int AS count')
      ) {
        return [{ count: 1, total: '20000' }];
      }
      if (
        sql.includes('FROM dorm_payments dp') &&
        sql.includes('COUNT(*)::int AS count')
      ) {
        return [{ count: 1, total: '10000' }];
      }
      if (
        sql.includes('FROM shop_expenses') &&
        sql.includes('COUNT(*)::int AS count')
      ) {
        return [{ count: 4, total: '5000' }];
      }
      if (sql.includes('AS net;')) return [{ net: '7000' }];
      if (sql.includes('fc.id AS "categoryId"')) {
        return [
          {
            categoryId: 'cat-1',
            categoryName: 'Other Income',
            kind: 'income',
            totalPaise: '1000',
            transactionCount: 1,
          },
        ];
      }
      if (
        sql.includes('p.id AS "entityId"') &&
        sql.includes('FROM finance_transactions ft')
      ) {
        return [
          {
            entityId: 'prop-1',
            entityName: 'Flat',
            incomePaise: '10000',
            expensePaise: '4000',
          },
        ];
      }
      if (sql.includes('lp.property_id AS "entityId"')) {
        return [
          { entityId: 'prop-1', entityName: 'Flat', incomePaise: '20000' },
        ];
      }
      if (
        sql.includes('p.id AS "entityId"') &&
        sql.includes('FROM lodge_payments lp')
      ) {
        return [
          { entityId: 'prop-1', entityName: 'Flat', incomePaise: '10000' },
        ];
      }
      if (
        sql.includes('p.id AS "entityId"') &&
        sql.includes('FROM dorm_payments dp')
      ) {
        return [
          { entityId: 'prop-1', entityName: 'Flat', incomePaise: '5000' },
        ];
      }
      if (
        sql.includes('b.id AS "entityId"') &&
        sql.includes('FROM finance_transactions ft')
      ) {
        return [
          {
            entityId: 'biz-1',
            entityName: 'Cafe',
            incomePaise: '15000',
            expensePaise: '2000',
          },
        ];
      }
      if (
        sql.includes('b.id AS "entityId"') &&
        sql.includes('FROM sales_orders so')
      ) {
        return [
          { entityId: 'biz-1', entityName: 'Cafe', incomePaise: '25000' },
        ];
      }
      if (
        sql.includes('b.id AS "entityId"') &&
        sql.includes('FROM shop_expenses se')
      ) {
        return [
          { entityId: 'biz-1', entityName: 'Cafe', expensePaise: '1000' },
        ];
      }
      return undefined;
    });

    const summary = await service.getSummary(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      { businessIds: ['biz-1'], propertyIds: ['prop-1'] },
      'all',
    );

    expect(summary.directIncomePaise).toBe(48000);
    expect(summary.totalIncomePaise).toBe(148000);
    expect(summary.totalExpensePaise).toBe(15000);
    expect(summary.netCashFlowPaise).toBe(133000);
    expect(summary.netDepositsPaise).toBe(7000);
    expect(summary.byCategory.map((c) => c.categoryId)).toEqual([
      'cat-1',
      'source:rent_payments',
      'source:pos_sales',
      'source:lodge_payments',
      'source:dorm_payments',
      'source:shop_expenses',
    ]);
    expect(summary.byProperty).toEqual([
      {
        entityId: 'prop-1',
        entityName: 'Flat',
        incomePaise: 45000,
        expensePaise: 4000,
        netPaise: 41000,
      },
    ]);
    expect(summary.byBusiness).toEqual([
      {
        entityId: 'biz-1',
        entityName: 'Cafe',
        incomePaise: 40000,
        expensePaise: 3000,
        netPaise: 37000,
      },
    ]);
    expect(
      queries.find((q) => q.sql.includes('AS "directIncomePaise"'))?.params,
    ).toEqual(['org-1', '2026-12-01', '2026-12-31', ['biz-1'], ['prop-1']]);

    // Scope where property and business arrays are empty produces AND FALSE clauses.
    onClient((sql) => {
      if (sql.includes('AS "directIncomePaise"')) {
        return [
          {
            directIncomePaise: 0,
            refundsPaise: 0,
            directExpensePaise: 0,
            transfersPaise: 0,
          },
        ];
      }
      return [];
    });
    const emptyScope = await service.getSummary(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      { businessIds: [], propertyIds: [] },
      'property',
    );
    expect(emptyScope.totalIncomePaise).toBe(0);
  });

  it('summarizes linked and unlinked reconciliation rows across sources', async () => {
    const { service, onClient } = setup();
    onClient((sql) => {
      if (sql.includes('FROM rent_payments rp')) {
        return [
          {
            id: 'rp-1',
            receiptNumber: 'R1',
            paymentDate: '2026-12-01',
            tenantName: 'A',
            leaseNumber: 'L1',
            amountPaise: '1000',
            paymentMethod: 'CASH',
            isLinked: true,
          },
          {
            id: 'rp-2',
            receiptNumber: 'R2',
            paymentDate: '2026-12-02',
            tenantName: 'B',
            leaseNumber: null,
            amountPaise: '2000',
            paymentMethod: 'UPI',
            isLinked: false,
          },
        ];
      }
      if (sql.includes('FROM sales_orders so')) {
        return [
          {
            id: 'so-1',
            orderNumber: 'SO1',
            orderDate: '2026-12-03',
            businessName: 'Cafe',
            totalPaise: '3000',
            paymentMethod: 'CASH',
            isLinked: false,
          },
        ];
      }
      if (sql.includes('FROM shop_expenses se')) {
        return [
          {
            id: 'se-1',
            expenseDate: '2026-12-04',
            businessName: 'Cafe',
            category: 'Supplies',
            payee: 'Vendor',
            amountPaise: '4000',
            paymentMode: 'UPI',
            isLinked: false,
          },
        ];
      }
      if (sql.includes('FROM lodge_payments lp')) {
        return [
          {
            id: 'lp-1',
            receiptNumber: 'LP1',
            paymentDate: '2026-12-05',
            guestName: 'Guest',
            reservationNumber: 'LR1',
            roomIdentifier: '101',
            amountPaise: '5000',
            paymentMethod: 'CARD',
            isLinked: false,
          },
        ];
      }
      if (sql.includes('FROM dorm_payments dp')) {
        return [
          {
            id: 'dp-1',
            receiptNumber: 'DP1',
            paymentDate: '2026-12-06',
            residentName: 'Res',
            allocationNumber: 'DA1',
            bedIdentifier: 'B1',
            amountPaise: '6000',
            paymentMethod: 'CASH',
            isLinked: false,
          },
        ];
      }
      if (sql.includes('FROM deposit_transactions')) {
        return [
          {
            receivedPaise: '9000',
            refundedPaise: '2000',
            deductedPaise: '1000',
          },
        ];
      }
      return [];
    });

    const report = await service.getReconciliationReport(
      'org-1',
      '2026-12-01',
      '2026-12-31',
    );

    expect(report.rentPayments).toMatchObject({
      totalCount: 2,
      totalPaise: 3000,
      linkedCount: 1,
      linkedPaise: 1000,
      unlinkedCount: 1,
      unlinkedPaise: 2000,
    });
    expect(report.rentPayments.unlinkedItems[0]).toMatchObject({
      id: 'rp-2',
      tenantName: 'B',
      leaseNumber: null,
    });
    expect(report.posSales.unlinkedItems[0]).toMatchObject({
      orderNumber: 'SO1',
      totalPaise: 3000,
    });
    expect(report.shopExpenses.unlinkedItems[0]).toMatchObject({
      category: 'Supplies',
      payee: 'Vendor',
    });
    expect(report.lodgePayments.unlinkedItems[0]).toMatchObject({
      reservationNumber: 'LR1',
      roomIdentifier: '101',
    });
    expect(report.dormPayments.unlinkedItems[0]).toMatchObject({
      allocationNumber: 'DA1',
      bedIdentifier: 'B1',
    });
    expect(report.deposits).toEqual({
      receivedPaise: 9000,
      refundedPaise: 2000,
      deductedPaise: 1000,
      netHeldPaise: 6000,
    });
  });
});
