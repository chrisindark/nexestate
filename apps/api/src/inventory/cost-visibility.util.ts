import { isOrganizationOwner } from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type {
  InventoryAuditSession,
  InventoryTransaction,
  Product,
  StockReceiving,
} from '../common/types.js';
import type { VerifiedCashierActor } from '../pos/pos-cashiers.service.js';

/**
 * Determines whether purchase cost, unit cost, and margin values must be masked
 * server-side.
 *
 * - A PIN-authenticated cashier with `hideCostProfit` always hides cost even
 *   when the browser session belongs to an owner sharing a counter device.
 * - Organization owners otherwise always retain visibility.
 * - Non-owner workspace members hide cost when `user.hideCostProfit` is true.
 */
export function shouldHideCostProfit(
  user?: AuthenticatedUser,
  cashier?: VerifiedCashierActor | null,
): boolean {
  if (cashier?.hideCostProfit === true) {
    return true;
  }
  if (!isOrganizationOwner(user) && user?.hideCostProfit === true) {
    return true;
  }
  return false;
}

export function maskProductCost(product: Product, hide: boolean): Product {
  if (!hide) return product;
  return {
    ...product,
    costPricePaise: 0,
    costHidden: true,
  };
}

export function maskTransactionCost(
  tx: InventoryTransaction,
  hide: boolean,
): InventoryTransaction {
  if (!hide) return tx;
  return {
    ...tx,
    unitCostPaise: null,
    costHidden: true,
  };
}

export function maskStockReceivingCost(
  receiving: StockReceiving,
  hide: boolean,
): StockReceiving {
  if (!hide) return receiving;
  return {
    ...receiving,
    totalPaise: 0,
    costHidden: true,
    items: receiving.items?.map((item) => ({
      ...item,
      unitCostPaise: 0,
      lineTotalPaise: 0,
      costHidden: true,
    })),
  };
}

export function maskAuditCost(
  audit: InventoryAuditSession,
  hide: boolean,
): InventoryAuditSession {
  if (!hide) return audit;
  return {
    ...audit,
    totalCostImpactPaise: 0,
    costHidden: true,
    lines: audit.lines?.map((line) => ({
      ...line,
      unitCostPaise: 0,
      costImpactPaise: 0,
      costHidden: true,
    })),
  };
}
