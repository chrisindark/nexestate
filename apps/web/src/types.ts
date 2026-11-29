export type SpaceType =
  | 'commercial_retail'
  | 'commercial_food'
  | 'residential'
  | 'lodge_room'
  | 'dorm_bed'
  | 'common_area';

export type SpaceStatus = 'available' | 'occupied' | 'maintenance' | 'inactive';

export type BusinessType =
  | 'retail_fmcg'
  | 'food_beverage'
  | 'lodge'
  | 'dormitory'
  | 'service'
  | 'other';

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

export interface Space {
  id: string;
  organizationId: string;
  floorId: string;
  identifier: string;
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
    endDate?: string | null;
    status?: 'active' | 'terminated' | 'expired';
    spaceType: SpaceType;
  }>;
  createdAt?: string;
  updatedAt?: string;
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

export type PaymentMethod = 'CASH' | 'UPI' | 'CARD' | 'CREDIT';

export interface Product {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  barcode?: string;
  category: string;
  costPricePaise: number;
  mrpPaise?: number | null;
  sellingPricePaise: number;
  gstRateBps: number;
  taxInclusive: boolean;
  hsnSacCode?: string | null;
  brand?: string | null;
  packSize?: string | null;
  currentStock: number;
  lowStockThreshold: number;
  unit: string;
  isActive: boolean;
}

export interface BarcodeReference {
  barcode: string;
  name: string;
  brand?: string | null;
  packSize?: string | null;
  category?: string | null;
  source: string;
  updatedAt?: string;
}

export type BarcodeScanResult =
  | { status: 'found_in_inventory'; product: Product }
  | { status: 'found_in_reference'; reference: BarcodeReference }
  | { status: 'not_found'; barcode: string };

export interface BulkImportRowError {
  rowNumber: number;
  sku?: string;
  barcode?: string;
  message: string;
}

export interface BulkImportProductsResult {
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: BulkImportRowError[];
}

export interface ImportBarcodeReferenceResult {
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  errors: Array<{ rowNumber: number; barcode?: string; message: string }>;
}

export interface CopyProductsResult {
  targetBusinessId: string;
  targetBusinessName: string;
  totalRequested: number;
  copiedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: Array<{ productId: string; sku?: string; message: string }>;
}

