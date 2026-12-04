import { describe, expect, it } from 'vitest';
import type { OtcItem, Product, SalesOrder } from '@/types';
import { derivePosQuickPicks } from '@/lib/pos-quick-picks';

function makeProduct(id: string, name: string, stock = 10): Product {
  return {
    id,
    businessId: 'biz-1',
    name,
    sku: `SKU-${id}`,
    category: 'Snacks',
    costPricePaise: 500,
    sellingPricePaise: 1000,
    gstRateBps: 0,
    taxInclusive: true,
    currentStock: stock,
    lowStockThreshold: 2,
    unit: 'packet',
    isActive: true,
  };
}

function makeOtc(id: string, name: string, price = 1500, isActive = true): OtcItem {
  return {
    id,
    businessId: 'biz-1',
    name,
    category: 'Cafe',
    defaultPricePaise: price,
    gstRateBps: 500,
    taxInclusive: true,
    sortOrder: 0,
    isActive,
  };
}

function makeOrder(
  id: string,
  status: 'COMPLETED' | 'VOIDED',
  items: SalesOrder['items'],
): SalesOrder {
  return {
    id,
    businessId: 'biz-1',
    orderNumber: `INV-${id}`,
    subtotalPaise: 1000,
    taxPaise: 0,
    discountPaise: 0,
    totalPaise: 1000,
    paymentMethod: 'CASH',
    status,
    createdAt: '2026-12-01T10:00:00.000Z',
    items,
  };
}

describe('derivePosQuickPicks', () => {
  it('derives most-bought inventory, recent inventory, and recent OTC while ignoring voided orders', () => {
    const p1 = makeProduct('p1', 'Chips');
    const p2 = makeProduct('p2', 'Biscuit');
    const p3 = makeProduct('p3', 'Juice');
    const otcSaved = makeOtc('otc-1', 'Masala Tea', 2000);
    const otcInactive = makeOtc('otc-old', 'Old Tea', 1000, false);

    const orders: SalesOrder[] = [
      makeOrder('voided', 'VOIDED', [
        {
          id: 'i0',
          productId: 'p3',
          itemType: 'inventory',
          productName: 'Juice',
          unitPricePaise: 1000,
          quantity: 50,
          totalPaise: 50000,
        },
      ]),
      makeOrder('ord-newest', 'COMPLETED', [
        {
          id: 'i1',
          productId: 'p2',
          itemType: 'inventory',
          productName: 'Biscuit',
          unitPricePaise: 1000,
          quantity: 1,
          totalPaise: 1000,
        },
        {
          id: 'i2',
          otcItemId: 'otc-1',
          itemType: 'custom_otc',
          productName: 'Masala Tea',
          unitPricePaise: 1500,
          quantity: 2,
          totalPaise: 3000,
        },
        {
          id: 'i3',
          otcItemId: 'otc-old',
          itemType: 'custom_otc',
          productName: 'Old Tea',
          unitPricePaise: 1000,
          quantity: 1,
          totalPaise: 1000,
        },
      ]),
      makeOrder('ord-older', 'COMPLETED', [
        {
          id: 'i4',
          productId: 'p1',
          itemType: 'inventory',
          productName: 'Chips',
          unitPricePaise: 1000,
          quantity: 4,
          totalPaise: 4000,
        },
        {
          id: 'i5',
          productId: 'p2',
          itemType: 'inventory',
          productName: 'Biscuit',
          unitPricePaise: 1000,
          quantity: 1,
          totalPaise: 1000,
        },
        {
          id: 'i6',
          itemType: 'custom_otc',
          productName: 'Carry Bag',
          unitPricePaise: 500,
          gstRateBps: 0,
          taxInclusive: true,
          quantity: 1,
          totalPaise: 500,
        },
      ]),
    ];

    const picks = derivePosQuickPicks(orders, [p1, p2, p3], [otcSaved, otcInactive]);

    expect(picks.mostBoughtInventory).toEqual([
      { product: p1, totalQuantity: 4 },
      { product: p2, totalQuantity: 2 },
    ]);
    expect(picks.recentInventory.map((p) => p.id)).toEqual(['p2', 'p1']);
    expect(picks.recentOtc).toEqual([
      {
        key: 'id:otc-1',
        otcItemId: 'otc-1',
        name: 'Masala Tea',
        unitPricePaise: 2000,
        gstRateBps: 500,
        taxInclusive: true,
      },
      {
        key: 'custom:carry bag:500',
        otcItemId: undefined,
        name: 'Carry Bag',
        unitPricePaise: 500,
        gstRateBps: 0,
        taxInclusive: true,
      },
    ]);
  });

  it('respects the per-list limit', () => {
    const products = Array.from({ length: 8 }, (_, idx) =>
      makeProduct(`p${idx}`, `Product ${idx}`),
    );
    const orders: SalesOrder[] = [
      makeOrder(
        'ord-1',
        'COMPLETED',
        products.map((p, idx) => ({
          id: `item-${idx}`,
          productId: p.id,
          itemType: 'inventory',
          productName: p.name,
          unitPricePaise: 1000,
          quantity: idx + 1,
          totalPaise: (idx + 1) * 1000,
        })),
      ),
    ];

    const picks = derivePosQuickPicks(orders, products, [], 4);
    expect(picks.mostBoughtInventory).toHaveLength(4);
    expect(picks.mostBoughtInventory[0]?.product.id).toBe('p7');
    expect(picks.recentInventory).toHaveLength(4);
  });
});
