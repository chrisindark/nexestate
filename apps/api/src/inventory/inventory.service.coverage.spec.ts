import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { CacheService } from '../cache/cache.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import type { PosCashiersService } from '../pos/pos-cashiers.service.js';
import { InventoryService } from './inventory.service.js';

function productRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'prod-1',
    business_id: 'biz-1',
    organization_id: 'org-1',
    name: 'Rice',
    sku: 'SKU-1',
    barcode: '8901030700019',
    barcode_kind: 'gtin',
    category: 'grocery',
    cost_price_paise: 100,
    mrp_paise: 120,
    selling_price_paise: 150,
    gst_rate_bps: 500,
    tax_inclusive: true,
    hsn_sac_code: '1006',
    brand: 'Brand',
    pack_size: '1kg',
    current_stock: 10,
    low_stock_threshold: 5,
    unit: 'kg',
    is_active: true,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    updated_at: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

interface State {
  tenantQuery?: (sql: string, params: unknown[]) => unknown;
  clientQuery?: (sql: string, params: unknown[]) => unknown;
  products: Record<string, unknown>[];
  lowStockProducts: Record<string, unknown>[];
  productByIdRows: Record<string, unknown>[];
  productByBarcodeRows: Record<string, unknown>[];
  scanProductRows: Record<string, unknown>[];
  aliasRows: Record<string, unknown>[];
  ruleRows: Record<string, unknown>[];
  weightedProductRows: Record<string, unknown>[];
  barcodeRefRows: Record<string, unknown>[];
  transactions: Record<string, unknown>[];
  count: number;
  businessRows: Record<string, unknown>[] | null;
  duplicateBarcodeRows: Record<string, unknown>[];
  allocRows: Record<string, unknown>[];
  insertedProductRow: Record<string, unknown> | null;
  updateProductRow: Record<string, unknown> | null;
  copyBizRows: Record<string, unknown>[];
  copySourceRows: Record<string, unknown>[];
  copyTargetRows: Record<string, unknown>[];
  genExistingRows: Record<string, unknown>[];
  genUpdatedRows: Record<string, unknown>[];
  adjustProductRows: Record<string, unknown>[];
  adjustInsertRow: Record<string, unknown> | null;
  cashier: Record<string, unknown> | null;
}

