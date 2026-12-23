import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type {
  InventoryAuditSession,
  InventoryTransaction,
  Product,
  StockReceiving,
} from '../common/types.js';
import {
  maskAuditCost,
  maskProductCost,
  maskStockReceivingCost,
  maskTransactionCost,
  shouldHideCostProfit,
} from './cost-visibility.util.js';

const OWNER: AuthenticatedUser = {
  userId: 'u-owner',
  organizationId: 'org-1',
  email: 'owner@nexestate.in',
  fullName: 'Owner',
  role: 'owner',
  memberRole: 'owner',
  hideCostProfit: true, // owners must always bypass member flag
};

const STAFF_RESTRICTED: AuthenticatedUser = {
  userId: 'u-staff',
  organizationId: 'org-1',
  email: 'staff@nexestate.in',
  fullName: 'Staff',
  role: 'staff',
  memberRole: 'staff',
  hideCostProfit: true,
};

const STAFF_UNRESTRICTED: AuthenticatedUser = {
  userId: 'u-staff-2',
  organizationId: 'org-1',
  email: 'mgr@nexestate.in',
  fullName: 'Manager',
  role: 'manager',
  memberRole: 'manager',
  hideCostProfit: false,
};

describe('cost-visibility.util', () => {
  it('always allows owners when no restricted cashier token is active', () => {
    expect(shouldHideCostProfit(OWNER, null)).toBe(false);
    expect(
      shouldHideCostProfit(OWNER, {
        cashierId: 'c1',
        displayName: 'A',
        role: 'cashier',
        hideCostProfit: false,
      }),
    ).toBe(false);
  });

  it('hides cost when a PIN cashier is restricted even on an owner session', () => {
    expect(
      shouldHideCostProfit(OWNER, {
        cashierId: 'c2',
        displayName: 'B',
        role: 'cashier',
        hideCostProfit: true,
      }),
    ).toBe(true);
  });

  it('hides cost for restricted non-owner members and allows unrestricted ones', () => {
    expect(shouldHideCostProfit(STAFF_RESTRICTED, null)).toBe(true);
    expect(shouldHideCostProfit(STAFF_UNRESTRICTED, null)).toBe(false);
  });

  it('masks product, transaction, receiving, and audit cost fields cleanly', () => {
    const product: Product = {
      id: 'p1',
      businessId: 'b1',
      organizationId: 'org-1',
      name: 'Tea',
      sku: 'TEA-1',
      category: 'Beverages',
      costPricePaise: 1200,
      sellingPricePaise: 2000,
      gstRateBps: 500,
      taxInclusive: true,
      currentStock: 10,
      lowStockThreshold: 2,
      unit: 'packet',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const maskedProduct = maskProductCost(product, true);
    expect(maskedProduct.costPricePaise).toBe(0);
    expect(maskedProduct.costHidden).toBe(true);
    expect(maskedProduct.sellingPricePaise).toBe(2000);
    expect(maskProductCost(product, false).costPricePaise).toBe(1200);

    const tx: InventoryTransaction = {
      id: 't1',
      businessId: 'b1',
      productId: 'p1',
      type: 'STOCK_IN',
      quantity: 5,
      balanceAfter: 15,
      unitCostPaise: 1200,
      createdAt: '2026-01-01T00:00:00Z',
    };
    const maskedTx = maskTransactionCost(tx, true);
    expect(maskedTx.unitCostPaise).toBeNull();
    expect(maskedTx.costHidden).toBe(true);

    const rec: StockReceiving = {
      id: 'r1',
      organizationId: 'org-1',
      businessId: 'b1',
      supplierId: null,
      receivingNumber: 'RCV-1',
      referenceNumber: null,
      receivedDate: '2026-01-01',
      paymentMethod: null,
      totalPaise: 6000,
      financeTransactionId: null,
      notes: null,
      createdBy: null,
      createdAt: '2026-01-01T00:00:00Z',
      items: [
        {
          id: 'ri1',
          receivingId: 'r1',
          productId: 'p1',
          quantityPacks: 5,
          packMultiplier: 1,
          baseUnitsAdded: 5,
          unitCostPaise: 1200,
          lineTotalPaise: 6000,
        },
      ],
    };
    const maskedRec = maskStockReceivingCost(rec, true);
    expect(maskedRec.totalPaise).toBe(0);
    expect(maskedRec.costHidden).toBe(true);
    expect(maskedRec.items?.[0].unitCostPaise).toBe(0);

    const audit: InventoryAuditSession = {
      id: 'a1',
      organizationId: 'org-1',
      businessId: 'b1',
      auditNumber: 'AUD-1',
      status: 'completed',
      notes: null,
      totalVarianceUnits: -2,
      totalCostImpactPaise: -2400,
      createdBy: null,
      confirmedBy: null,
      createdAt: '2026-01-01T00:00:00Z',
      confirmedAt: null,
      cancelledAt: null,
      lines: [
        {
          id: 'al1',
          sessionId: 'a1',
          productId: 'p1',
          expectedStock: 10,
          countedStock: 8,
          variance: -2,
          unitCostPaise: 1200,
          costImpactPaise: -2400,
        },
      ],
    };
    const maskedAudit = maskAuditCost(audit, true);
    expect(maskedAudit.totalCostImpactPaise).toBe(0);
    expect(maskedAudit.costHidden).toBe(true);
    expect(maskedAudit.lines?.[0].costImpactPaise).toBe(0);
  });
});
