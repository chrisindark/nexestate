export type PaymentMethod = 'CASH' | 'UPI' | 'CARD' | 'CREDIT';

export interface Business {
  id: string;
  organizationId: string;
  name: string;
  businessType: 'retail_fmcg' | 'food_beverage' | 'other';
  contactName?: string;
  contactPhone?: string;
  spaceId?: string;
  spaceName?: string;
  status: 'active' | 'inactive';
}

export interface Space {
  id: string;
  identifier: string;
  displayName: string;
  spaceType: string;
  status: string;
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  barcode?: string;
  category: string;
  costPricePaise: number;
  sellingPricePaise: number;
  currentStock: number;
  lowStockThreshold: number;
  unit: string;
  isActive: boolean;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface SalesOrderItem {
  id: string;
  productId: string;
  productName: string;
  unitPricePaise: number;
  quantity: number;
  totalPaise: number;
}

export interface SalesOrder {
  id: string;
  businessId: string;
  orderNumber: string;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
  paymentMethod: PaymentMethod;
  cashTenderedPaise?: number;
  changeReturnedPaise?: number;
  status: 'COMPLETED' | 'VOIDED';
  createdAt: string;
  items: SalesOrderItem[];
}

export interface PrintableReceipt {
  shopName: string;
  businessType: string;
  spaceIdentifier: string;
  orderNumber: string;
  createdAtFormatted: string;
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
  expenseDate: string;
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
  date: string;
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
