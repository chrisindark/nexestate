import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { InventoryOpsService } from './inventory-ops.service.js';

interface State {
  supplierRows: Record<string, unknown>[];
  receivingRows: Record<string, unknown>[];
  receivingItems: Record<string, unknown>[];
  productLookup: Record<string, unknown>[] | null;
  productStock: number;
  financeAccountRows: Record<string, unknown>[];
  financeCategoryRows: Record<string, unknown>[] | null;
  sessionRow: Record<string, unknown> | null;
  sessionLines: Record<string, unknown>[];
  upsertSessionRow: Record<string, unknown>[];
  auditLineLookup: Record<string, unknown>[];
  auditProducts: Record<string, unknown>[];
  confirmLines: Record<string, unknown>[];
  parentRows: Record<string, unknown>[] | null;
  componentRows: Record<string, unknown>[] | null;
  transferSourceRow: Record<string, unknown> | null;
  transferTargetById: Record<string, unknown>[];
  transferTargetBySku: Record<string, unknown>[];
  productExistsRows: Record<string, unknown>[] | null;
  barcodeRows: Record<string, unknown>[];
  bomRows: Record<string, unknown>[];
  weightedRuleRows: Record<string, unknown>[];
  barcodeInsertRow: Record<string, unknown> | null;
  supplierInsertRow: Record<string, unknown> | null;
  supplierUpdateRows: Record<string, unknown>[] | null;
}

function makeState(): State {
  return {
    supplierRows: [],
    receivingRows: [],
    receivingItems: [],
    productLookup: null,
    productStock: 100,
    financeAccountRows: [{ id: 'acc-1' }],
    financeCategoryRows: [{ id: 'cat-1' }],
    sessionRow: null,
    sessionLines: [],
    upsertSessionRow: [],
    auditLineLookup: [],
    auditProducts: [],
    confirmLines: [],
    parentRows: null,
    componentRows: null,
    transferSourceRow: null,
    transferTargetById: [],
    transferTargetBySku: [],
    productExistsRows: null,
    barcodeRows: [],
    bomRows: [],
    weightedRuleRows: [],
    barcodeInsertRow: null,
    supplierInsertRow: null,
    supplierUpdateRows: null,
  };
}

