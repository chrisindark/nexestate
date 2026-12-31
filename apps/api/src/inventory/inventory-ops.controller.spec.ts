import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { InventoryOpsController } from './inventory-ops.controller.js';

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
  const ops = {
    listSuppliers: vi.fn(async () => [{ id: 'sup-1' }]),
    createSupplier: vi.fn(async () => ({ id: 'sup-1' })),
    updateSupplier: vi.fn(async () => ({ id: 'sup-1' })),
    transferStock: vi.fn(async () => ({ id: 'tr-1' })),
    listReceivings: vi.fn(async () => [
      {
        id: 'rec-1',
        totalPaise: 1000,
        items: [{ unitCostPaise: 10, lineTotalPaise: 10 }],
      },
    ]),
    createStockReceiving: vi.fn(async () => ({
      id: 'rec-1',
      totalPaise: 1000,
      items: [{ unitCostPaise: 10, lineTotalPaise: 10 }],
    })),
    listProductBarcodes: vi.fn(async () => [{ id: 'bc-1' }]),
    addProductBarcode: vi.fn(async () => ({ id: 'bc-1' })),
    deleteProductBarcode: vi.fn(async () => ({ deleted: true })),
    getProductBom: vi.fn(async () => []),
    setProductBom: vi.fn(async () => []),
    listAuditSessions: vi.fn(async () => [
      {
        id: 'aud-1',
        totalCostImpactPaise: 500,
        lines: [{ unitCostPaise: 5, costImpactPaise: 5 }],
      },
    ]),
    createAuditSession: vi.fn(async () => ({
      id: 'aud-1',
      totalCostImpactPaise: 500,
      lines: [{ unitCostPaise: 5, costImpactPaise: 5 }],
    })),
    getAuditSession: vi.fn(async () => ({
      id: 'aud-1',
      totalCostImpactPaise: 500,
      lines: [{ unitCostPaise: 5, costImpactPaise: 5 }],
    })),
    upsertAuditCounts: vi.fn(async () => ({
      id: 'aud-1',
      totalCostImpactPaise: 500,
      lines: [{ unitCostPaise: 5, costImpactPaise: 5 }],
    })),
    confirmAuditSession: vi.fn(async () => ({
      id: 'aud-1',
      totalCostImpactPaise: 500,
      lines: [{ unitCostPaise: 5, costImpactPaise: 5 }],
    })),
    getWeightedBarcodeRule: vi.fn(async () => ({ mode: 'weight' })),
    upsertWeightedBarcodeRule: vi.fn(async () => ({ mode: 'weight' })),
  };
  const cashiers = {
    resolveOptionalCashier: vi.fn(async () => ({
      cashier: { hideCostProfit: true },
    })),
  };
  const controller = new InventoryOpsController(
    ops as never,
    cashiers as never,
  );
  return { controller, ops, cashiers };
}

describe('InventoryOpsController', () => {
  it('delegates supplier, barcode, BOM, and weighted rule endpoints', async () => {
    const { controller, ops } = setup();
    await controller.listSuppliers('org-1', 'biz-1');
    await controller.createSupplier('org-1', { name: 'S' } as never);
    await controller.updateSupplier('org-1', { id: 'sup-1' }, {
      name: 'S2',
    } as never);
    await controller.listBarcodes('org-1', {
      businessId: 'biz-1',
      productId: 'p-1',
    });
    await controller.addBarcode(
      'org-1',
      { businessId: 'biz-1', productId: 'p-1' },
      { barcode: '123' } as never,
    );
    await controller.deleteBarcode('org-1', {
      businessId: 'biz-1',
      barcodeId: 'bc-1',
    });
    await controller.getBom('org-1', {
      businessId: 'biz-1',
      productId: 'p-1',
    });
    await controller.setBom(
      'org-1',
      { businessId: 'biz-1', productId: 'p-1' },
      { items: [] } as never,
    );
    await controller.getWeightedRule('org-1', { businessId: 'biz-1' });
    await controller.upsertWeightedRule('org-1', { businessId: 'biz-1' }, {
      mode: 'weight',
    } as never);

    expect(ops.listSuppliers).toHaveBeenCalledWith('org-1', 'biz-1');
    expect(ops.addProductBarcode).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'p-1',
      { barcode: '123' },
    );
    expect(ops.getProductBom).toHaveBeenCalledWith('org-1', 'biz-1', 'p-1');
    expect(ops.upsertWeightedBarcodeRule).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      { mode: 'weight' },
    );
  });

  it('checks scope and masks cost data for receivings and audits', async () => {
    const { controller, ops, cashiers } = setup();
    const user = memberWithHiddenCost();
    const receivings = await controller.listReceivings('org-1', user, {
      businessId: 'biz-1',
    });
    expect(receivings[0]).toMatchObject({ totalPaise: 0, costHidden: true });
    expect(receivings[0].items?.[0]).toMatchObject({
      unitCostPaise: 0,
      lineTotalPaise: 0,
      costHidden: true,
    });

    const created = await controller.createReceiving(
      'org-1',
      user,
      { businessId: 'biz-1' },
      { items: [] } as never,
    );
    expect(created).toMatchObject({ totalPaise: 0, costHidden: true });
    expect(ops.createStockReceiving).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      { items: [] },
      'user-1',
    );

    const audits = await controller.listAudits('org-1', user, {
      businessId: 'biz-1',
    });
    expect(audits[0]).toMatchObject({
      totalCostImpactPaise: 0,
      costHidden: true,
    });
    expect(audits[0].lines?.[0]).toMatchObject({
      unitCostPaise: 0,
      costImpactPaise: 0,
      costHidden: true,
    });

    const createdAudit = await controller.createAudit(
      'org-1',
      user,
      { businessId: 'biz-1' },
      {} as never,
    );
    expect(createdAudit.costHidden).toBe(true);

    const fetched = await controller.getAudit('org-1', user, {
      businessId: 'biz-1',
      sessionId: 'aud-1',
    });
    expect(fetched.costHidden).toBe(true);

    const counts = await controller.updateAuditCounts(
      'org-1',
      user,
      { businessId: 'biz-1', sessionId: 'aud-1' },
      { counts: [] } as never,
    );
    expect(counts.costHidden).toBe(true);

    const confirmed = await controller.confirmAudit('org-1', user, {
      businessId: 'biz-1',
      sessionId: 'aud-1',
    });
    expect(confirmed.costHidden).toBe(true);

    // Token resolves cashier and masks for owner-level sessions too.
    const tokenReceivings = await controller.listReceivings(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      '  token  ',
    );
    expect(tokenReceivings[0].costHidden).toBe(true);
    expect(cashiers.resolveOptionalCashier).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'token',
      false,
    );

    // Owner without token gets raw cost data.
    const rawReceivings = await controller.listReceivings('org-1', undefined, {
      businessId: 'biz-1',
    });
    expect(rawReceivings[0].totalPaise).toBe(1000);
  });

  it('transfers stock with source and destination scope checks', async () => {
    const { controller, ops } = setup();
    await controller.transferStock('org-1', undefined, {
      sourceBusinessId: 'biz-1',
      targetBusinessId: 'biz-2',
    } as never);
    expect(ops.transferStock).toHaveBeenCalledWith(
      'org-1',
      { sourceBusinessId: 'biz-1', targetBusinessId: 'biz-2' },
      undefined,
    );
  });
});
