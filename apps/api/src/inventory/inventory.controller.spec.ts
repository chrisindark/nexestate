import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { InventoryController } from './inventory.controller.js';

function memberWithHiddenCost(): AuthenticatedUser {
  return {
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'u@example.com',
    fullName: 'User',
    role: 'member',
    memberRole: 'member',
    hideCostProfit: true,
    scopes: [
      {
        id: 's-1',
        module: 'pos',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'manage',
      },
    ],
  };
}

function setup() {
  const service = {
    getImportTemplateCsv: vi.fn(() => 'sku,name'),
    getBarcodeReferenceStats: vi.fn(async () => ({ total: 1 })),
    syncBarcodeReference: vi.fn(async () => ({ synced: 1 })),
    getBarcodeReference: vi.fn(async () => ({ barcode: '123' })),
    getProducts: vi.fn(async () => [
      { id: 'p-1', costPricePaise: 100, costHidden: false },
    ]),
    getLowStockProducts: vi.fn(async () => [
      { id: 'p-1', costPricePaise: 100, costHidden: false },
    ]),
    getTransactions: vi.fn(async () => [{ id: 'tx-1', unitCostPaise: 50 }]),
    scanBarcode: vi.fn(async () => ({
      status: 'found_in_inventory',
      product: { id: 'p-1', costPricePaise: 100 },
    })),
    getProductByBarcode: vi.fn(async () => ({
      id: 'p-1',
      costPricePaise: 100,
    })),
    getProductById: vi.fn(async () => ({
      id: 'p-1',
      businessId: 'biz-1',
      costPricePaise: 100,
    })),
    createProduct: vi.fn(async () => ({ id: 'p-1', costPricePaise: 100 })),
    bulkImportProducts: vi.fn(async () => ({ imported: 2 })),
    copyProducts: vi.fn(async () => ({ copied: 2 })),
    updateProduct: vi.fn(async () => ({ id: 'p-1', costPricePaise: 100 })),
    generateProductBarcode: vi.fn(async () => ({
      id: 'p-1',
      costPricePaise: 100,
    })),
    adjustStock: vi.fn(async () => ({ ok: true })),
  };
  const cashiers = {
    resolveOptionalCashier: vi.fn(async () => ({
      cashier: { hideCostProfit: true },
    })),
  };
  const controller = new InventoryController(
    service as never,
    cashiers as never,
  );
  return { controller, service, cashiers };
}

describe('InventoryController', () => {
  it('delegates reference and template endpoints', async () => {
    const { controller, service } = setup();
    expect(controller.getImportTemplateCsv()).toBe('sku,name');
    await controller.getBarcodeReferenceStats('org-1');
    await controller.syncBarcodeReference('org-1', { limit: 10 } as never);
    await controller.getBarcodeReference('org-1', { barcode: '123' });
    expect(service.getBarcodeReferenceStats).toHaveBeenCalledWith('org-1');
    expect(service.getBarcodeReference).toHaveBeenCalledWith('org-1', '123');
  });

  it('returns unmasked product and transaction data for owners', async () => {
    const { controller } = setup();
    const products = await controller.getProducts(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    expect(products[0].costPricePaise).toBe(100);

    const low = await controller.getLowStockProducts('org-1', undefined, {
      businessId: 'biz-1',
    });
    expect(low[0].costPricePaise).toBe(100);

    const txs = await controller.getTransactions(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      { limit: 5 } as never,
    );
    expect(txs[0].unitCostPaise).toBe(50);

    const scanned = await controller.scanBarcode('org-1', undefined, {
      businessId: 'biz-1',
      barcode: '123',
    });
    expect(scanned).toEqual({
      status: 'found_in_inventory',
      product: { id: 'p-1', costPricePaise: 100 },
    });

    const byBarcode = await controller.getProductByBarcode('org-1', undefined, {
      businessId: 'biz-1',
      barcode: '123',
    });
    expect(byBarcode.costPricePaise).toBe(100);

    const byId = await controller.getProductById('org-1', undefined, {
      id: 'p-1',
    });
    expect(byId.costPricePaise).toBe(100);
  });

  it('masks costs for members with hideCostProfit or hideCostProfit cashier tokens', async () => {
    const { controller, service, cashiers } = setup();
    const user = memberWithHiddenCost();
    const products = await controller.getProducts(
      'org-1',
      user,
      { businessId: 'biz-1' },
      {} as never,
    );
    expect(products[0]).toMatchObject({ costPricePaise: 0, costHidden: true });
    expect(
      await controller.getLowStockProducts('org-1', user, {
        businessId: 'biz-1',
      }),
    ).toEqual([
      expect.objectContaining({ costPricePaise: 0, costHidden: true }),
    ]);
    const txs = await controller.getTransactions(
      'org-1',
      user,
      { businessId: 'biz-1' },
      {} as never,
    );
    expect(txs[0]).toMatchObject({ unitCostPaise: null, costHidden: true });

    const scanned = await controller.scanBarcode('org-1', user, {
      businessId: 'biz-1',
      barcode: '123',
    });
    expect(scanned).toMatchObject({
      product: { costPricePaise: 0, costHidden: true },
    });
    service.scanBarcode.mockResolvedValueOnce({ status: 'not_found' } as never);
    expect(
      await controller.scanBarcode('org-1', user, {
        businessId: 'biz-1',
        barcode: 'missing',
      }),
    ).toEqual({ status: 'not_found' });

    const byBarcode = await controller.getProductByBarcode('org-1', user, {
      businessId: 'biz-1',
      barcode: '123',
    });
    expect(byBarcode.costHidden).toBe(true);

    // Cashier token path resolves the cashier and hides costs.
    const tokenHidden = await controller.getProducts(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
      '  cashier-token  ',
    );
    expect(tokenHidden[0].costHidden).toBe(true);
    expect(cashiers.resolveOptionalCashier).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'cashier-token',
      false,
    );
  });

  it('delegates product writes and stock adjustments', async () => {
    const { controller, service, cashiers } = setup();
    await controller.createProduct(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      { name: 'Tea' } as never,
    );
    expect(service.createProduct).toHaveBeenCalledWith('org-1', 'biz-1', {
      name: 'Tea',
    });

    await controller.bulkImportProducts(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      { items: [] } as never,
    );
    expect(service.bulkImportProducts).toHaveBeenCalledWith('org-1', 'biz-1', {
      items: [],
    });

    await controller.copyProducts('org-1', undefined, { businessId: 'biz-1' }, {
      targetBusinessId: 'biz-2',
    } as never);
    expect(service.copyProducts).toHaveBeenCalledWith('org-1', 'biz-1', {
      targetBusinessId: 'biz-2',
    });

    await controller.updateProduct('org-1', undefined, { id: 'p-1' }, {
      name: 'Coffee',
    } as never);
    expect(service.updateProduct).toHaveBeenCalledWith('org-1', 'p-1', {
      name: 'Coffee',
    });

    await controller.generateProductBarcode('org-1', undefined, { id: 'p-1' });
    expect(service.generateProductBarcode).toHaveBeenCalledWith('org-1', 'p-1');

    const adjusted = await controller.adjustStock(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      { productId: 'p-1' } as never,
      'cashier-token',
    );
    expect(adjusted).toEqual({ ok: true });
    expect(service.adjustStock).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      { productId: 'p-1' },
      { cashierToken: 'cashier-token', user: undefined },
    );
    void cashiers;
  });
});