function setup(cache?: CacheService) {
  const state: State = {
    products: [],
    lowStockProducts: [],
    productByIdRows: [productRow()],
    productByBarcodeRows: [productRow()],
    scanProductRows: [productRow()],
    aliasRows: [],
    ruleRows: [],
    weightedProductRows: [],
    barcodeRefRows: [],
    transactions: [],
    count: 0,
    businessRows: null,
    duplicateBarcodeRows: [],
    allocRows: [],
    insertedProductRow: null,
    updateProductRow: null,
    copyBizRows: [],
    copySourceRows: [],
    copyTargetRows: [],
    genExistingRows: [productRow({ barcode: null, barcode_kind: null })],
    genUpdatedRows: [
      productRow({ barcode: '2001234567890', barcode_kind: 'custom' }),
    ],
    adjustProductRows: [productRow()],
    adjustInsertRow: null,
    cashier: null,
  };

  const clientQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (state.clientQuery) {
      const r = state.clientQuery(sql, params);
      if (r !== undefined) return r;
    }
    if (sql.includes('SELECT id FROM businesses')) {
      const rows = state.businessRows ?? [{ id: 'biz-1' }];
      return { rows };
    }
    if (
      (sql.includes('SELECT name FROM products') ||
        sql.includes('SELECT id, name FROM products')) &&
      sql.includes('barcode = $3')
    ) {
      return { rows: state.duplicateBarcodeRows };
    }
    if (sql.includes('SELECT 1 FROM public.products')) {
      return { rows: state.allocRows };
    }
    if (sql.includes('INSERT INTO products')) {
      if (state.insertedProductRow) return { rows: [state.insertedProductRow] };
      const p = params;
      if (sql.includes('current_stock, low_stock_threshold')) {
        return {
          rows: [
            productRow({
              id: p[0],
              business_id: p[1],
              organization_id: p[2],
              name: p[3],
              sku: p[4],
              barcode: p[5],
              barcode_kind: p[6],
              category: p[7],
              cost_price_paise: p[8],
              mrp_paise: p[9],
              selling_price_paise: p[10],
              gst_rate_bps: p[11],
              tax_inclusive: p[12],
              hsn_sac_code: p[13],
              brand: p[14],
              pack_size: p[15],
              current_stock: p[16],
              low_stock_threshold: p[17],
              unit: p[18],
              is_active: p[19] ?? true,
              created_at: p[20] ?? new Date(),
              updated_at: p[21] ?? new Date(),
            }),
          ],
        };
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE products') && sql.includes('SET name = $2')) {
      const rows = state.updateProductRow
        ? [
            {
              ...state.updateProductRow,
              sku: params[2],
              barcode: params[3],
              barcode_kind: params[4],
            },
          ]
        : [productRow()];
      return { rows };
    }
    if (sql.includes('UPDATE products') && sql.includes('SET barcode = $2')) {
      return { rows: state.genUpdatedRows };
    }
    if (
      sql.includes('UPDATE products') &&
      sql.includes('SET current_stock = $1, updated_at = $2')
    ) {
      const p = params;
      return {
        rows: [
          productRow({
            id: p[3],
            current_stock: p[0],
            updated_at: p[1],
          }),
        ],
      };
    }
    if (sql.includes('SELECT id, name FROM businesses')) {
      return { rows: state.copyBizRows };
    }
    if (
      sql.includes('FROM products') &&
      sql.includes('AND id = ANY($3::text[]) AND is_active = TRUE')
    ) {
      return { rows: state.copySourceRows };
    }
    if (
      sql.includes('SELECT id, sku, barcode') &&
      sql.includes('FROM products')
    ) {
      return { rows: state.copyTargetRows };
    }
    if (sql.includes('UPDATE products') && sql.includes('SET name = $3')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO inventory_transactions')) {
      if (sql.includes('RETURNING id, business_id')) {
        if (state.adjustInsertRow) return { rows: [state.adjustInsertRow] };
        const p = params;
        return {
          rows: [
            {
              id: p[0],
              business_id: p[1],
              product_id: p[2],
              type: p[3],
              quantity: p[4],
              balance_after: p[5],
              reference_id: p[6],
              supplier_name: p[7],
              unit_cost_paise: p[8],
              reason_code: p[9],
              notes: p[10],
              created_at: p[11],
            },
          ],
        };
      }
      return { rows: [], rowCount: 1 };
    }
    if (
      sql.includes('SELECT') &&
      sql.includes('FROM products') &&
      sql.includes('FOR UPDATE') &&
      sql.includes('business_id = $3')
    ) {
      return { rows: state.adjustProductRows };
    }
    if (
      sql.includes('FROM products') &&
      sql.includes('id = $2 AND is_active = TRUE') &&
      sql.includes('FOR UPDATE')
    ) {
      return { rows: state.genExistingRows };
    }
    return { rows: [], rowCount: 1 };
  });

  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, params: unknown[] = []) => {
      if (state.tenantQuery) {
        const r = state.tenantQuery(sql, params);
        if (r !== undefined) return r;
      }
      if (sql.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: state.count }] };
      }
      if (sql.includes('FROM barcode_reference')) {
        if (sql.includes('ORDER BY barcode ASC')) {
          return { rows: state.barcodeRefRows };
        }
        return { rows: state.barcodeRefRows };
      }
      if (sql.includes('FROM public.product_barcodes pb')) {
        return { rows: state.aliasRows };
      }
      if (sql.includes('FROM products')) {
        if (sql.includes('current_stock <= low_stock_threshold')) {
          return { rows: state.lowStockProducts };
        }
        if (sql.includes('ORDER BY created_at DESC, id')) {
          return { rows: state.products };
        }
        if (sql.includes('(sku = $3 OR barcode = $3)')) {
          return { rows: state.weightedProductRows };
        }
        if (
          sql.includes('barcode = $3 AND is_active = TRUE') &&
          sql.includes('LIMIT 1')
        ) {
          return { rows: state.scanProductRows };
        }
        if (sql.includes('barcode = $3 AND is_active = TRUE')) {
          return { rows: state.productByBarcodeRows };
        }
        if (sql.includes('WHERE organization_id = $1 AND id = $2')) {
          return { rows: state.productByIdRows };
        }
      }
      if (sql.includes('FROM public.business_weighted_barcode_rules')) {
        return { rows: state.ruleRows };
      }
      if (sql.includes('FROM inventory_transactions it')) {
        return { rows: state.transactions };
      }
      return { rows: [] };
    },
  );

  const db = {
    tenantQuery,
    tenantTransaction: vi.fn(
      async (
        _orgId: string,
        fn: (c: { query: typeof clientQuery }) => Promise<unknown>,
      ) => fn({ query: clientQuery }),
    ),
  };
  const funnel = { recordMilestone: vi.fn(async () => undefined) };
  const cashiers = {
    resolveOptionalCashierInTx: vi.fn(async () => ({
      cashier: state.cashier,
      settings: {
        businessId: 'biz-1',
        requireCashierPin: false,
        cashierDiscountLimitBps: 1000,
      },
    })),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new InventoryService(
    db as unknown as DatabaseService,
    funnel as unknown as FunnelService,
    cashiers as unknown as PosCashiersService,
    audit as unknown as AuditService,
    cache,
  );
  return {
    service,
    db,
    funnel,
    cashiers,
    audit,
    state,
    clientQuery,
    tenantQuery,
  };
}

