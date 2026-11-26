export interface Organization {
  id: string;
  name: string;
  defaultCurrency: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface Property {
  id: string;
  organizationId: string;
  name: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface Space {
  id: string;
  organizationId: string;
  floorId: string;
  identifier: string; // e.g. "Shop G-01"
  displayName: string;
  spaceType: 'commercial_retail' | 'commercial_food' | 'residential' | 'other';
  status: 'available' | 'occupied' | 'maintenance';
  createdAt: string;
  updatedAt: string;
}

export interface Business {
  id: string;
  organizationId: string;
  name: string;
  businessType: 'retail_fmcg' | 'food_beverage' | 'other';
  contactName?: string;
  contactPhone?: string;
  status: 'active' | 'inactive';
  spaceId?: string; // Assigned physical space on the property
  spaceName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessSpaceAssignment {
  id: string;
  organizationId: string;
  businessId: string;
  spaceId: string;
  startDate: string;
  endDate?: string;
  status: 'active' | 'terminated';
  createdAt: string;
}

export interface Product {
  id: string;
  businessId: string;
  organizationId: string;
  name: string;
  sku: string;
  barcode?: string;
  category: string;
  costPricePaise: number;
  sellingPricePaise: number;
  currentStock: number;
  lowStockThreshold: number;
  unit: string; // 'packet', 'piece', 'plate', 'kg', etc.
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type InventoryTransactionType = 'STOCK_IN' | 'STOCK_OUT' | 'DAMAGE' | 'ADJUSTMENT';

export interface InventoryTransaction {
  id: string;
  businessId: string;
  productId: string;
  type: InventoryTransactionType;
  quantity: number;
  balanceAfter: number;
  referenceId?: string;
  notes?: string;
  createdAt: string;
}

export type PaymentMethod = 'CASH' | 'UPI' | 'CARD' | 'CREDIT';

export interface SalesOrderItem {
  id: string;
  salesOrderId: string;
  productId: string;
  productName: string;
  unitPricePaise: number;
  quantity: number;
  totalPaise: number;
}

export interface SalesOrder {
  id: string;
  businessId: string;
  organizationId: string;
  orderNumber: string;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
  paymentMethod: PaymentMethod;
  cashTenderedPaise?: number;
  changeReturnedPaise?: number;
  status: 'COMPLETED' | 'VOIDED';
  customerNotes?: string;
  createdAt: string;
  items: SalesOrderItem[];
}

export interface PrintableReceipt {
  shopName: string;
  businessType: string;
  spaceIdentifier: string;
  orderNumber: string;
  createdAtFormatted: string; // Asia/Kolkata formatted
  items: {
    productName: string;
    quantity: number;
    unitPriceRupees: string;
    totalRupees: string;
  }[];
  subtotalRupees: string;
  taxRupees: string;
  discountRupees: string;
  totalRupees: string;
  paymentMethod: PaymentMethod;
  cashTenderedRupees?: string;
  changeReturnedRupees?: string;
}

export type ExpenseCategory =
  | 'SUPPLIES'
  | 'RAW_INGREDIENTS'
  | 'PACKAGING'
  | 'TRANSPORT'
  | 'UTILITIES'
  | 'MAINTENANCE'
  | 'OTHER';

export interface ShopExpense {
  id: string;
  businessId: string;
  organizationId: string;
  expenseDate: string; // YYYY-MM-DD
  category: ExpenseCategory;
  amountPaise: number;
  paymentMode: 'CASH' | 'UPI';
  payee: string;
  notes?: string;
  createdAt: string;
}

export interface DayEndReconciliation {
  businessId: string;
  businessName: string;
  date: string; // YYYY-MM-DD
  openingCashPaise: number;
  totalCashSalesPaise: number;
  totalUpiSalesPaise: number;
  totalSalesCount: number;
  totalCashExpensesPaise: number;
  totalUpiExpensesPaise: number;
  totalExpenseCount: number;
  expectedCashInDrawerPaise: number;
  summaryFormatted: {
    openingCash: string;
    cashSales: string;
    upiSales: string;
    cashExpenses: string;
    upiExpenses: string;
    expectedCashInDrawer: string;
  };
}