function setup() {
  const state = makeState();

  const clientQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('SELECT name FROM public.suppliers')) {
      return { rows: state.supplierRows, rowCount: state.supplierRows.length };
    }
    if (sql.includes('SELECT id, current_stock FROM public.products')) {
      if (sql.includes('sku = $3')) {
        return {
          rows: state.transferTargetBySku,
          rowCount: state.transferTargetBySku.length,
        };
      }
      const rows = state.productLookup ?? [
        { id: params[2], current_stock: state.productStock },
      ];
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('SELECT id FROM public.finance_accounts')) {
      return {
        rows: state.financeAccountRows,
        rowCount: state.financeAccountRows.length,
      };
    }
    if (sql.includes('FROM public.finance_categories')) {
      const rows = state.financeCategoryRows ?? [];
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('INSERT INTO public.finance_categories')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.finance_transactions')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.stock_receivings')) {
      const p = params;
      state.receivingRows.push({
        id: p[0],
        organizationId: p[1],
        businessId: p[2],
        supplierId: p[3],
        supplierName: state.supplierRows[0]?.name ?? null,
        receivingNumber: p[4],
        referenceNumber: p[5],
        receivedDate: p[6],
        paymentMethod: p[7],
        totalPaise: p[8],
        financeTransactionId: p[9],
        notes: p[10],
        createdBy: p[11],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.stock_receiving_items')) {
      const p = params;
      state.receivingItems.push({
        id: p[0],
        receivingId: p[2],
        productId: p[3],
        productName: 'Product',
        quantityPacks: p[4],
        packMultiplier: p[5],
        baseUnitsAdded: p[6],
        unitCostPaise: p[7],
        lineTotalPaise: p[8],
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE public.products')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.products')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.inventory_transactions')) {
      return { rows: [], rowCount: 1 };
    }
    if (
      sql.includes(
        'SELECT status, audit_number FROM public.inventory_audit_sessions',
      )
    ) {
      return {
        rows: state.upsertSessionRow,
        rowCount: state.upsertSessionRow.length,
      };
    }
    if (sql.includes('SELECT status FROM public.inventory_audit_sessions')) {
      return {
        rows: state.upsertSessionRow,
        rowCount: state.upsertSessionRow.length,
      };
    }
    if (sql.includes('SELECT id, expected_stock, unit_cost_paise')) {
      return {
        rows: state.auditLineLookup,
        rowCount: state.auditLineLookup.length,
      };
    }
    if (
      sql.includes(
        'SELECT id, current_stock, cost_price_paise FROM public.products',
      )
    ) {
      return {
        rows: state.auditProducts,
        rowCount: state.auditProducts.length,
      };
    }
    if (
      sql.includes(
        'SELECT product_id, counted_stock, variance, unit_cost_paise',
      )
    ) {
      return { rows: state.confirmLines, rowCount: state.confirmLines.length };
    }
    if (sql.includes('INSERT INTO public.inventory_audit_sessions')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.inventory_audit_lines')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE public.inventory_audit_lines')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE public.inventory_audit_sessions')) {
      return { rows: [], rowCount: 1 };
    }
    if (
      sql.includes('SELECT id FROM public.products') &&
      sql.includes('AND id = $3 LIMIT 1')
    ) {
      const rows = state.parentRows ?? [{ id: params[2] }];
      return { rows, rowCount: rows.length };
    }
    if (
      sql.includes('SELECT id FROM public.products') &&
      sql.includes('ANY($3::varchar[])')
    ) {
      const rows =
        state.componentRows ??
        (Array.isArray(params[2])
          ? (params[2] as string[]).map((id) => ({ id }))
          : []);
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('DELETE FROM public.product_bom_items')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.product_bom_items')) {
      return { rows: [], rowCount: 1 };
    }
    if (
      sql.includes('SELECT id, sku, barcode, name, category, cost_price_paise')
    ) {
      const row = state.transferSourceRow;
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    return { rows: [], rowCount: 1 };
  });

  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM public.stock_receiving_items')) {
        return { rows: state.receivingItems };
      }
      if (sql.includes('FROM public.stock_receivings')) {
        return { rows: state.receivingRows };
      }
      if (sql.includes('FROM public.inventory_audit_lines')) {
        return { rows: state.sessionLines };
      }
      if (sql.includes('FROM public.inventory_audit_sessions')) {
        return { rows: state.sessionRow ? [state.sessionRow] : [] };
      }
      if (
        sql.includes('FROM public.products') &&
        sql.includes('AND id = $3 LIMIT 1')
      ) {
        const rows = state.productExistsRows ?? [{ id: params[2] }];
        return { rows };
      }
      if (sql.includes('INSERT INTO public.product_barcodes')) {
        const row = state.barcodeInsertRow ?? {
          id: params[0],
          organizationId: params[1],
          businessId: params[2],
          productId: params[3],
          barcode: params[4],
          packMultiplier: params[5],
          label: params[6],
          isPrimary: params[7],
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        };
        return { rows: [row] };
      }
      if (sql.includes('DELETE FROM public.product_barcodes')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM public.product_barcodes')) {
        return { rows: state.barcodeRows };
      }
      if (sql.includes('FROM public.product_bom_items')) {
        return { rows: state.bomRows };
      }
      if (sql.includes('FROM public.business_weighted_barcode_rules')) {
        return { rows: state.weightedRuleRows };
      }
      if (sql.includes('INSERT INTO public.suppliers')) {
        const p = params;
        const row = state.supplierInsertRow ?? {
          id: p[0],
          organizationId: p[1],
          businessId: p[2],
          name: p[3],
          supplierType: p[4],
          phone: p[5],
          email: p[6],
          gstin: p[7],
          taxStateName: p[8],
          address: p[9],
          notes: p[10],
          isActive: true,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-02T00:00:00.000Z'),
        };
        return { rows: [row] };
      }
      if (sql.includes('UPDATE public.suppliers')) {
        const rows = state.supplierUpdateRows ?? [];
        return { rows };
      }
      if (sql.includes('FROM public.suppliers')) {
        return { rows: state.supplierRows };
      }
      return { rows: [], rowCount: 1 };
    },
  );

  const db = {
    tenantTransaction: vi.fn(
      async (
        _orgId: string,
        fn: (c: { query: typeof clientQuery }) => Promise<unknown>,
      ) => fn({ query: clientQuery }),
    ),
    tenantQuery,
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new InventoryOpsService(
    db as unknown as DatabaseService,
    audit as unknown as AuditService,
  );
  return { service, db, audit, state, clientQuery, tenantQuery };
}