describe('InventoryService products and barcode references', () => {
  it('returns the CSV template and maps filtered product lists', async () => {
    const { service, state, tenantQuery } = setup();
    expect(service.getImportTemplateCsv()).toContain('name,sku,barcode');
    state.products = [productRow()];

    const all = await service.getProducts('org-1', 'biz-1', {
      search: 'rice',
      category: 'Grocery',
      barcode: '890',
    } as never);
    expect(all[0]).toMatchObject({
      id: 'prod-1',
      costPricePaise: 100,
      mrpPaise: 120,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const call = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('LOWER(category) = $3'),
    );
    expect(call?.[2]).toEqual([
      'org-1',
      'biz-1',
      'grocery',
      '890',
      '%rice%',
      '%rice%',
      '%rice%',
      '%rice%',
      '%rice%',
      '%rice%',
    ]);

    await service.getProducts('org-1', 'biz-1');
    const plain = tenantQuery.mock.calls.at(-1);
    expect(String(plain?.[1])).not.toContain('LOWER(category)');
  });

  it('maps optional product fields and reports missing products', async () => {
    const { service, state } = setup();
    state.productByIdRows = [
      productRow({
        barcode: null,
        barcode_kind: null,
        mrp_paise: null,
        hsn_sac_code: null,
        brand: null,
        pack_size: null,
        gst_rate_bps: null,
        tax_inclusive: null,
      }),
    ];
    const product = await service.getProductById('org-1', 'prod-1');
    expect(product).toMatchObject({
      barcode: undefined,
      barcodeKind: null,
      mrpPaise: null,
      gstRateBps: 0,
      taxInclusive: true,
      hsnSacCode: null,
      brand: null,
      packSize: null,
    });

    state.productByIdRows = [];
    await expect(service.getProductById('org-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );

    state.productByBarcodeRows = [];
    await expect(
      service.getProductByBarcode('org-1', 'biz-1', '000'),
    ).rejects.toThrow(NotFoundException);
  });

  it('reads barcode reference stats and entries', async () => {
    const { service, state } = setup();
    state.count = 12;
    await expect(service.getBarcodeReferenceStats('org-1')).resolves.toEqual({
      count: 12,
    });

    state.barcodeRefRows = [
      {
        barcode: '8901',
        name: 'Salt',
        brand: null,
        pack_size: null,
        category: null,
        source: 'openfoodfacts',
        updated_at: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    const found = await service.getBarcodeReference('org-1', ' 8901 ');
    expect(found).toMatchObject({
      barcode: '8901',
      brand: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    state.barcodeRefRows = [];
    await expect(service.getBarcodeReference('org-1', 'x')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('syncs barcode references with defaults, cursor, and empty watermark fallback', async () => {
    const { service, tenantQuery } = setup();
    const empty = await service.syncBarcodeReference('org-1');
    expect(empty.items).toEqual([]);
    expect(empty.nextCursor).toBeNull();
    expect(empty.syncedAt).toMatch(/^\d{4}-/);
    const call = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('FROM barcode_reference'),
    );
    expect(String(call?.[1])).not.toContain('WHERE');
    expect(call?.[2]).toEqual([2001]);

    const { service: svc2, state: state2 } = setup();
    state2.barcodeRefRows = [
      {
        barcode: '8901',
        name: 'Salt',
        brand: 'Tata',
        pack_size: '1kg',
        category: 'Staples',
        source: 'ofd',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
      {
        barcode: '8902',
        name: 'Sugar',
        brand: null,
        pack_size: null,
        category: null,
        source: 'ofd',
        updated_at: new Date('2026-01-03T00:00:00.000Z'),
      },
    ];
    const page = await svc2.syncBarcodeReference('org-1', {
      updatedAfter: ' 2026-01-01T00:00:00.000Z ',
      cursor: ' 8900 ',
      limit: 1,
    });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBe('8901');
    expect(page.syncedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(page.totalCount).toBe(0);
  });
});

describe('InventoryService.scanBarcode', () => {
  it('requires a barcode and returns matching inventory products', async () => {
    const { service } = setup();
    await expect(service.scanBarcode('org-1', 'biz-1', '   ')).rejects.toThrow(
      BadRequestException,
    );

    const found = await service.scanBarcode('org-1', 'biz-1', ' 8901 ');
    expect(found).toMatchObject({
      status: 'found_in_inventory',
      packMultiplier: 1,
      product: { id: 'prod-1' },
    });
  });

  it('returns alias matches with pack multiplier and reference fallbacks', async () => {
    const { service, state } = setup();
    state.scanProductRows = [];
    state.aliasRows = [
      { ...productRow({ id: 'prod-alias' }), pack_multiplier: '6' },
    ];
    const alias = await service.scanBarcode('org-1', 'biz-1', '8901');
    expect(alias).toMatchObject({
      status: 'found_in_inventory',
      packMultiplier: 6,
      product: { id: 'prod-alias' },
    });

    const noMult = setup();
    noMult.state.scanProductRows = [];
    noMult.state.aliasRows = [{ ...productRow(), pack_multiplier: null }];
    const aliasDefault = await noMult.service.scanBarcode(
      'org-1',
      'biz-1',
      '8901',
    );
    expect(aliasDefault).toMatchObject({ packMultiplier: 1 });
  });

  it('resolves weighted barcodes when the rule is enabled', async () => {
    const { service, state } = setup();
    state.scanProductRows = [];
    state.ruleRows = [
      {
        enabled: true,
        prefix: '21',
        mode: 'weight_grams',
        item_code_digits: 5,
        value_digits: 5,
      },
    ];
    state.weightedProductRows = [
      productRow({ id: 'prod-weight', sku: '12345' }),
    ];
    // 21 (prefix) + 12345 (item) + 01234 (1234g) + check digit 6
    const weightedCode = `2112345012346`;
    const weighted = await service.scanBarcode('org-1', 'biz-1', weightedCode);
    expect(weighted).toMatchObject({
      status: 'found_in_inventory',
      product: { id: 'prod-weight' },
      packMultiplier: 1,
    });
    expect((weighted as { weightedScan?: unknown }).weightedScan).toBeDefined();

    const noMatch = setup();
    noMatch.state.scanProductRows = [];
    noMatch.state.ruleRows = state.ruleRows;
    noMatch.state.barcodeRefRows = [];
    const notFound = await noMatch.service.scanBarcode(
      'org-1',
      'biz-1',
      weightedCode,
    );
    expect(notFound).toEqual({ status: 'not_found', barcode: weightedCode });

    const disabled = setup();
    disabled.state.scanProductRows = [];
    disabled.state.ruleRows = [{ ...state.ruleRows[0], enabled: false }];
    disabled.state.barcodeRefRows = [];
    await expect(
      disabled.service.scanBarcode('org-1', 'biz-1', weightedCode),
    ).resolves.toEqual({ status: 'not_found', barcode: weightedCode });

    const badWeightedFormat = setup();
    badWeightedFormat.state.scanProductRows = [];
    badWeightedFormat.state.ruleRows = state.ruleRows;
    badWeightedFormat.state.barcodeRefRows = [];
    await expect(
      badWeightedFormat.service.scanBarcode('org-1', 'biz-1', '21bad'),
    ).resolves.toEqual({ status: 'not_found', barcode: '21bad' });
  });

  it('falls back to the reference catalog and not_found', async () => {
    const { service, state } = setup();
    state.scanProductRows = [];
    state.ruleRows = [];
    state.barcodeRefRows = [
      {
        barcode: '8901',
        name: 'Salt',
        brand: null,
        pack_size: null,
        category: null,
        source: 'ofd',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ];
    const ref = await service.scanBarcode('org-1', 'biz-1', '8901');
    expect(ref).toMatchObject({
      status: 'found_in_reference',
      reference: { barcode: '8901', name: 'Salt' },
    });

    state.barcodeRefRows = [];
    await expect(
      service.scanBarcode('org-1', 'biz-1', '8901'),
    ).resolves.toEqual({ status: 'not_found', barcode: '8901' });
  });
});

describe('InventoryService.createProduct and updateProduct', () => {
  const baseDto = {
    name: ' Rice ',
    sku: ' sku 1 ',
    barcode: ' 8901030700019 ',
    category: ' grocery ',
    costPricePaise: 100,
    sellingPricePaise: 150,
    currentStock: 5,
    unit: ' kg ',
  };

  it('validates barcode kinds, SKU, and business existence', async () => {
    const { service } = setup();
    await expect(
      service.createProduct('org-1', 'biz-1', {
        ...baseDto,
        barcode: '   ',
        barcodeKind: 'custom',
      } as never),
    ).rejects.toThrow(/Choose a barcode/);

    await expect(
      service.createProduct('org-1', 'biz-1', {
        ...baseDto,
        barcode: '1234567890123',
        barcodeKind: 'gtin',
      } as never),
    ).rejects.toThrow(/not a valid GTIN/);

    await expect(
      service.createProduct('org-1', 'biz-1', {
        ...baseDto,
        sku: '   ',
      } as never),
    ).rejects.toThrow(/SKU code is required/);

    const missingBiz = setup();
    missingBiz.state.businessRows = [];
    await expect(
      missingBiz.service.createProduct('org-1', 'biz-1', baseDto as never),
    ).rejects.toThrow(NotFoundException);

    const duplicate = setup();
    duplicate.state.duplicateBarcodeRows = [{ name: 'Existing Rice' }];
    await expect(
      duplicate.service.createProduct('org-1', 'biz-1', baseDto as never),
    ).rejects.toThrow(/already exists: Existing Rice/);
  });

  it('creates a product with an explicit barcode and records the milestone', async () => {
    const { service, funnel } = setup();
    const created = await service.createProduct('org-1', 'biz-1', {
      ...baseDto,
      hsnSacCode: ' 1006 ',
      brand: ' Brand ',
      packSize: ' 1kg ',
      mrpPaise: 200,
      gstRateBps: 500,
      taxInclusive: false,
      lowStockThreshold: 3,
      isActive: false,
    } as never);
    expect(created).toMatchObject({
      sku: 'SKU-1',
      barcode: '8901030700019',
      barcodeKind: 'gtin',
      hsnSacCode: '1006',
      brand: 'Brand',
      packSize: '1kg',
      mrpPaise: 200,
      lowStockThreshold: 3,
      isActive: false,
    });
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'first_pos_product_created',
      expect.objectContaining({ metadata: expect.any(Object) }),
    );

    const minimal = setup();
    const min = await minimal.service.createProduct('org-1', 'biz-1', {
      name: 'Min',
      sku: 'MIN',
      category: 'misc',
      costPricePaise: 0,
      sellingPricePaise: 0,
      currentStock: 0,
      unit: 'pc',
      barcode: '   ',
    } as never);
    expect(min).toMatchObject({
      barcodeKind: 'custom',
      mrpPaise: null,
      lowStockThreshold: 10,
      isActive: true,
    });
  });

  it('allocates an internal barcode and maps duplicate SKU errors', async () => {
    const { service, clientQuery } = setup();
    await service.createProduct('org-1', 'biz-1', {
      ...baseDto,
      barcode: undefined,
    } as never);
    expect(
      clientQuery.mock.calls.some((c) =>
        String(c[0]).includes('SELECT 1 FROM public.products'),
      ),
    ).toBe(true);

    const dup = setup();
    dup.state.clientQuery = (sql) => {
      if (sql.includes('INSERT INTO products')) {
        throw Object.assign(new Error('dup'), { code: '23505' });
      }
      return undefined;
    };
    await expect(
      dup.service.createProduct('org-1', 'biz-1', baseDto as never),
    ).rejects.toThrow(/already exists for this business/);

    const boom = setup();
    boom.state.clientQuery = (sql) => {
      if (sql.includes('INSERT INTO products')) {
        throw new Error('insert failed');
      }
      return undefined;
    };
    await expect(
      boom.service.createProduct('org-1', 'biz-1', baseDto as never),
    ).rejects.toThrow('insert failed');

    const exhausted = setup();
    exhausted.state.allocRows = [{ '?column?': 1 }];
    await expect(
      exhausted.service.createProduct('org-1', 'biz-1', {
        ...baseDto,
        barcode: undefined,
      } as never),
    ).rejects.toThrow(/Could not allocate a unique internal barcode/);
  });

  it('updates products across barcode-kind branches', async () => {
    const noSku = setup();
    await expect(
      noSku.service.updateProduct('org-1', 'prod-1', { sku: '  ' } as never),
    ).rejects.toThrow(/SKU code cannot be empty/);

    const { service, clientQuery, state } = setup();
    state.updateProductRow = productRow({
      barcode: '8901030700019',
      barcode_kind: 'gtin',
      brand: 'NewBrand',
    });
    const updated = await service.updateProduct('org-1', 'prod-1', {
      name: ' New Rice ',
      sku: ' sku 2 ',
      barcode: ' 8901030700019 ',
      category: ' food ',
      costPricePaise: 200,
      mrpPaise: 300,
      sellingPricePaise: 350,
      gstRateBps: 1200,
      taxInclusive: false,
      hsnSacCode: ' 1006 ',
      brand: ' NewBrand ',
      packSize: ' 2kg ',
      lowStockThreshold: 8,
      unit: ' bag ',
      isActive: false,
    } as never);
    expect(updated).toMatchObject({
      sku: 'SKU-2',
      brand: 'NewBrand',
    });
    const update = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE products'),
    );
    expect(update?.[1]?.slice(0, 6)).toEqual([
      'org-1',
      'New Rice',
      'SKU-2',
      '8901030700019',
      'gtin',
      'food',
    ]);

    // barcode kind explicit, barcode removed -> null, changed -> auto-detect,
    // unchanged legacy -> auto-detect
    const explicitKind = setup();
    await explicitKind.service.updateProduct('org-1', 'prod-1', {
      barcodeKind: 'custom',
    } as never);
    expect(
      explicitKind.clientQuery.mock.calls.find((c) =>
        String(c[0]).includes('UPDATE products'),
      )?.[1]?.[4],
    ).toBe('custom');

    const removed = setup();
    await removed.service.updateProduct('org-1', 'prod-1', {
      barcode: '   ',
    } as never);
    expect(
      removed.clientQuery.mock.calls.find((c) =>
        String(c[0]).includes('UPDATE products'),
      )?.[1]?.[4],
    ).toBeNull();

    const changed = setup();
    await changed.service.updateProduct('org-1', 'prod-1', {
      barcode: '8901030700026',
    } as never);
    const changedCall = changed.clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE products'),
    );
    expect(clientQuery).toBeDefined();
    expect(changedCall?.[1]?.[3]).toBe('8901030700026');
    expect(
      changed.clientQuery.mock.calls.some((c) =>
        String(c[0]).includes('SELECT id, name FROM products'),
      ),
    ).toBe(true);

    const duplicate = setup();
    duplicate.state.duplicateBarcodeRows = [{ id: 'prod-2', name: 'Other' }];
    await expect(
      duplicate.service.updateProduct('org-1', 'prod-1', {
        barcode: '8901030700026',
      } as never),
    ).rejects.toThrow(/already exists: Other/);

    const unchangedNoKind = setup();
    unchangedNoKind.state.productByIdRows = [
      productRow({ barcode: '8901030700019', barcode_kind: null }),
    ];
    await unchangedNoKind.service.updateProduct('org-1', 'prod-1', {
      name: 'X',
    } as never);
    expect(
      unchangedNoKind.clientQuery.mock.calls.find((c) =>
        String(c[0]).includes('UPDATE products'),
      )?.[1]?.[4],
    ).toBe('gtin');

    const unique = setup();
    unique.state.clientQuery = (sql) => {
      if (sql.includes('UPDATE products')) {
        throw Object.assign(new Error('dup'), { code: '23505' });
      }
      return undefined;
    };
    await expect(
      unique.service.updateProduct('org-1', 'prod-1', { sku: 'DUP' } as never),
    ).rejects.toThrow(/already exists for this business/);
  });
});

describe('InventoryService.generateProductBarcode', () => {
  it('returns existing barcode or assigns a new internal one', async () => {
    const missing = setup();
    missing.state.genExistingRows = [];
    await expect(
      missing.service.generateProductBarcode('org-1', 'missing'),
    ).rejects.toThrow(NotFoundException);

    const existing = setup();
    existing.state.genExistingRows = [productRow()];
    const kept = await existing.service.generateProductBarcode(
      'org-1',
      'prod-1',
    );
    expect(kept.barcode).toBe('8901030700019');

    const { service } = setup();
    const assigned = await service.generateProductBarcode('org-1', 'prod-1');
    expect(assigned).toMatchObject({
      barcode: '2001234567890',
      barcodeKind: 'custom',
    });

    const vanished = setup();
    vanished.state.genUpdatedRows = [];
    await expect(
      vanished.service.generateProductBarcode('org-1', 'prod-1'),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('InventoryService.adjustStock, transactions, and low stock', () => {
  it('adjusts stock with clamping, audit metadata, and optional fields', async () => {
    const { service, state, audit } = setup();
    state.adjustProductRows = [productRow({ current_stock: 2 })];
    const res = await service.adjustStock(
      'org-1',
      'biz-1',
      {
        productId: 'prod-1',
        type: 'ADJUSTMENT',
        quantityDelta: -5,
        referenceId: '  REF ',
        supplierName: '  Sup ',
        unitCostPaise: 123,
        reasonCode: 'damage',
        notes: '  broken ',
      } as never,
      {
        user: {
          userId: 'u-1',
          organizationId: 'org-1',
          email: null,
          fullName: null,
          role: 'staff',
          memberRole: 'owner',
        },
      },
    );

    expect(res.product.currentStock).toBe(0);
    expect(res.transaction).toMatchObject({
      quantity: -5,
      balanceAfter: 0,
      referenceId: 'REF',
      supplierName: 'Sup',
      unitCostPaise: 123,
      notes: 'broken',
      productName: 'Rice',
      unit: 'kg',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'pos.stock.adjusted',
        metadata: expect.objectContaining({
          businessId: 'biz-1',
          quantityDelta: -5,
          cashierId: null,
          cashierName: null,
        }),
      }),
    );

    const plain = setup();
    await plain.service.adjustStock('org-1', 'biz-1', {
      productId: 'prod-1',
      type: 'ADJUSTMENT',
      quantityDelta: 3,
    } as never);
    const insert = plain.clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO inventory_transactions'),
    );
    expect(insert?.[1]?.slice(6, 11)).toEqual([null, null, null, null, null]);

    const masked = setup();
    masked.state.cashier = {
      cashierId: 'cash-1',
      displayName: 'Ravi',
      hideCostProfit: true,
    };
    const maskedRes = await masked.service.adjustStock('org-1', 'biz-1', {
      productId: 'prod-1',
      type: 'ADJUSTMENT',
      quantityDelta: 1,
    } as never);
    expect(maskedRes.product).toMatchObject({
      costPricePaise: 0,
      costHidden: true,
    });
    expect(maskedRes.transaction).toMatchObject({
      unitCostPaise: null,
      costHidden: true,
    });
  });

  it('rejects stock adjustments for missing products', async () => {
    const { service, state } = setup();
    state.adjustProductRows = [];
    await expect(
      service.adjustStock('org-1', 'biz-1', {
        productId: 'missing',
        type: 'ADJUSTMENT',
        quantityDelta: 1,
      } as never),
    ).rejects.toThrow(NotFoundException);
  });

  it('lists transactions applying filters and clamps limits', async () => {
    const { service, state, tenantQuery } = setup();
    state.transactions = [
      {
        id: 'tx-1',
        business_id: 'biz-1',
        product_id: 'prod-1',
        product_name: 'Rice',
        product_unit: 'kg',
        type: 'STOCK_IN',
        quantity: '5',
        balance_after: '15',
        reference_id: null,
        supplier_name: null,
        unit_cost_paise: null,
        notes: null,
        created_at: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    const all = await service.getTransactions('org-1', 'biz-1');
    expect(all[0]).toMatchObject({
      id: 'tx-1',
      quantity: 5,
      balanceAfter: 15,
      unitCostPaise: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(tenantQuery.mock.calls.at(-1)?.[2]).toEqual(['org-1', 'biz-1', 100]);

    await service.getTransactions('org-1', 'biz-1', {
      type: 'ADJUSTMENT',
      productId: 'prod-1',
      limit: 9999,
    });
    const filtered = tenantQuery.mock.calls.at(-1);
    expect(filtered?.[2]).toEqual([
      'org-1',
      'biz-1',
      'ADJUSTMENT',
      'prod-1',
      500,
    ]);
    expect(String(filtered?.[1])).toContain('it.type = $3');
    expect(String(filtered?.[1])).toContain('it.product_id = $4');

    await service.getTransactions('org-1', 'biz-1', { limit: 0 });
    expect(tenantQuery.mock.calls.at(-1)?.[2]).toEqual(['org-1', 'biz-1', 1]);
  });

  it('loads low stock products with mapping', async () => {
    const { service, state } = setup();
    state.lowStockProducts = [productRow({ current_stock: 1 })];
    const rows = await service.getLowStockProducts('org-1', 'biz-1');
    expect(rows[0]).toMatchObject({ id: 'prod-1', currentStock: 1 });
  });
});

describe('InventoryService.copyProducts', () => {
  it('validates target business and product selection', async () => {
    const { service } = setup();
    await expect(
      service.copyProducts('org-1', 'biz-1', {
        targetBusinessId: '  ',
        productIds: ['p-1'],
      } as never),
    ).rejects.toThrow(/Target business is required/);

    await expect(
      service.copyProducts('org-1', 'biz-1', {
        targetBusinessId: 'biz-1',
        productIds: ['p-1'],
      } as never),
    ).rejects.toThrow(/must be different/);

    await expect(
      service.copyProducts('org-1', 'biz-1', {
        targetBusinessId: 'biz-2',
        productIds: ['  '],
      } as never),
    ).rejects.toThrow(/at least one product/);
  });

  it('rejects missing source or target businesses and reports missing products', async () => {
    const noSource = setup();
    noSource.state.copyBizRows = [{ id: 'biz-2', name: 'Target' }];
    await expect(
      noSource.service.copyProducts('org-1', 'biz-1', {
        targetBusinessId: 'biz-2',
        productIds: ['p-1'],
      } as never),
    ).rejects.toThrow(/Source business/);

    const noTarget = setup();
    noTarget.state.copyBizRows = [{ id: 'biz-1', name: 'Source' }];
    await expect(
      noTarget.service.copyProducts('org-1', 'biz-1', {
        targetBusinessId: 'biz-2',
        productIds: ['p-1'],
      } as never),
    ).rejects.toThrow(/Target business/);

    const missingProduct = setup();
    missingProduct.state.copyBizRows = [
      { id: 'biz-1', name: 'Source' },
      { id: 'biz-2', name: 'Target' },
    ];
    missingProduct.state.copySourceRows = [];
    const res = await missingProduct.service.copyProducts('org-1', 'biz-1', {
      targetBusinessId: 'biz-2',
      productIds: ['p-missing'],
    } as never);
    expect(res).toMatchObject({
      totalRequested: 1,
      copiedCount: 0,
      failedCount: 1,
      errors: [
        {
          productId: 'p-missing',
          message: 'Product not found in source business.',
        },
      ],
    });
  });

  it('handles skip, update, barcode conflicts, and new copies with stock', async () => {
    const { service, state, clientQuery } = setup();
    state.copyBizRows = [
      { id: 'biz-1', name: 'Source' },
      { id: 'biz-2', name: 'Target' },
    ];
    state.copySourceRows = [
      productRow({ id: 'p-1', sku: 'SKU-1', barcode: '8901030700019' }),
    ];
    state.copyTargetRows = [
      { id: 't-1', sku: 'SKU-1', barcode: '8901030700019' },
    ];
    const skipped = await service.copyProducts('org-1', 'biz-1', {
      targetBusinessId: 'biz-2',
      productIds: ['p-1'],
    } as never);
    expect(skipped).toMatchObject({
      copiedCount: 0,
      updatedCount: 0,
      skippedCount: 1,
      failedCount: 0,
    });

    const updated = await service.copyProducts('org-1', 'biz-1', {
      targetBusinessId: 'biz-2',
      productIds: ['p-1'],
      onConflict: 'update',
    } as never);
    expect(updated).toMatchObject({ updatedCount: 1, copiedCount: 0 });
    const updateCall = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('SET name = $3'),
    );
    expect(updateCall?.[1]).toEqual(
      expect.arrayContaining(['org-1', 't-1', 'Rice', '8901030700019', 'gtin']),
    );

    // Barcode belongs to different SKU on conflict
    const conflictBarcode = setup();
    conflictBarcode.state.copyBizRows = state.copyBizRows;
    conflictBarcode.state.copySourceRows = state.copySourceRows;
    conflictBarcode.state.copyTargetRows = [
      { id: 't-1', sku: 'SKU-1', barcode: null },
      { id: 't-2', sku: 'OTHER', barcode: '8901030700019' },
    ];
    const conflictUpdate = await conflictBarcode.service.copyProducts(
      'org-1',
      'biz-1',
      {
        targetBusinessId: 'biz-2',
        productIds: ['p-1'],
        onConflict: 'update',
      } as never,
    );
    expect(conflictUpdate).toMatchObject({ failedCount: 1 });
    expect(conflictUpdate.errors[0].message).toContain(
      'belongs to another SKU',
    );

    const conflictSkip = await conflictBarcode.service.copyProducts(
      'org-1',
      'biz-1',
      {
        targetBusinessId: 'biz-2',
        productIds: ['p-1'],
      } as never,
    );
    expect(conflictSkip).toMatchObject({ skippedCount: 1 });
  });

  it('copies new products with stock and allocates barcodes when missing', async () => {
    const { service, state, clientQuery } = setup();
    state.copyBizRows = [
      { id: 'biz-1', name: 'Source' },
      { id: 'biz-2', name: 'Target' },
    ];
    state.copyTargetRows = [];
    state.copySourceRows = [
      productRow({
        id: 'p-1',
        sku: 'SKU-1',
        barcode: '8901030700019',
        current_stock: 7,
      }),
    ];
    const res = await service.copyProducts('org-1', 'biz-1', {
      targetBusinessId: 'biz-2',
      productIds: ['p-1', 'p-1'],
      copyStock: true,
    } as never);
    expect(res).toMatchObject({ copiedCount: 1, totalRequested: 1 });
    const insert = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO products'),
    );
    expect(insert?.[1]?.[16]).toBe(7);
    const txInsert = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO inventory_transactions'),
    );
    expect(txInsert?.[1]).toEqual(
      expect.arrayContaining(['biz-2', 7, 'Copied from Source']),
    );

    const noBarcode = setup();
    noBarcode.state.copyBizRows = state.copyBizRows;
    noBarcode.state.copyTargetRows = [];
    noBarcode.state.copySourceRows = [
      productRow({
        id: 'p-2',
        sku: 'SKU-2',
        barcode: null,
        barcode_kind: null,
      }),
    ];
    const copied = await noBarcode.service.copyProducts('org-1', 'biz-1', {
      targetBusinessId: 'biz-2',
      productIds: ['p-2'],
    } as never);
    expect(copied.copiedCount).toBe(1);
    const insertNoBarcode = noBarcode.clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO products'),
    );
    expect(insertNoBarcode?.[1]?.[5]).toMatch(/^\d{13}$/);
    expect(insertNoBarcode?.[1]?.[6]).toBe('custom');
    expect(insertNoBarcode?.[1]?.[16]).toBe(0);
  });

  it('updates existing SKU alongside a barcode move and a new barcode conflict', async () => {
    const { service, state } = setup();
    state.copyBizRows = [
      { id: 'biz-1', name: 'Source' },
      { id: 'biz-2', name: 'Target' },
    ];
    state.copyTargetRows = [
      { id: 't-1', sku: 'SKU-1', barcode: '8901030700099' },
      { id: 't-2', sku: 'OTHER', barcode: '8901030700026' },
    ];
    state.copySourceRows = [
      productRow({
        id: 'p-1',
        sku: 'SKU-1',
        barcode: '8901030700019',
      }),
      productRow({
        id: 'p-2',
        sku: 'SKU-2',
        barcode: '8901030700026',
      }),
    ];
    // p-1 updates existing SKU-1 (barcode changed); p-2 has barcode already on t-1
    const res = await service.copyProducts('org-1', 'biz-1', {
      targetBusinessId: 'biz-2',
      productIds: ['p-1', 'p-2'],
      onConflict: 'update',
    } as never);
    expect(res).toMatchObject({ updatedCount: 1, failedCount: 1 });
    expect(res.errors[0].message).toContain("already exists on SKU 'OTHER'");
  });
});
