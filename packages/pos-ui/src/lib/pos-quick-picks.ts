import type { OtcItem, Product, SalesOrder } from '@nexestate/types';

export interface MostBoughtInventoryPick {
  product: Product;
  totalQuantity: number;
}

export interface RecentOtcPick {
  key: string;
  otcItemId?: string;
  name: string;
  unitPricePaise: number;
  gstRateBps: number;
  taxInclusive: boolean;
}

export interface PosQuickPicks {
  mostBoughtInventory: MostBoughtInventoryPick[];
  recentInventory: Product[];
  recentOtc: RecentOtcPick[];
}

/**
 * Derives most-bought inventory, recently-bought inventory, and recently-bought
 * OTC quick-picks from completed POS orders (expected newest-first).
 */
export function derivePosQuickPicks(
  orders: SalesOrder[],
  products: Product[],
  otcItems: OtcItem[],
  limit = 6,
): PosQuickPicks {
  const productById = new Map(products.map((p) => [p.id, p]));
  const otcById = new Map(otcItems.map((o) => [o.id, o]));

  const mostBoughtMap = new Map<
    string,
    { product: Product; totalQuantity: number; firstOrderIdx: number }
  >();
  const recentInventory: Product[] = [];
  const recentInventoryIds = new Set<string>();
  const recentOtc: RecentOtcPick[] = [];
  const recentOtcKeys = new Set<string>();

  for (let orderIdx = 0; orderIdx < orders.length; orderIdx++) {
    const order = orders[orderIdx];
    if (order.status !== 'COMPLETED') continue;

    for (const item of order.items) {
      const isInventory =
        item.itemType === 'inventory' ||
        (item.itemType !== 'custom_otc' && Boolean(item.productId));

      if (isInventory) {
        if (!item.productId) continue;
        const product = productById.get(item.productId);
        if (!product) continue;

        const qty = Number(item.quantity) || 0;
        if (qty > 0) {
          const existing = mostBoughtMap.get(product.id);
          if (existing) {
            existing.totalQuantity += qty;
          } else {
            mostBoughtMap.set(product.id, {
              product,
              totalQuantity: qty,
              firstOrderIdx: orderIdx,
            });
          }
        }

        if (!recentInventoryIds.has(product.id) && recentInventory.length < limit) {
          recentInventoryIds.add(product.id);
          recentInventory.push(product);
        }
        continue;
      }

      const savedOtc = item.otcItemId ? otcById.get(item.otcItemId) : undefined;
      if (item.otcItemId && savedOtc && !savedOtc.isActive) continue;

      const name = (savedOtc?.name ?? item.productName ?? '').trim();
      if (!name) continue;

      const unitPricePaise =
        savedOtc && savedOtc.defaultPricePaise > 0
          ? savedOtc.defaultPricePaise
          : item.unitPricePaise;
      if (!Number.isFinite(unitPricePaise) || unitPricePaise < 0) continue;

      const otcItemId = savedOtc?.id ?? item.otcItemId ?? undefined;
      const dedupKey = otcItemId
        ? `id:${otcItemId}`
        : `custom:${name.toLowerCase()}:${unitPricePaise}`;

      if (!recentOtcKeys.has(dedupKey) && recentOtc.length < limit) {
        recentOtcKeys.add(dedupKey);
        recentOtc.push({
          key: dedupKey,
          otcItemId,
          name,
          unitPricePaise,
          gstRateBps: savedOtc ? savedOtc.gstRateBps : (item.gstRateBps ?? 0),
          taxInclusive: savedOtc ? savedOtc.taxInclusive : (item.taxInclusive ?? true),
        });
      }
    }
  }

  const mostBoughtInventory = Array.from(mostBoughtMap.values())
    .sort((a, b) => {
      if (b.totalQuantity !== a.totalQuantity) {
        return b.totalQuantity - a.totalQuantity;
      }
      return a.firstOrderIdx - b.firstOrderIdx;
    })
    .slice(0, limit)
    .map(({ product, totalQuantity }) => ({ product, totalQuantity }));

  return {
    mostBoughtInventory,
    recentInventory,
    recentOtc,
  };
}