describe('InventoryOpsService suppliers', () => {
  it('lists suppliers with and without business scope', async () => {
    const { service, state, tenantQuery } = setup();
    state.supplierRows = [
      {
        id: 'sup-1',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ];

    const rows = await service.listSuppliers('org-1');
    expect(rows[0]).toMatchObject({
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(tenantQuery.mock.calls.at(-1)?.[2]).toEqual(['org-1']);

    await service.listSuppliers('org-1', 'biz-1');
    expect(tenantQuery.mock.calls.at(-1)?.[2]).toEqual(['org-1', 'biz-1']);
  });

  it('creates suppliers with validation and defaults', async () => {
    const { service, tenantQuery } = setup();
    const created = await service.createSupplier('org-1', {
      name: '  Acme Supplies ',
      gstin: ' 29aabcu9603r1zj ',
      email: ' SALES@ACME.COM ',
      phone: ' 123 ',
      address: '  Street ',
      notes: '  Net 30 ',
      taxStateName: '  Karnataka ',
    } as never);
    expect(created).toMatchObject({
      name: 'Acme Supplies',
      gstin: '29AABCU9603R1ZJ',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const call = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('INSERT INTO public.suppliers'),
    );
    expect(call?.[2]).toEqual([
      expect.stringMatching(/^sup-/),
      'org-1',
      null,
      'Acme Supplies',
      'goods',
      '123',
      'sales@acme.com',
      '29AABCU9603R1ZJ',
      'Karnataka',
      'Street',
      'Net 30',
    ]);

    await service.createSupplier('org-1', { name: 'Minimal' } as never);
    const minCall = tenantQuery.mock.calls
      .filter((c) => String(c[1]).includes('INSERT INTO public.suppliers'))
      .at(-1);
    expect(minCall?.[2]).toEqual(
      expect.arrayContaining([null, 'Minimal', 'goods', null, null, null]),
    );

    await expect(
      service.createSupplier('org-1', {
        name: 'Bad',
        gstin: '29AABCU9603R1ZZ',
      } as never),
    ).rejects.toThrow(BadRequestException);
  });

  it('updates every supplier field and rejects invalid or missing suppliers', async () => {
    const { service, tenantQuery, state } = setup();
    state.supplierUpdateRows = [
      {
        id: 'sup-1',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ];

    const updated = await service.updateSupplier('org-1', 'sup-1', {
      name: ' New ',
      supplierType: 'services',
      phone: '  ',
      email: ' A@B.C ',
      gstin: ' 29aabcu9603r1zj ',
      taxStateName: ' ',
      address: ' ',
      notes: ' ',
      isActive: false,
    } as never);
    expect(updated).toMatchObject({
      id: 'sup-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const call = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('UPDATE public.suppliers'),
    );
    expect(String(call?.[1])).toContain('gstin = $5');
    expect(call?.[2]).toEqual([
      'New',
      'services',
      null,
      'a@b.c',
      '29AABCU9603R1ZJ',
      null,
      null,
      null,
      false,
      'org-1',
      'sup-1',
    ]);

    await expect(
      service.updateSupplier('org-1', 'sup-1', {
        gstin: '29AABCU9603R1ZZ',
      } as never),
    ).rejects.toThrow(BadRequestException);

    state.supplierUpdateRows = [];
    await expect(
      service.updateSupplier('org-1', 'sup-404', { name: 'X' } as never),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('InventoryOpsService stock receiving', () => {
  it('lists receivings with normalized numbers and dates', async () => {
    const { service, state } = setup();
    state.receivingRows = [
      {
        id: 'rcv-1',
        totalPaise: '1500',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    const rows = await service.listReceivings('org-1', 'biz-1');
    expect(rows[0]).toMatchObject({
      totalPaise: 1500,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('rejects unknown suppliers, products, and finance accounts during receiving', async () => {
    const unknownSupplier = setup();
    await expect(
      unknownSupplier.service.createStockReceiving('org-1', 'biz-1', {
        supplierId: 'sup-404',
        items: [{ productId: 'p-1', quantityPacks: 1, unitCostPaise: 100 }],
      } as never),
    ).rejects.toThrow(NotFoundException);

    const unknownProduct = setup();
    unknownProduct.state.productLookup = [];
    await expect(
      unknownProduct.service.createStockReceiving('org-1', 'biz-1', {
        items: [{ productId: 'p-404', quantityPacks: 1, unitCostPaise: 100 }],
      } as never),
    ).rejects.toThrow(NotFoundException);

    const badAccount = setup();
    badAccount.state.financeAccountRows = [];
    await expect(
      badAccount.service.createStockReceiving('org-1', 'biz-1', {
        items: [{ productId: 'p-1', quantityPacks: 1, unitCostPaise: 100 }],
        financeAccountId: 'acc-404',
      } as never),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates a receiving with finance posting, cost update, and audit', async () => {
    const { service, state, audit, clientQuery } = setup();
    state.supplierRows = [{ name: 'Acme' }];
    state.financeCategoryRows = [{ id: 'cat-9' }];

    const result = await service.createStockReceiving(
      'org-1',
      'biz-1',
      {
        supplierId: 'sup-1',
        receivedDate: '2026-01-15',
        paymentMethod: 'CREDIT',
        financeAccountId: 'acc-1',
        referenceNumber: '  INV-1 ',
        notes: '  weekly ',
        updateProductCost: true,
        items: [
          {
            productId: 'p-1',
            quantityPacks: 2,
            packMultiplier: 10,
            unitCostPaise: 1000,
          },
        ],
      } as never,
      'user-1',
    );

    expect(result).toMatchObject({
      id: expect.stringMatching(/^rcv-/),
      totalPaise: 2000,
      items: [
        expect.objectContaining({
          productId: 'p-1',
          unitCostPaise: 1000,
          lineTotalPaise: 2000,
        }),
      ],
    });
    const fin = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO public.finance_transactions'),
    );
    expect(fin?.[1]).toEqual(
      expect.arrayContaining([
        'acc-1',
        'cat-9',
        2000,
        'UPI',
        'Acme',
        'INV-1',
        'biz-1',
        'user-1',
        'weekly',
      ]),
    );
    const costUpdate = clientQuery.mock.calls.find(
      (c) =>
        String(c[0]).includes('UPDATE public.products') &&
        String(c[0]).includes('cost_price_paise'),
    );
    expect(costUpdate?.[1]?.[1]).toBe(100);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'pos.stock_receiving.created' }),
    );

    const noSupplier = setup();
    noSupplier.state.financeCategoryRows = [];
    await noSupplier.service.createStockReceiving('org-1', 'biz-1', {
      financeAccountId: 'acc-1',
      items: [
        {
          productId: 'p-1',
          quantityPacks: 1,
          packMultiplier: 0,
          unitCostPaise: 100,
        },
      ],
      updateProductCost: true,
    } as never);
    const catInsert = noSupplier.clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO public.finance_categories'),
    );
    expect(catInsert).toBeDefined();
    const zeroMultUpdate = noSupplier.clientQuery.mock.calls.find(
      (c) =>
        String(c[0]).includes('UPDATE public.products') &&
        String(c[0]).includes('cost_price_paise'),
    );
    expect(zeroMultUpdate?.[1]?.[1]).toBe(100);
  });

  it('defaults received date and notes when omitted and skips finance without account', async () => {
    const { service, clientQuery } = setup();
    await service.createStockReceiving('org-1', 'biz-1', {
      supplierId: undefined,
      items: [{ productId: 'p-1', quantityPacks: 1, unitCostPaise: 0 }],
    } as never);
    expect(
      clientQuery.mock.calls.some((c) =>
        String(c[0]).includes('INSERT INTO public.finance_transactions'),
      ),
    ).toBe(false);
    const insert = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO public.stock_receivings'),
    );
    expect(insert?.[1]?.[5]).toBeNull();
    expect(insert?.[1]?.[10]).toBeNull();
  });
});

describe('InventoryOpsService barcode aliases and audit sessions', () => {
  it('lists, adds, rejects duplicate/invalid barcodes, and deletes aliases', async () => {
    const { service, state, tenantQuery } = setup();
    state.barcodeRows = [
      {
        id: 'pbc-1',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    const list = await service.listProductBarcodes('org-1', 'biz-1', 'p-1');
    expect(list[0].createdAt).toBe('2026-01-01T00:00:00.000Z');

    const added = await service.addProductBarcode('org-1', 'biz-1', 'p-1', {
      barcode: ' 8901 ',
    } as never);
    expect(added).toMatchObject({
      barcode: '8901',
      packMultiplier: 1,
      isPrimary: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    state.productExistsRows = [];
    await expect(
      service.addProductBarcode('org-1', 'biz-1', 'missing', {
        barcode: '123',
      } as never),
    ).rejects.toThrow(NotFoundException);
    state.productExistsRows = null;

    const duplicate = setup();
    duplicate.tenantQuery.mockImplementation(async (_o, sql) => {
      if (sql.includes('FROM public.products'))
        return { rows: [{ id: 'p-1' }] };
      if (sql.includes('INSERT INTO public.product_barcodes')) {
        throw Object.assign(new Error('dup'), { code: '23505' });
      }
      return { rows: [] };
    });
    await expect(
      duplicate.service.addProductBarcode('org-1', 'biz-1', 'p-1', {
        barcode: '8901',
      } as never),
    ).rejects.toThrow(ConflictException);

    const boom = setup();
    boom.tenantQuery.mockImplementation(async (_o, sql) => {
      if (sql.includes('FROM public.products'))
        return { rows: [{ id: 'p-1' }] };
      if (sql.includes('INSERT INTO public.product_barcodes')) {
        throw new Error('db down');
      }
      return { rows: [] };
    });
    await expect(
      boom.service.addProductBarcode('org-1', 'biz-1', 'p-1', {
        barcode: '8901',
      } as never),
    ).rejects.toThrow('db down');

    await expect(
      service.deleteProductBarcode('org-1', 'biz-1', 'pbc-1'),
    ).resolves.toEqual({ deleted: true });
    expect(
      tenantQuery.mock.calls.some((c) =>
        String(c[1]).includes('DELETE FROM public.product_barcodes'),
      ),
    ).toBe(true);
  });

  it('lists and fetches audit sessions with mapped dates and lines', async () => {
    const { service, state, tenantQuery } = setup();
    state.sessionRow = {
      id: 'aud-1',
      totalCostImpactPaise: '500',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      confirmedAt: new Date('2026-01-02T00:00:00.000Z'),
      cancelledAt: null,
    };
    state.sessionLines = [
      { id: 'aul-1', unitCostPaise: '100', costImpactPaise: '200' },
    ];

    const listed = await service.listAuditSessions('org-1', 'biz-1');
    expect(listed[0]).toMatchObject({
      totalCostImpactPaise: 500,
      createdAt: '2026-01-01T00:00:00.000Z',
      confirmedAt: '2026-01-02T00:00:00.000Z',
      cancelledAt: null,
    });

    const session = await service.getAuditSession('org-1', 'biz-1', 'aud-1');
    expect(session.lines).toEqual([
      { id: 'aul-1', unitCostPaise: 100, costImpactPaise: 200 },
    ]);

    state.sessionRow = null;
    await expect(
      service.getAuditSession('org-1', 'biz-1', 'missing'),
    ).rejects.toThrow(NotFoundException);
    expect(
      tenantQuery.mock.calls.some((c) =>
        String(c[1]).includes('FROM public.inventory_audit_lines'),
      ),
    ).toBe(true);
  });

  it('creates audit sessions with and without explicit product filters', async () => {
    const { service, state, clientQuery } = setup();
    state.auditProducts = [
      { id: 'p-1', current_stock: '10', cost_price_paise: '500' },
      { id: 'p-2', current_stock: 4, cost_price_paise: 700 },
    ];
    state.sessionRow = { id: 'aud-1', totalCostImpactPaise: '0' };

    await service.createAuditSession(
      'org-1',
      'biz-1',
      {
        notes: '  cycle ',
      } as never,
      'user-1',
    );
    const prodSql = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('SELECT id, current_stock, cost_price_paise'),
    );
    expect(String(prodSql?.[0])).not.toContain('ANY');
    expect(prodSql?.[1]).toEqual(['org-1', 'biz-1']);
    const lineInserts = clientQuery.mock.calls.filter((c) =>
      String(c[0]).includes('INSERT INTO public.inventory_audit_lines'),
    );
    expect(lineInserts).toHaveLength(2);
    expect(lineInserts[0][1]).toEqual(
      expect.arrayContaining(['org-1', 10, 500]),
    );

    await service.createAuditSession('org-1', 'biz-1', {
      productIds: ['p-1'],
    } as never);
    const filteredSql = clientQuery.mock.calls
      .filter((c) =>
        String(c[0]).includes('SELECT id, current_stock, cost_price_paise'),
      )
      .at(-1);
    expect(String(filteredSql?.[0])).toContain('ANY($3::varchar[])');
    expect(filteredSql?.[1]).toEqual(['org-1', 'biz-1', ['p-1']]);
  });

  it('upserts audit counts and rejects missing, non-draft, or unknown-product sessions', async () => {
    const { service, state, clientQuery } = setup();
    const missing = setup();
    missing.state.upsertSessionRow = [];
    await expect(
      missing.service.upsertAuditCounts('org-1', 'biz-1', 'aud-404', {
        lines: [],
      } as never),
    ).rejects.toThrow(NotFoundException);

    const confirmed = setup();
    confirmed.state.upsertSessionRow = [{ status: 'completed' }];
    await expect(
      confirmed.service.upsertAuditCounts('org-1', 'biz-1', 'aud-1', {
        lines: [],
      } as never),
    ).rejects.toThrow(ConflictException);

    state.upsertSessionRow = [{ status: 'draft' }];
    state.auditLineLookup = [
      { id: 'aul-1', expected_stock: 10, unit_cost_paise: '500' },
    ];
    state.sessionRow = { id: 'aud-19', totalCostImpactPaise: '0' };

    await service.upsertAuditCounts('org-1', 'biz-1', 'aud-1', {
      lines: [{ productId: 'p-1', countedStock: 7 }],
    } as never);
    const update = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE public.inventory_audit_lines'),
    );
    expect(update?.[1]).toEqual([7, -3, -1500, 'aul-1']);

    state.auditLineLookup = [];
    await expect(
      service.upsertAuditCounts('org-1', 'biz-1', 'aud-1', {
        lines: [{ productId: 'p-unknown', countedStock: 1 }],
      } as never),
    ).rejects.toThrow(/not in this audit session/);
  });

  it('confirms audit sessions, adjusts products, and rejects invalid states', async () => {
    const { service, state, audit, clientQuery } = setup();
    const missing = setup();
    missing.state.upsertSessionRow = [];
    await expect(
      missing.service.confirmAuditSession('org-1', 'biz-1', 'aud-404'),
    ).rejects.toThrow(NotFoundException);

    const notDraft = setup();
    notDraft.state.upsertSessionRow = [
      { status: 'completed', audit_number: 'CNT-1' },
    ];
    await expect(
      notDraft.service.confirmAuditSession('org-1', 'biz-1', 'aud-1'),
    ).rejects.toThrow(ConflictException);

    state.upsertSessionRow = [{ status: 'draft', audit_number: 'CNT-1' }];
    state.confirmLines = [
      {
        product_id: 'p-1',
        counted_stock: 7,
        variance: -3,
        unit_cost_paise: '500',
      },
    ];
    state.sessionRow = { id: 'aud-1', totalCostImpactPaise: '0' };

    await service.confirmAuditSession('org-1', 'biz-1', 'aud-1', 'user-1');

    const productUpdate = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE public.products'),
    );
    expect(productUpdate?.[1]).toEqual([7, 'org-1', 'biz-1', 'p-1']);
    const txInsert = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO public.inventory_transactions'),
    );
    expect(txInsert?.[1]).toEqual(
      expect.arrayContaining(['biz-1', 'p-1', -3, 7, 'aud-1', 500, 'user-1']),
    );
    const sessionUpdate = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE public.inventory_audit_sessions'),
    );
    expect(sessionUpdate?.[1]).toEqual(['user-1', 'aud-1']);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'pos.inventory_audit.confirmed' }),
    );
  });
});

describe('InventoryOpsService BOM and weighted barcode rules', () => {
  it('returns BOM items', async () => {
    const { service, state } = setup();
    state.bomRows = [{ id: 'bom-1', componentName: 'Milk' }];
    await expect(
      service.getProductBom('org-1', 'biz-1', 'p-parent'),
    ).resolves.toEqual([{ id: 'bom-1', componentName: 'Milk' }]);
  });

  it('validates BOM references and replaces items', async () => {
    const { service, state, clientQuery } = setup();

    await expect(
      service.setProductBom('org-1', 'biz-1', 'p-1', {
        items: [{ componentProductId: 'p-1', componentQuantity: 1 }],
      } as never),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.setProductBom('org-1', 'biz-1', 'p-1', {
        items: [
          { componentProductId: 'p-2', componentQuantity: 1 },
          { componentProductId: 'p-2', componentQuantity: 2 },
        ],
      } as never),
    ).rejects.toThrow(/Duplicate BOM/);

    state.parentRows = [];
    await expect(
      service.setProductBom('org-1', 'biz-1', 'p-404', {
        items: [],
      } as never),
    ).rejects.toThrow(NotFoundException);

    state.parentRows = null;
    state.componentRows = [{ id: 'p-2' }];
    await expect(
      service.setProductBom('org-1', 'biz-1', 'p-1', {
        items: [
          { componentProductId: 'p-2', componentQuantity: 1 },
          { componentProductId: 'p-3', componentQuantity: 2 },
        ],
      } as never),
    ).rejects.toThrow(/p-3/);

    state.componentRows = null;
    state.bomRows = [{ id: 'bom-1' }];
    await service.setProductBom('org-1', 'biz-1', 'p-1', {
      items: [{ componentProductId: 'p-2', componentQuantity: 3 }],
    } as never);
    expect(
      clientQuery.mock.calls.some((c) =>
        String(c[0]).includes('DELETE FROM public.product_bom_items'),
      ),
    ).toBe(true);

    await service.setProductBom('org-1', 'biz-1', 'p-1', {
      items: [],
    } as never);
    expect(
      clientQuery.mock.calls.some(
        (c) =>
          String(c[0]).includes('SELECT id FROM public.products') &&
          String(c[0]).includes('ANY'),
      ),
    ).toBe(true);
  });

  it('returns the default weighted barcode rule or persisted one', async () => {
    const { service, state } = setup();
    await expect(
      service.getWeightedBarcodeRule('org-1', 'biz-1'),
    ).resolves.toEqual({
      organizationId: 'org-1',
      businessId: 'biz-1',
      enabled: false,
      prefix: '21',
      mode: 'weight_grams',
      itemCodeDigits: 5,
      valueDigits: 5,
    });

    state.weightedRuleRows = [
      {
        organizationId: 'org-1',
        businessId: 'biz-1',
        enabled: true,
        prefix: '22',
        mode: 'price_paise',
        itemCodeDigits: 6,
        valueDigits: 4,
      },
    ];
    const updated = await service.upsertWeightedBarcodeRule('org-1', 'biz-1', {
      enabled: true,
      prefix: '22',
      mode: 'price_paise',
      itemCodeDigits: 6,
      valueDigits: 4,
    } as never);
    expect(updated.prefix).toBe('22');
  });
});

describe('InventoryOpsService stock transfers', () => {
  const source = {
    id: 'p-src',
    sku: 'SKU-1',
    barcode: '8901',
    name: 'Rice',
    category: 'grocery',
    cost_price_paise: 100,
    selling_price_paise: 150,
    mrp_paise: 180,
    gst_rate_bps: 500,
    tax_inclusive: true,
    hsn_sac_code: '1006',
    unit: 'kg',
    current_stock: 10,
  };

  it('validates business, source, quantity, and explicit target product', async () => {
    const { service, state } = setup();
    await expect(
      service.transferStock('org-1', {
        sourceBusinessId: 'biz-1',
        targetBusinessId: 'biz-1',
        sourceProductId: 'p-src',
        quantity: 1,
      } as never),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.transferStock('org-1', {
        sourceBusinessId: 'biz-1',
        targetBusinessId: 'biz-2',
        sourceProductId: 'p-src',
        quantity: 1,
      } as never),
    ).rejects.toThrow(/Source product not found/);

    state.transferSourceRow = source;
    await expect(
      service.transferStock('org-1', {
        sourceBusinessId: 'biz-1',
        targetBusinessId: 'biz-2',
        sourceProductId: 'p-src',
        quantity: 11,
      } as never),
    ).rejects.toThrow(ConflictException);

    state.productLookup = [];
    await expect(
      service.transferStock('org-1', {
        sourceBusinessId: 'biz-1',
        targetBusinessId: 'biz-2',
        sourceProductId: 'p-src',
        targetProductId: 'p-missing',
        quantity: 1,
      } as never),
    ).rejects.toThrow(/Target product not found/);
  });

  it('transfers to an existing target product found by id', async () => {
    const { service, state, audit, clientQuery } = setup();
    state.transferSourceRow = source;
    state.productLookup = [{ id: 'p-tgt', current_stock: '5' }];

    const result = await service.transferStock(
      'org-1',
      {
        sourceBusinessId: 'biz-1',
        targetBusinessId: 'biz-2',
        sourceProductId: 'p-src',
        targetProductId: 'p-tgt',
        quantity: 4,
        notes: '  move ',
      } as never,
      'user-1',
    );

    expect(result).toMatchObject({
      sourceBalanceAfter: 6,
      targetProductId: 'p-tgt',
      targetBalanceAfter: 9,
    });
    expect(result.transferRef).toMatch(/^TRF-/);
    const ledger = clientQuery.mock.calls.filter((c) =>
      String(c[0]).includes('INSERT INTO public.inventory_transactions'),
    );
    expect(ledger).toHaveLength(2);
    expect(ledger[0][1]).toEqual(
      expect.arrayContaining(['biz-1', 'p-src', -4, 6, 'move', 'user-1']),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'pos.stock_transfer.completed' }),
    );
  });

  it('transfers to an existing target found by SKU or creates a new product', async () => {
    const bySku = setup();
    bySku.state.transferSourceRow = source;
    bySku.state.transferTargetBySku = [{ id: 'p-sku', current_stock: 2 }];
    const skuResult = await bySku.service.transferStock('org-1', {
      sourceBusinessId: 'biz-1',
      targetBusinessId: 'biz-2',
      sourceProductId: 'p-src',
      quantity: 3,
    } as never);
    expect(skuResult).toMatchObject({
      sourceBalanceAfter: 7,
      targetProductId: 'p-sku',
      targetBalanceAfter: 5,
    });
    expect(
      bySku.clientQuery.mock.calls.some((c) =>
        String(c[0]).includes('INSERT INTO public.products'),
      ),
    ).toBe(false);

    const autoCreate = setup();
    autoCreate.state.transferSourceRow = source;
    const createdResult = await autoCreate.service.transferStock('org-1', {
      sourceBusinessId: 'biz-1',
      targetBusinessId: 'biz-2',
      sourceProductId: 'p-src',
      quantity: 3,
    } as never);
    expect(createdResult).toMatchObject({
      sourceBalanceAfter: 7,
      targetBalanceAfter: 3,
    });
    expect(createdResult.targetProductId).toMatch(/^prod-/);
    const insert = autoCreate.clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO public.products'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining([
        'org-1',
        'biz-2',
        'Rice',
        'SKU-1',
        '8901',
        'grocery',
      ]),
    );
  });
});