export interface OtcItem {
  id: string;
  businessId: string;
  organizationId?: string;
  name: string;
  category: string;
  defaultPricePaise: number;
  sortOrder: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CartItem {
  key: string;
  itemType: 'inventory' | 'custom_otc';
  name: string;
  unitPricePaise: number;
  quantity: number;
  barcode?: string | null;
  product?: Product;
}

export interface SalesOrderItem {
  id: string;
  productId?: string | null;
  itemType?: 'inventory' | 'custom_otc';
  barcode?: string | null;
  productName: string;
  mrpPaise?: number | null;
  hsnSacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  taxPaise?: number;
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
  voidedAt?: string | null;
  voidReason?: string | null;
  financeTransactionId?: string | null;
  customerNotes?: string;
  createdAt: string;
  items: SalesOrderItem[];
}

export interface PrintableReceipt {
  shopName: string;
  businessType: string;
  spaceIdentifier: string;
  propertyName?: string | null;
  orderNumber: string;
  status?: 'COMPLETED' | 'VOIDED';
  createdAtFormatted: string;
  items: {
    productName: string;
    itemType?: 'inventory' | 'custom_otc';
    hsnSacCode?: string | null;
    gstRateBps?: number;
    taxInclusive?: boolean;
    taxRupees?: string;
    quantity: number;
    unitPriceRupees: string;
    totalRupees: string;
  }[];
  subtotalRupees: string;
  taxRupees: string;
  includedTaxRupees?: string;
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
  netCashTodayPaise: number;
  expectedCashInDrawerPaise: number;
  summaryFormatted: {
    openingCash: string;
    cashSales: string;
    upiSales: string;
    cashExpenses: string;
    upiExpenses: string;
    netCashToday: string;
    expectedCashInDrawer: string;
  };
}

// --- Phase 2: Tenants, Leases & Rent ---

export type TenantType = 'individual' | 'company';
export type TenantStatus = 'active' | 'inactive';

export interface Tenant {
  id: string;
  organizationId: string;
  tenantType: TenantType;
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  email?: string | null;
  idProofType?: string | null;
  idProofNumber?: string | null;
  permanentAddress?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  notes?: string | null;
  status: TenantStatus;
  activeLeaseCount?: number;
  outstandingPaise?: number;
  createdAt: string;
  updatedAt: string;
}

export type LeaseType = 'residential' | 'commercial';
export type LeaseBillingFrequency = 'monthly' | 'quarterly' | 'annual';
export type LeaseStatus = 'draft' | 'active' | 'expired' | 'terminated' | 'renewed';

export interface LeaseSpace {
  id: string;
  leaseId: string;
  spaceId: string;
  identifier: string;
  displayName: string;
  spaceType: SpaceType;
  propertyName?: string;
  buildingName?: string;
  floorName?: string;
  allocatedRentPaise?: number | null;
  startDate: string;
  endDate?: string | null;
  status: 'active' | 'released';
}

export interface LeaseTermHistory {
  id: string;
  leaseId: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  monthlyRentPaise: number;
  securityDepositPaise: number;
  billingFrequency: LeaseBillingFrequency;
  dueDay: number;
  changeReason?: string | null;
  changedBy?: string | null;
  createdAt: string;
}

export type RentPaymentMethod =
  | 'CASH'
  | 'UPI'
  | 'BANK_TRANSFER'
  | 'CHEQUE'
  | 'CARD'
  | 'OTHER';

export interface DepositTransaction {
  id: string;
  organizationId: string;
  leaseId: string;
  tenantId: string;
  transactionType: 'received' | 'refunded' | 'deducted';
  amountPaise: number;
  transactionDate: string;
  paymentMethod: RentPaymentMethod;
  referenceNumber?: string | null;
  notes?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface Lease {
  id: string;
  organizationId: string;
  tenantId: string;
  tenantName?: string;
  tenantType?: TenantType;
  tenantPhone?: string | null;
  leaseNumber: string;
  leaseType: LeaseType;
  previousLeaseId?: string | null;
  startDate: string;
  endDate?: string | null;
  monthlyRentPaise: number;
  securityDepositPaise: number;
  depositPaidPaise: number;
  billingFrequency: LeaseBillingFrequency;
  dueDay: number;
  gracePeriodDays: number;
  escalationPercentBps: number;
  status: LeaseStatus;
  terminationDate?: string | null;
  terminationReason?: string | null;
  notes?: string | null;
  spaces?: LeaseSpace[];
  termHistory?: LeaseTermHistory[];
  depositTransactions?: DepositTransaction[];
  outstandingPaise?: number;
  createdAt: string;
  updatedAt: string;
}

export type RentChargeType =
  | 'rent'
  | 'prorated_rent'
  | 'deposit'
  | 'late_fee'
  | 'utility'
  | 'other';

export type RentChargeStatus = 'pending' | 'partially_paid' | 'paid' | 'waived' | 'void';

export interface RentAdjustment {
  id: string;
  chargeId: string;
  adjustmentType: 'waiver' | 'discount' | 'late_fee' | 'correction';
  amountPaise: number;
  reason: string;
  createdBy?: string | null;
  createdAt: string;
}

export interface RentCharge {
  id: string;
  organizationId: string;
  leaseId: string;
  leaseNumber?: string;
  tenantId: string;
  tenantName?: string;
  chargeNumber: string;
  chargeType: RentChargeType;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  baseAmountPaise: number;
  adjustmentPaise: number;
  netAmountPaise: number;
  paidAmountPaise: number;
  balancePaise: number;
  status: RentChargeStatus;
  isOverdue: boolean;
  daysOverdue: number;
  notes?: string | null;
  adjustments?: RentAdjustment[];
  createdAt: string;
  updatedAt: string;
}

export interface RentPaymentAllocation {
  id: string;
  paymentId: string;
  chargeId: string;
  chargeNumber?: string;
  periodStart?: string;
  periodEnd?: string;
  amountPaise: number;
  status: 'active' | 'reversed';
  createdAt: string;
}

export interface RentPayment {
  id: string;
  organizationId: string;
  tenantId: string;
  tenantName?: string;
  leaseId?: string | null;
  leaseNumber?: string | null;
  receiptNumber: string;
  paymentDate: string;
  amountPaise: number;
  allocatedPaise: number;
  unallocatedPaise: number;
  paymentMethod: RentPaymentMethod;
  referenceNumber?: string | null;
  status: 'posted' | 'reversed';
  reversedAt?: string | null;
  reversalReason?: string | null;
  reversedBy?: string | null;
  recordedBy?: string | null;
  notes?: string | null;
  allocations?: RentPaymentAllocation[];
  createdAt: string;
}

export interface RentSummary {
  asOfDate: string;
  timezone: 'Asia/Kolkata';
  activeLeasesCount: number;
  totalTenantsCount: number;
  totalOutstandingPaise: number;
  totalOverduePaise: number;
  overdueChargesCount: number;
  upcomingDuePaise: number;
  upcomingDueCount: number;
  collectedThisMonthPaise: number;
  unallocatedCreditPaise: number;
  expiringLeasesCount: number;
}

// --- Phase 3: Finance ---

export type FinanceAccountType = 'cash' | 'bank' | 'upi' | 'card_terminal' | 'other';
export type FinanceAccountStatus = 'active' | 'archived';
export type FinanceCategoryKind = 'income' | 'expense';
export type FinanceTransactionType = 'income' | 'expense' | 'transfer' | 'refund';
export type FinanceSourceType =
  | 'manual'
  | 'rent_payment'
  | 'pos_sale'
  | 'shop_expense'
  | 'correction'
  | 'refund';

export interface FinanceAccount {
  id: string;
  organizationId: string;
  name: string;
  accountType: FinanceAccountType;
  openingBalancePaise: number;
  currentBalancePaise: number;
  status: FinanceAccountStatus;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceCategory {
  id: string;
  organizationId: string;
  name: string;
  kind: FinanceCategoryKind;
  isSystem: boolean;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface FinanceTransaction {
  id: string;
  organizationId: string;
  transactionNumber: string;
  transactionDate: string;
  transactionType: FinanceTransactionType;
  accountId: string;
  accountName?: string;
  transferAccountId?: string | null;
  transferAccountName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  categoryKind?: FinanceCategoryKind | null;
  amountPaise: number;
  paymentMethod: RentPaymentMethod;
  counterparty?: string | null;
  referenceNumber?: string | null;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
  propertyId?: string | null;
  propertyName?: string | null;
  businessId?: string | null;
  businessName?: string | null;
  leaseId?: string | null;
  leaseNumber?: string | null;
  sourceType: FinanceSourceType;
  sourceId?: string | null;
  relatedTransactionId?: string | null;
  status: 'posted' | 'reversed';
  reversedAt?: string | null;
  reversalReason?: string | null;
  reversedBy?: string | null;
  recordedBy?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface FinanceCategorySummary {
  categoryId: string;
  categoryName: string;
  kind: FinanceCategoryKind;
  totalPaise: number;
  transactionCount: number;
}

export interface FinanceAllocationSummary {
  entityId: string;
  entityName: string;
  incomePaise: number;
  expensePaise: number;
  netPaise: number;
}

export interface FinanceSummary {
  fromDate: string;
  toDate: string;
  asOfDate: string;
  timezone: 'Asia/Kolkata';
  directIncomePaise: number;
  refundsPaise: number;
  rentIncomePaise: number;
  posSalesIncomePaise: number;
  totalIncomePaise: number;
  directExpensePaise: number;
  shopExpensePaise: number;
  totalExpensePaise: number;
  netCashFlowPaise: number;
  transfersPaise: number;
  netDepositsPaise: number;
  totalAccountBalancePaise: number;
  byCategory: FinanceCategorySummary[];
  byProperty: FinanceAllocationSummary[];
  byBusiness: FinanceAllocationSummary[];
  rules: {
    excludesReversed: boolean;
    transfersExcludedFromPnL: boolean;
    depositsExcludedFromIncome: boolean;
    rentDoubleCountingPrevented: boolean;
  };
}

export interface FinanceReconciliationReport {
  fromDate: string;
  toDate: string;
  asOfDate: string;
  rentPayments: {
    totalCount: number;
    totalPaise: number;
    linkedCount: number;
    linkedPaise: number;
    unlinkedCount: number;
    unlinkedPaise: number;
    unlinkedItems: Array<{
      id: string;
      receiptNumber: string;
      paymentDate: string;
      tenantName: string;
      leaseNumber?: string | null;
      amountPaise: number;
      paymentMethod: RentPaymentMethod;
    }>;
  };
  posSales: {
    totalCount: number;
    totalPaise: number;
    linkedCount: number;
    linkedPaise: number;
    unlinkedCount: number;
    unlinkedPaise: number;
    unlinkedItems: Array<{
      id: string;
      orderNumber: string;
      orderDate: string;
      businessName: string;
      totalPaise: number;
      paymentMethod: string;
    }>;
  };
  shopExpenses: {
    totalCount: number;
    totalPaise: number;
    linkedCount: number;
    linkedPaise: number;
    unlinkedCount: number;
    unlinkedPaise: number;
    unlinkedItems: Array<{
      id: string;
      expenseDate: string;
      businessName: string;
      category: string;
      payee: string;
      amountPaise: number;
      paymentMode: string;
    }>;
  };
  deposits: {
    receivedPaise: number;
    refundedPaise: number;
    deductedPaise: number;
    netHeldPaise: number;
  };
}
