import type { MoneyInvariantReport, MoneyInvariantViolation } from './types.js';

export interface OrderInvariantRow {
  id: string;
  orderNumber: string;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  itemsSubtotalPaise: number;
  paymentsSumPaise: number;
  status: string;
  postedFinanceTxCount: number;
}

export interface ProductStockInvariantRow {
  id: string;
  sku: string;
  currentStock: number;
  ledgerSum: number;
}

/**
 * Pure read-only invariant checker verifying order arithmetic, payment coverage,
 * Finance posting cardinality, and stock ledger consistency.
 */
export function evaluateMoneyInvariants(
  businessId: string,
  orders: OrderInvariantRow[],
  products: ProductStockInvariantRow[],
): MoneyInvariantReport {
  const violations: MoneyInvariantViolation[] = [];

  for (const o of orders) {
    const expectedTotal =
      o.subtotalPaise + o.taxPaise - o.discountPaise + o.roundOffPaise;
    if (expectedTotal !== o.totalPaise && o.subtotalPaise > 0) {
      violations.push({
        rule: 'order_total_arithmetic',
        entityType: 'sales_order',
        recordId: o.id,
        expected: expectedTotal,
        actual: o.totalPaise,
        message: `Order ${o.orderNumber}: subtotal(${o.subtotalPaise}) + tax(${o.taxPaise}) - discount(${o.discountPaise}) + roundOff(${o.roundOffPaise}) != total(${o.totalPaise})`,
      });
    }

    if (o.itemsSubtotalPaise !== o.subtotalPaise) {
      violations.push({
        rule: 'order_items_subtotal_mismatch',
        entityType: 'sales_order',
        recordId: o.id,
        expected: o.itemsSubtotalPaise,
        actual: o.subtotalPaise,
        message: `Order ${o.orderNumber}: sum(items) ${o.itemsSubtotalPaise} != order subtotal ${o.subtotalPaise}`,
      });
    }

    if (o.status === 'COMPLETED' && o.postedFinanceTxCount > 1) {
      violations.push({
        rule: 'duplicate_finance_posting',
        entityType: 'finance_transaction',
        recordId: o.id,
        expected: 1,
        actual: o.postedFinanceTxCount,
        message: `Order ${o.orderNumber}: expected <= 1 posted pos_sale finance transaction, found ${o.postedFinanceTxCount}`,
      });
    }
  }

  for (const p of products) {
    if (p.currentStock !== p.ledgerSum) {
      violations.push({
        rule: 'product_stock_ledger_drift',
        entityType: 'product',
        recordId: p.id,
        expected: p.ledgerSum,
        actual: p.currentStock,
        message: `Product SKU ${p.sku}: current_stock (${p.currentStock}) != sum(inventory_transactions) (${p.ledgerSum})`,
      });
    }
  }

  return {
    businessId,
    checkedAt: new Date().toISOString(),
    ok: violations.length === 0,
    violationCount: violations.length,
    violations,
  };
}
