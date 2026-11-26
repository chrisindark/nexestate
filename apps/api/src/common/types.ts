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
  buildingCount?: number;
  spaceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Building {
  id: string;
  organizationId: string;
  propertyId: string;
  name: string;
  status: 'active' | 'maintenance' | 'inactive';
  floorCount?: number;
  spaceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Floor {
  id: string;
  organizationId: string;
  buildingId: string;
  floorNumber: number;
  name: string;
  sortOrder: number;
  spaceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type SpaceType =
  | 'commercial_retail'
  | 'commercial_food'
  | 'residential'
  | 'lodge_room'
  | 'dorm_bed'
  | 'common_area';

export type SpaceStatus = 'available' | 'occupied' | 'maintenance' | 'inactive';

export interface Space {
  id: string;
  organizationId: string;
  floorId: string;
  identifier: string; // e.g. "Shop G-01", "Flat 101", "Room 201"
  displayName: string;
  spaceType: SpaceType;
  status: SpaceStatus;
  areaSqFt?: number | null;
  notes?: string | null;
  floorName?: string;
  buildingId?: string;
  buildingName?: string;
  propertyId?: string;
  propertyName?: string;
  assignedBusiness?: {
    id: string;
    name: string;
    startDate: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export type BusinessType =
  | 'retail_fmcg'
  | 'food_beverage'
  | 'lodge'
  | 'dormitory'
  | 'service'
  | 'other';

export interface Business {
  id: string;
  organizationId: string;
  name: string;
  businessType: BusinessType;
  contactName?: string | null;
  contactPhone?: string | null;
  status: 'active' | 'inactive';
  spaceId?: string;
  spaceName?: string;
  assignedSpaces?: Array<{
    id: string;
    assignmentId: string;
    identifier: string;
    displayName: string;
    startDate: string;
    spaceType: SpaceType;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessSpaceAssignment {
  id: string;
  organizationId: string;
  businessId: string;
  spaceId: string;
  assignmentType: 'lease' | 'internal_operation';
  startDate: string;
  endDate?: string | null;
  status: 'active' | 'terminated' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface DashboardSummary {
  totalProperties: number;
  totalBuildings: number;
  totalFloors: number;
  totalSpaces: number;
  totalBusinesses: number;
  spacesByStatus: {
    available: number;
    occupied: number;
    maintenance: number;
    inactive: number;
  };
  spacesByType: {
    commercial_retail: number;
    commercial_food: number;
    residential: number;
    lodge_room: number;
    dorm_bed: number;
    common_area: number;
  };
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
  unit: string;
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
  organizationId: string;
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
