import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { InventoryService } from './inventory.service.js';

const existingProduct = {
  id: 'prd-1',
  sku: 'SKU-CHAI',
  barcode: '8901030700019',
  barcodeKind: 'gtin',
  name: 'Masala Chai Mix (250g)',
  category: 'Tea & Coffee',
  unit: 'packet',
  brand: 'Nilgiri Gold',
  packSize: '250g',
  costPricePaise: 8500,
  mrpPaise: 12000,
  sellingPricePaise: 11000,
  gstRateBps: 500,
  taxInclusive: true,
  hsnSacCode: '0902',
  current_stock: 40,
  lowStockThreshold: 10,
};

function setup(existingProducts: Array<typeof existingProduct> = []) {
  const executedQueries: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      executedQueries.push({ sql, params });
      if (sql.includes('FROM businesses')) {
        return { rows: [{ id: 'biz-1' }] };
      }
      if (sql.includes('FROM products')) {
        return { rows: existingProducts };
      }
      if (sql.includes('FROM barcode_reference')) {
        return { rows: [] };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
  const db = {
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const funnel = { recordMilestone: vi.fn(async () => undefined) };
  const cashiers = {
    resolveOptionalCashierInTx: vi.fn(async () => ({
      cashier: null,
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
    cashiers as never,
    audit as never,
  );
  return { service, executedQueries, funnel };
}

describe('InventoryService.bulkImportProducts dry-run and upsert merge', () => {
  it('writes nothing in dry-run mode', async () => {
    const { service, executedQueries, funnel } = setup();

    const res = await service.bulkImportProducts(
      'org-1',
      'biz-1',
      {
        mode: 'upsert',
        stockMode: 'set',
        csvText:
          'sku,name,selling_price_rupees,current_stock\nSKU-1,Chai,130,5',
      } as never,
      { dryRun: true },
    );

    expect(res.dryRun).toBe(true);
    expect(res.createdCount).toBe(1);
    expect(
      executedQueries.filter(
        (q) =>
          q.sql.includes('INSERT INTO products') ||
          q.sql.includes('UPDATE products') ||
          q.sql.includes('INSERT INTO inventory_transactions'),
      ),
    ).toHaveLength(0);
    expect(funnel.recordMilestone).not.toHaveBeenCalled();
  });

  it('merges absent columns from the existing product on upsert', async () => {
    const { service, executedQueries } = setup([existingProduct]);

    const res = await service.bulkImportProducts('org-1', 'biz-1', {
      mode: 'upsert',
      stockMode: 'set',
      csvText: 'sku,name,selling_price_rupees\nSKU-CHAI,Chai Pack,150',
    } as never);

    expect(res.updatedCount).toBe(1);
    const update = executedQueries.find((q) =>
      q.sql.includes('UPDATE products'),
    );
    expect(update?.params[3]).toBe('8901030700019');
    expect(update?.params[7]).toBe('Nilgiri Gold');
    expect(update?.params[9]).toBe(8500);
    expect(update?.params[11]).toBe(15000);
    expect(update?.params[15]).toBe(40);
  });

  it('errors cleanly when a new product has no selling price anywhere', async () => {
    const { service } = setup();

    const res = await service.bulkImportProducts('org-1', 'biz-1', {
      mode: 'upsert',
      stockMode: 'set',
      csvText: 'sku,name\nSKU-NEW,No Price',
    } as never);

    expect(res.createdCount).toBe(0);
    expect(res.failedCount).toBe(1);
    expect(res.errors[0].message).toContain('Selling price or MRP');
  });
});
