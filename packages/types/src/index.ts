export type SpaceType =
  | 'commercial_retail'
  | 'commercial_food'
  | 'residential'
  | 'accommodation'
  | 'lodge_room'
  | 'dorm_bed'
  | 'common_area';

export type SpaceStatus = 'available' | 'occupied' | 'maintenance' | 'inactive';

export type BusinessType =
  | 'retail_fmcg'
  | 'food_beverage'
  | 'lodge'
  | 'dormitory'
  | 'hotel'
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
  occupiedSpaceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PropertiesSummary {
  totalProperties: number;
  totalBuildings: number;
  totalSpaces: number;
  totalOccupied: number;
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
    assignmentType?: 'lease' | 'internal_operation';
  } | null;
  activeLease?: {
    id: string;
    leaseNumber: string;
    tenantName: string;
    startDate: string;
  } | null;
  accommodationLink?: {
    kind: 'lodge_room' | 'dorm_room';
    id: string;
    label: string;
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
  gstin?: string | null;
  taxStateName?: string | null;
  address?: string | null;
  stateName?: string | null;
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

export interface BusinessesSummary {
  totalBusinesses: number;
  activeCount: number;
  assignedCount: number;
  assignmentPairs: Array<{ businessName: string; identifier: string }>;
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
    accommodation: number;
    lodge_room: number;
    dorm_bed: number;
    common_area: number;
  };
}

export type DashboardSection =
  | 'summary'
  | 'properties'
  | 'businesses'
  | 'spaces'
  | 'rent'
  | 'finance'
  | 'lodge'
  | 'dormitory';

export interface DashboardOverview {
  summary?: DashboardSummary;
  properties?: Property[];
  businesses?: Business[];
  spaces?: Space[];
  rent?: RentSummary;
  finance?: FinanceSummary;
  lodge?: LodgeSummary;
  dormitory?: DormitorySummary;
}

export interface PlatformAccount {
  userId: string;
  preferredOrganizationId: string | null;
  email: string | null;
  fullName: string | null;
  status: 'pending' | 'approved' | 'revoked';
  createdAt: string;
  updatedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export type PaymentMethod = 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
export type OrderPaymentMethod = PaymentMethod | 'SPLIT' | 'ADVANCE';
export type SplitTenderMethod =
  | 'CASH'
  | 'UPI'
  | 'CARD'
  | 'CREDIT'
  | 'ADVANCE'
  | 'BANK_TRANSFER'
  | 'OTHER';
export type PaymentState = 'PENDING' | 'CAPTURED' | 'FAILED';
export type OrderPaymentStatus =
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'REFUNDED'
  | 'VOIDED';
export type PosDocumentType =
  | 'TAX_INVOICE'
  | 'ESTIMATE'
  | 'CREDIT_NOTE'
  | 'ADVANCE_RECEIPT';
export type OrderDocumentType = 'TAX_INVOICE' | 'ESTIMATE';
export type SalesReturnRefundMethod =
  | 'CASH'
  | 'UPI'
  | 'CARD'
  | 'CREDIT_ADJUSTMENT'
  | 'ADVANCE_CREDIT';
export type VendorBillPaymentStatus =
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'VOIDED';

export const BARCODE_KINDS = ['gtin', 'custom'] as const;
export type BarcodeKind = (typeof BARCODE_KINDS)[number];

export interface Product {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  barcode?: string;
  barcodeKind?: BarcodeKind | null;
  category: string;
  costPricePaise: number;
  costHidden?: boolean;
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

export interface BarcodeReferenceSyncPage {
  items: BarcodeReference[];
  nextCursor: string | null;
  totalCount: number;
  syncedAt: string;
}

export type BarcodeScanResult =
  | {
      status: 'found_in_inventory';
      product: Product;
      packMultiplier?: number;
      weightedScan?: {
        itemCode: string;
        mode: WeightedBarcodeMode;
        rawValue: number;
        weightGrams?: number;
        weightKg?: number;
        overridePricePaise?: number;
      };
    }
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

export type InventoryTransactionType =
  | 'STOCK_IN'
  | 'STOCK_OUT'
  | 'DAMAGE'
  | 'WASTAGE'
  | 'ADJUSTMENT';

export interface InventoryTransaction {
  id: string;
  businessId: string;
  productId: string;
  productName?: string;
  unit?: string;
  type: InventoryTransactionType;
  quantity: number;
  balanceAfter: number;
  referenceId?: string;
  supplierName?: string | null;
  unitCostPaise?: number | null;
  costHidden?: boolean;
  notes?: string;
  createdAt: string;
}

export interface OtcRecipeIngredient {
  id: string;
  otcItemId: string;
  ingredientProductId: string;
  ingredientName: string;
  ingredientUnit: string;
  quantityPerUnit: number;
  currentStock: number;
}

export interface OtcItem {
  id: string;
  businessId: string;
  organizationId?: string;
  name: string;
  category: string;
  defaultPricePaise: number;
  gstRateBps: number;
  taxInclusive: boolean;
  sortOrder: number;
  isActive: boolean;
  recipeIngredients?: OtcRecipeIngredient[];
  createdAt?: string;
  updatedAt?: string;
}

export interface BusinessesSummary {
  totalBusinesses: number;
  activeCount: number;
  assignedCount: number;
  assignmentPairs: Array<{ businessName: string; identifier: string }>;
}

export interface CartItem {
  key: string;
  itemType: 'inventory' | 'custom_otc';
  otcItemId?: string;
  name: string;
  unitPricePaise: number;
  gstRateBps?: number;
  taxInclusive?: boolean;
  quantity: number;
  barcode?: string | null;
  product?: Product;
}

export interface SalesOrderItem {
  id: string;
  productId?: string | null;
  otcItemId?: string | null;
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
  returnedQuantity?: number;
  totalPaise: number;
}

export type PosCashierRole = 'cashier' | 'manager';

export interface PosCashier {
  id: string;
  organizationId: string;
  businessId: string;
  displayName: string;
  role: PosCashierRole;
  isActive: boolean;
  hideCostProfit?: boolean;
  lockedUntil?: string | null;
  lastUsedAt?: string | null;
  /** Server-side session version; bumped on PIN reset/deactivation/lock. */
  tokenVersion?: number;
  createdAt?: string;
}

export interface PosCashierSession {
  token: string;
  expiresAt: string;
  cashier: PosCashier;
}

export interface PosCashierSettings {
  businessId: string;
  requireCashierPin: boolean;
  cashierDiscountLimitBps: number;
}

export interface PosCashierListResponse {
  cashiers: PosCashier[];
  settings: PosCashierSettings;
}

export interface SalesOrderPayment {
  id: string;
  salesOrderId: string;
  paymentMethod: SplitTenderMethod;
  amountPaise: number;
  tenderedPaise?: number | null;
  changeReturnedPaise: number;
  paymentState: PaymentState;
  externalReference?: string | null;
  financeAccountId?: string | null;
  financeTransactionId?: string | null;
  customerPaymentId?: string | null;
  cashierId?: string | null;
  cashierName?: string | null;
  capturedAt?: string | null;
  failedReason?: string | null;
  createdAt: string;
}

export interface SalesReturnItem {
  id: string;
  salesReturnId: string;
  salesOrderItemId: string;
  productId?: string | null;
  productName: string;
  quantity: number;
  unitPricePaise: number;
  taxPaise: number;
  refundTotalPaise: number;
  restock: boolean;
}

export interface SalesReturn {
  id: string;
  businessId: string;
  organizationId: string;
  salesOrderId: string;
  creditNoteNumber: string;
  terminalPrefix: string;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  supplierStateName?: string | null;
  itcEligible?: boolean;
  roundOffPaise: number;
  totalRefundPaise: number;
  refundMethod: SalesReturnRefundMethod;
  financeTransactionId?: string | null;
  reason: string;
  cashierId?: string | null;
  cashierName?: string | null;
  overrideByCashierId?: string | null;
  overrideByCashierName?: string | null;
  status: 'COMPLETED' | 'VOIDED';
  createdAt: string;
  items: SalesReturnItem[];
}

export interface PosHeldOrderItem {
  productId?: string;
  otcItemId?: string;
  itemType?: 'inventory' | 'custom_otc';
  customName?: string;
  unitPricePaise?: number;
  gstRateBps?: number;
  taxInclusive?: boolean;
  barcode?: string;
  quantity: number;
}

export interface PosHeldOrder {
  id: string;
  businessId: string;
  organizationId: string;
  cashierId?: string | null;
  cashierName?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  holdLabel?: string | null;
  items: PosHeldOrderItem[];
  discountPaise: number;
  taxPaise: number;
  customerNotes?: string | null;
  status: 'HELD' | 'RESUMED' | 'CANCELLED';
  resumedOrderId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PosCustomer {
  id: string;
  organizationId: string;
  businessId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  taxStateName?: string | null;
  address?: string | null;
  creditLimitPaise?: number | null;
  outstandingCreditPaise: number;
  advanceBalancePaise: number;
  notes?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PosPaymentAllocation {
  id: string;
  customerPaymentId: string;
  salesOrderId: string;
  orderNumber?: string;
  invoiceNumber?: string | null;
  amountPaise: number;
  status: 'ACTIVE' | 'REVERSED';
  createdAt: string;
}

export interface PosCustomerPayment {
  id: string;
  organizationId: string;
  businessId: string;
  customerId: string;
  receiptNumber: string;
  documentType: 'ADVANCE_RECEIPT';
  terminalPrefix: string;
  paymentDate: string;
  amountPaise: number;
  tdsDeductedPaise?: number;
  allocatedPaise: number;
  unallocatedPaise: number;
  paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
  paymentState: PaymentState;
  externalReference?: string | null;
  financeAccountId?: string | null;
  financeTransactionId?: string | null;
  cashierId?: string | null;
  cashierName?: string | null;
  status: 'POSTED' | 'REVERSED';
  capturedAt?: string | null;
  failedReason?: string | null;
  notes?: string | null;
  createdAt: string;
  allocations?: PosPaymentAllocation[];
}

export interface PosCustomerLedgerResponse {
  customer: PosCustomer;
  openOrders: SalesOrder[];
  payments: PosCustomerPayment[];
}

export interface VendorBillPayment {
  id: string;
  vendorBillId: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
  paymentState: PaymentState;
  externalReference?: string | null;
  financeAccountId?: string | null;
  financeTransactionId?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface VendorBill {
  id: string;
  organizationId: string;
  businessId?: string | null;
  propertyId?: string | null;
  billNumber: string;
  vendorName: string;
  vendorGstin?: string | null;
  category: string;
  billDate: string;
  dueDate?: string | null;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  supplierStateName?: string | null;
  itcEligible?: boolean;
  roundOffPaise: number;
  totalPaise: number;
  paidPaise: number;
  amountDuePaise: number;
  paymentStatus: VendorBillPaymentStatus;
  notes?: string | null;
  createdAt: string;
  payments?: VendorBillPayment[];
}

export interface SalesOrder {
  id: string;
  businessId: string;
  orderNumber: string;
  invoiceNumber?: string | null;
  documentType?: OrderDocumentType;
  terminalPrefix?: string;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  roundOffPaise?: number;
  totalPaise: number;
  paidPaise?: number;
  amountDuePaise?: number;
  returnedPaise?: number;
  paymentStatus?: OrderPaymentStatus;
  paymentMethod: OrderPaymentMethod;
  cashTenderedPaise?: number;
  changeReturnedPaise?: number;
  status: 'COMPLETED' | 'VOIDED';
  voidedAt?: string | null;
  voidReason?: string | null;
  financeTransactionId?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerNotes?: string;
  clientIdempotencyKey?: string | null;
  discountReason?: string | null;
  priceOverrideReason?: string | null;
  cashierId?: string | null;
  cashierName?: string | null;
  overrideByCashierId?: string | null;
  overrideByCashierName?: string | null;
  voidOverrideByCashierId?: string | null;
  voidOverrideByCashierName?: string | null;
  shiftId?: string | null;
  receiptPrintCount?: number;
  lastPrintedAt?: string | null;
  createdAt: string;
  items: SalesOrderItem[];
  payments?: SalesOrderPayment[];
  returns?: SalesReturn[];
}

export interface GstTaxSummaryLine {
  hsnSacCode: string | null;
  gstRateBps: number;
  taxableValueRupees: string;
  cgstRupees: string;
  sgstRupees: string;
  igstRupees: string;
  totalTaxRupees: string;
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
  roundOffRupees?: string;
  totalRupees: string;
  paidRupees?: string;
  amountDueRupees?: string;
  paymentStatus?: OrderPaymentStatus;
  paymentMethod: OrderPaymentMethod;
  payments?: Array<{
    paymentMethod: SplitTenderMethod;
    amountRupees: string;
    paymentState: PaymentState;
    externalReference?: string | null;
  }>;
  cashTenderedRupees?: string;
  changeReturnedRupees?: string;
  invoiceNumber: string;
  documentType?: OrderDocumentType;
  documentTitle?: string;
  terminalPrefix?: string;
  isTaxInvoice: boolean;
  sellerGstin: string | null;
  sellerAddress: string | null;
  placeOfSupply: string | null;
  cgstRupees: string;
  sgstRupees: string;
  igstRupees: string;
  taxSummary: GstTaxSummaryLine[];
  amountInWords: string;
  cashierName?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  orderId?: string;
  printCount?: number;
  isDuplicate?: boolean;
  lastPrintedAt?: string | null;
}

export type PosShiftStatus = 'OPEN' | 'CLOSED';

export interface PosShift {
  id: string;
  businessId: string;
  organizationId: string;
  shiftNumber: string;
  terminalLabel: string;
  openedByCashierId?: string | null;
  openedByCashierName?: string | null;
  closedByCashierId?: string | null;
  closedByCashierName?: string | null;
  openedByUserId?: string | null;
  closedByUserId?: string | null;
  openingFloatPaise: number;
  expectedCashPaise: number;
  countedCashPaise?: number | null;
  variancePaise?: number | null;
  cashSalesPaise: number;
  upiSalesPaise: number;
  cardSalesPaise: number;
  creditSalesPaise: number;
  cashCollectionsPaise: number;
  cashRefundsPaise: number;
  cashExpensesPaise: number;
  cashVendorPaymentsPaise: number;
  status: PosShiftStatus;
  openingNotes?: string | null;
  closingNotes?: string | null;
  openedAt: string;
  closedAt?: string | null;
}

export interface PosShiftListResponse {
  activeShift: PosShift | null;
  shifts: PosShift[];
}

export interface PrintReceiptAck {
  orderId: string;
  orderNumber: string;
  receiptPrintCount: number;
  isDuplicate: boolean;
  lastPrintedAt: string;
  attemptOutcome?: 'RESERVED' | 'SUCCEEDED' | 'FAILED' | null;
}

export interface CashDrawerKickAck {
  businessId: string;
  kickedAt: string;
  reason: string;
  cashierName?: string | null;
  outcome?: 'SUCCEEDED' | 'FAILED';
}

export interface PosDailySummary {
  businessId: string;
  businessName: string;
  date: string;
  timezone: 'Asia/Kolkata';
  completedOrdersCount: number;
  voidedOrdersCount: number;
  grossSubtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  netSalesPaise: number;
  voidedTotalPaise: number;
  byPaymentMethod: Record<PaymentMethod, { count: number; totalPaise: number }>;
  byItem: Array<{
    productName: string;
    itemType: 'inventory' | 'custom_otc';
    quantitySold: number;
    revenuePaise: number;
    taxPaise: number;
  }>;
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
  idProofMasked?: string | null;
  idProofLast4?: string | null;
  hasIdProof?: boolean;
  permanentAddress?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  notes?: string | null;
  taxId?: string | null;
  taxStateName?: string | null;
  status: TenantStatus;
  activeLeaseCount?: number;
  outstandingPaise?: number;
  createdAt: string;
  updatedAt: string;
}

export type LeaseType = 'residential' | 'commercial';
export type LeaseBillingFrequency = 'monthly' | 'quarterly' | 'annual';
export type LeaseBillingTiming = 'prepaid' | 'postpaid';
export type LeaseStatus =
  | 'draft'
  | 'active'
  | 'expired'
  | 'terminated'
  | 'renewed'
  | 'void';

export type LeaseAuditAction =
  | 'created'
  | 'updated'
  | 'activated'
  | 'expired'
  | 'terminated'
  | 'renewed'
  | 'voided'
  | 'deposit_recorded';

export interface LeaseAuditDiffValue {
  from: unknown;
  to: unknown;
}

export interface LeaseAuditLog {
  id: string;
  leaseId: string;
  action: LeaseAuditAction;
  actorUserId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  reason?: string | null;
  changes: Record<string, LeaseAuditDiffValue>;
  createdAt: string;
}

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
  billingTiming: LeaseBillingTiming;
  changeReason?: string | null;
  changedBy?: string | null;
  changedByName?: string | null;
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
  billingTiming: LeaseBillingTiming;
  gracePeriodDays: number;
  escalationPercentBps: number;
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  tdsRateBps?: number;
  status: LeaseStatus;
  terminationDate?: string | null;
  terminationReason?: string | null;
  voidedAt?: string | null;
  voidedBy?: string | null;
  voidReason?: string | null;
  notes?: string | null;
  canEditIdentity?: boolean;
  canVoid?: boolean;
  spaces?: LeaseSpace[];
  termHistory?: LeaseTermHistory[];
  depositTransactions?: DepositTransaction[];
  auditLogs?: LeaseAuditLog[];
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
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  taxablePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  taxPaise?: number;
  tdsRateBps?: number;
  tdsPaise?: number;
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

export interface BulkVoidChargesResult {
  voidedCount: number;
  charges: RentCharge[];
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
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
  tdsDeductedPaise?: number;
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
export type FinanceDomain = 'property' | 'business' | 'all';
export type FinanceSourceType =
  | 'manual'
  | 'rent_payment'
  | 'pos_sale'
  | 'pos_payment'
  | 'pos_customer_payment'
  | 'pos_refund'
  | 'shop_expense'
  | 'vendor_payment'
  | 'lodge_payment'
  | 'dorm_payment'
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
  domain: FinanceDomain;
  propertyId?: string | null;
  directIncomePaise: number;
  refundsPaise: number;
  rentIncomePaise: number;
  posSalesIncomePaise: number;
  lodgeIncomePaise: number;
  dormIncomePaise: number;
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
  domain: FinanceDomain;
  propertyId?: string | null;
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
  lodgePayments: {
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
      guestName: string;
      reservationNumber: string;
      roomIdentifier: string;
      amountPaise: number;
      paymentMethod: RentPaymentMethod;
    }>;
  };
  dormPayments: {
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
      residentName: string;
      allocationNumber: string;
      bedIdentifier: string;
      amountPaise: number;
      paymentMethod: RentPaymentMethod;
    }>;
  };
  deposits: {
    receivedPaise: number;
    refundedPaise: number;
    deductedPaise: number;
    netHeldPaise: number;
  };
}

// --- Phase 4: Lodge / Guesthouse ---

export type LodgeRoomCategory = 'standard' | 'deluxe' | 'suite' | 'family' | 'single' | 'double';
export type LodgeOperationalStatus = 'available' | 'occupied' | 'maintenance';
export type LodgeHousekeepingStatus = 'clean' | 'dirty' | 'inspecting' | 'out_of_order';
export type LodgeReservationStatus =
  | 'confirmed'
  | 'checked_in'
  | 'checked_out'
  | 'cancelled'
  | 'no_show';
export type LodgeChargeType =
  | 'room_tariff'
  | 'extra_bed'
  | 'food_beverage'
  | 'laundry'
  | 'damage'
  | 'discount'
  | 'other';

export interface LodgeRoom {
  id: string;
  organizationId: string;
  businessId?: string | null;
  spaceId: string | null;
  roomNumber?: string | null;
  roomName?: string | null;
  spaceIdentifier: string;
  spaceDisplayName: string;
  propertyId: string | null;
  propertyName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floorId: string | null;
  floorName: string | null;
  roomCategory: LodgeRoomCategory;
  bedCount: number;
  maxOccupancy: number;
  baseNightlyRatePaise: number;
  isSellable: boolean;
  operationalStatus: LodgeOperationalStatus;
  housekeepingStatus: LodgeHousekeepingStatus;
  amenities?: string | null;
  notes?: string | null;
  activeReservationId?: string | null;
  activeGuestName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LodgeGuest {
  id: string;
  organizationId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  idProofType?: string | null;
  idProofNumber?: string | null;
  idProofMasked?: string | null;
  idProofLast4?: string | null;
  hasIdProof?: boolean;
  address?: string | null;
  nationality?: string | null;
  taxId?: string | null;
  taxStateName?: string | null;
  notes?: string | null;
  status: 'active' | 'inactive';
  totalStaysCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type LodgeReservationGuestRole = 'primary' | 'co_guest' | 'child';

export type LodgeReservationAuditAction =
  | 'created'
  | 'updated'
  | 'checked_in'
  | 'check_in_reverted'
  | 'extended'
  | 'checked_out'
  | 'cancelled'
  | 'no_show'
  | 'guest_added'
  | 'guest_removed'
  | 'charge_added'
  | 'charge_voided'
  | 'payment_recorded'
  | 'payment_reversed';

export interface LodgeReservationGuest {
  id: string;
  organizationId: string;
  reservationId: string;
  guestId: string;
  isPrimary: boolean;
  guestRole: LodgeReservationGuestRole;
  notes?: string | null;
  addedBy?: string | null;
  createdAt: string;
  guestName: string;
  guestPhone?: string | null;
  guestEmail?: string | null;
  idProofType?: string | null;
  idProofNumber?: string | null;
  idProofMasked?: string | null;
  idProofLast4?: string | null;
  hasIdProof?: boolean;
  nationality?: string | null;
  address?: string | null;
  documentCount?: number;
}

export interface LodgeReservationAuditLog {
  id: string;
  organizationId: string;
  reservationId: string;
  action: LodgeReservationAuditAction;
  actorUserId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  reason?: string | null;
  changes: Record<string, unknown>;
  createdAt: string;
}

export interface LodgeCharge {
  id: string;
  organizationId: string;
  reservationId: string;
  guestId: string;
  chargeDate: string;
  chargeType: LodgeChargeType;
  description: string;
  quantity: number;
  unitAmountPaise: number;
  totalPaise: number;
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  taxablePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  taxPaise?: number;
  status: 'posted' | 'void';
  voidReason?: string | null;
  voidedAt?: string | null;
  voidedBy?: string | null;
  replacesChargeId?: string | null;
  sourceEvent?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface LodgePayment {
  id: string;
  organizationId: string;
  reservationId: string;
  guestId: string;
  receiptNumber: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethod: RentPaymentMethod;
  referenceNumber?: string | null;
  status: 'posted' | 'reversed';
  reversedAt?: string | null;
  reversalReason?: string | null;
  reversedBy?: string | null;
  recordedBy?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface LodgeReservation {
  id: string;
  organizationId: string;
  reservationNumber: string;
  roomId: string;
  spaceId?: string;
  roomIdentifier?: string;
  roomDisplayName?: string;
  propertyName?: string;
  guestId: string;
  guestName?: string;
  guestPhone?: string | null;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  adultsCount: number;
  childrenCount: number;
  nightlyRatePaise: number;
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  status: LodgeReservationStatus;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  notes?: string | null;
  totalChargesPaise: number;
  totalPaymentsPaise: number;
  balanceDuePaise: number;
  registeredGuestsCount?: number;
  missingGuestIdCount?: number;
  guests?: LodgeReservationGuest[];
  auditLogs?: LodgeReservationAuditLog[];
  charges?: LodgeCharge[];
  payments?: LodgePayment[];
  createdAt: string;
  updatedAt: string;
}

export interface LodgeSummary {
  asOfDate: string;
  timezone: 'Asia/Kolkata';
  totalRooms: number;
  sellableRooms: number;
  availableRooms: number;
  occupiedRooms: number;
  maintenanceRooms: number;
  dirtyRooms: number;
  occupancyPercent: number;
  arrivalsTodayCount: number;
  departuresTodayCount: number;
  inHouseCount: number;
  confirmedUpcomingCount: number;
  collectedThisMonthPaise: number;
  totalOutstandingFolioPaise: number;
}

// --- Phase 5: Dormitory ---

export type DormBedType = 'single' | 'lower_bunk' | 'upper_bunk';
export type DormGenderPolicy = 'mixed' | 'male' | 'female';
export type DormOperationalStatus = 'available' | 'occupied' | 'maintenance';
export type DormHousekeepingStatus = 'clean' | 'dirty' | 'out_of_order';
export type DormBillingCycle = 'monthly' | 'weekly' | 'daily';
export type DormAllocationStatus =
  | 'reserved'
  | 'active'
  | 'checked_out'
  | 'transferred'
  | 'cancelled';
export type DormFeeChargeType =
  | 'bed_fee'
  | 'prorated_fee'
  | 'late_fee'
  | 'mess_utility'
  | 'discount'
  | 'other';

export interface DormRoom {
  id: string;
  organizationId: string;
  businessId?: string | null;
  spaceId: string | null;
  roomNumber?: string | null;
  roomName?: string | null;
  roomLabel: string;
  spaceIdentifier?: string;
  spaceDisplayName?: string;
  propertyId: string | null;
  propertyName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floorId: string | null;
  floorName: string | null;
  genderPolicy: DormGenderPolicy;
  operationalStatus: DormOperationalStatus;
  housekeepingStatus: DormHousekeepingStatus;
  bedCount: number;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DormBed {
  id: string;
  organizationId: string;
  businessId?: string | null;
  spaceId: string | null;
  dormRoomId: string;
  bedIdentifier?: string | null;
  bedName?: string | null;
  spaceIdentifier: string;
  spaceDisplayName: string;
  propertyId: string | null;
  propertyName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floorId: string | null;
  floorName: string | null;
  roomNumber?: string | null;
  roomName?: string | null;
  roomLabel: string;
  bedType: DormBedType;
  genderPolicy: DormGenderPolicy;
  monthlyFeePaise: number;
  weeklyFeePaise: number;
  dailyFeePaise: number;
  securityDepositPaise: number;
  isSellable: boolean;
  operationalStatus: DormOperationalStatus;
  housekeepingStatus: DormHousekeepingStatus;
  notes?: string | null;
  activeAllocationId?: string | null;
  activeResidentName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DormResident {
  id: string;
  organizationId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  idProofType?: string | null;
  idProofNumber?: string | null;
  idProofMasked?: string | null;
  idProofLast4?: string | null;
  hasIdProof?: boolean;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  guardianOrOrg?: string | null;
  permanentAddress?: string | null;
  notes?: string | null;
  status: 'active' | 'inactive';
  activeAllocationId?: string | null;
  activeBedIdentifier?: string | null;
  totalAllocationsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type DormAllocationAuditAction =
  | 'created'
  | 'updated'
  | 'moved_in'
  | 'move_in_reverted'
  | 'extended'
  | 'transferred'
  | 'moved_out'
  | 'cancelled'
  | 'charge_added'
  | 'charge_voided'
  | 'payment_recorded'
  | 'payment_reversed'
  | 'deposit_recorded';

export interface DormAllocationAuditLog {
  id: string;
  organizationId: string;
  allocationId: string;
  action: DormAllocationAuditAction;
  actorUserId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  reason?: string | null;
  changes: Record<string, unknown>;
  createdAt: string;
}

export interface DormFeeCharge {
  id: string;
  organizationId: string;
  allocationId: string;
  residentId: string;
  chargeNumber: string;
  chargeType: DormFeeChargeType;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  baseAmountPaise: number;
  adjustmentPaise: number;
  netAmountPaise: number;
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  taxablePaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  taxPaise?: number;
  paidAmountPaise: number;
  balancePaise: number;
  isOverdue: boolean;
  status: 'pending' | 'partially_paid' | 'paid' | 'waived' | 'void';
  voidReason?: string | null;
  voidedAt?: string | null;
  voidedBy?: string | null;
  replacesChargeId?: string | null;
  sourceEvent?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DormPayment {
  id: string;
  organizationId: string;
  allocationId: string;
  residentId: string;
  receiptNumber: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethod: RentPaymentMethod;
  referenceNumber?: string | null;
  status: 'posted' | 'reversed';
  reversedAt?: string | null;
  reversalReason?: string | null;
  reversedBy?: string | null;
  recordedBy?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface DormDepositTransaction {
  id: string;
  organizationId: string;
  allocationId: string;
  residentId: string;
  transactionType: 'received' | 'refunded' | 'deducted';
  amountPaise: number;
  transactionDate: string;
  paymentMethod: RentPaymentMethod;
  referenceNumber?: string | null;
  notes?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface DormAllocation {
  id: string;
  organizationId: string;
  allocationNumber: string;
  bedId: string;
  spaceId?: string;
  businessId?: string | null;
  propertyId?: string | null;
  bedIdentifier?: string;
  roomLabel?: string;
  propertyName?: string;
  residentId: string;
  residentName?: string;
  residentPhone?: string | null;
  previousAllocationId?: string | null;
  startDate: string;
  endDate?: string | null;
  billingCycle: DormBillingCycle;
  feeAmountPaise: number;
  securityDepositPaise: number;
  depositPaidPaise: number;
  dueDay: number;
  sacCode?: string | null;
  gstRateBps?: number;
  taxInclusive?: boolean;
  status: DormAllocationStatus;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  transferReason?: string | null;
  cancellationReason?: string | null;
  notes?: string | null;
  totalChargesPaise: number;
  totalPaymentsPaise: number;
  balanceDuePaise: number;
  residentIdProofType?: string | null;
  residentIdProofNumber?: string | null;
  residentIdProofMasked?: string | null;
  residentDocumentCount?: number;
  missingResidentId?: boolean;
  auditLogs?: DormAllocationAuditLog[];
  charges?: DormFeeCharge[];
  payments?: DormPayment[];
  depositTransactions?: DormDepositTransaction[];
  createdAt: string;
  updatedAt: string;
}

export interface DormitorySummary {
  asOfDate: string;
  timezone: 'Asia/Kolkata';
  totalBeds: number;
  sellableBeds: number;
  availableBeds: number;
  occupiedBeds: number;
  maintenanceBeds: number;
  dirtyBeds: number;
  occupancyPercent: number;
  activeResidentsCount: number;
  reservedAllocationsCount: number;
  totalDueFeesPaise: number;
  overdueFeesPaise: number;
  collectedThisMonthPaise: number;
  depositsHeldPaise: number;
}

// --- Modular Workspaces, Roles, Scoped Access & Invitations ---

export type AppModuleKey =
  | 'properties'
  | 'businesses'
  | 'tenancy'
  | 'pos'
  | 'lodge'
  | 'dormitory'
  | 'finance'
  | 'hotel';

export const ALL_APP_MODULES: AppModuleKey[] = [
  'properties',
  'businesses',
  'tenancy',
  'pos',
  'lodge',
  'dormitory',
  'finance',
  'hotel',
];

export type OnboardingPreset =
  | 'pos_only'
  | 'rentals'
  | 'lodge'
  | 'dormitory'
  | 'hotel'
  | 'full';
export type MemberRole = 'owner' | 'partner' | 'manager' | 'accountant' | 'staff';
export type AccessLevel = 'read' | 'operate' | 'manage';
export type ScopeType = 'organization' | 'business' | 'property';

export type InviteRoleTemplate =
  | 'co_owner'
  | 'business_partner'
  | 'pos_cashier'
  | 'lodge_desk'
  | 'dorm_desk'
  | 'hotel_front_desk'
  | 'hotel_housekeeping'
  | 'hotel_night_auditor'
  | 'rental_manager'
  | 'accountant'
  | 'custom';

export interface MemberScope {
  id: string;
  module: AppModuleKey;
  scopeType: ScopeType;
  scopeId?: string | null;
  accessLevel: AccessLevel;
}

export interface WorkspaceMembership {
  organizationId: string;
  organizationName: string;
  role: MemberRole;
  isPrimaryOwner: boolean;
  enabledModules: AppModuleKey[];
  onboardingPreset?: OnboardingPreset | null;
  onboardingCompleted: boolean;
  hideCostProfit?: boolean;
  scopes: MemberScope[];
}

export interface OrganizationSettings {
  id: string;
  name: string;
  enabledModules: AppModuleKey[];
  onboardingPreset?: OnboardingPreset | null;
  onboardingCompleted: boolean;
  role: MemberRole;
  isPrimaryOwner: boolean;
  scopes: MemberScope[];
  createdBusinessId?: string | null;
}

/** Quota tier keys (P0.3); mirrors apps/api/src/quotas/quota.constants.ts. */
export type OrgPlan = 'free' | 'starter' | 'pro';

export interface PlanLimits {
  properties: number | null;
  spaces: number | null;
  seats: number | null;
  posOrdersPerMonth: number | null;
  storageMb: number | null;
}

export interface ResourceUsage {
  used: number | null;
  limit: number | null;
}

/** Response of GET /organizations/current/usage (settings usage meters). */
export interface OrgUsage {
  plan: OrgPlan;
  propertyPlan: OrgPlan;
  posPlan: OrgPlan;
  billingExempt: boolean;
  limits: PlanLimits;
  usage: {
    properties: ResourceUsage;
    spaces: ResourceUsage;
    seats: ResourceUsage & { pendingInvites: number };
    posOrdersPerMonth: ResourceUsage & { month: string };
    storageMb: ResourceUsage & { tracked: boolean; usedBytes?: number };
  };
}

export type FunnelEventName =
  | 'signup_approved'
  | 'onboarding_completed'
  | 'demo_seeded'
  | 'first_property_created'
  | 'first_business_created'
  | 'first_tenant_or_lease_created'
  | 'first_pos_product_created'
  | 'first_rent_payment_recorded'
  | 'first_pos_checkout_completed';

export interface ActivationFunnelSummary {
  signupApproved: number;
  onboardingCompleted: number;
  demoSeeded: number;
  firstPropertyOrBusiness: number;
  firstCatalogOrLease: number;
  firstRentOrSale: number;
}

export interface AdminFunnelOrganization {
  organizationId: string;
  organizationName: string;
  onboardingPreset: string | null;
  demoSeededAt: string | null;
  createdAt: string;
  milestones: Partial<Record<FunnelEventName, string>>;
}

export interface AdminFunnelResponse {
  generatedAt: string;
  summary: ActivationFunnelSummary;
  organizations: PaginatedResult<AdminFunnelOrganization>;
}

/** Platform-wide aggregates for the superadmin overview (P1.4). */
export interface AdminOverview {
  generatedAt: string;
  organizations: {
    total: number;
    byPlan: { free: number; starter: number; pro: number };
    billingExempt: number;
    createdLast30Days: number;
  };
  accounts: { pending: number; approved: number; revoked: number };
  platformTotals: {
    properties: number;
    spaces: number;
    activeSeats: number;
    posOrdersThisMonth: number;
    databaseSizeBytes: number;
  };
  moduleAdoption: {
    rentals: number;
    lodge: number;
    dormitory: number;
    pos: number;
  };
  quotaRisk: {
    organizationsAtLimit: number;
    byResource: {
      properties: number;
      spaces: number;
      seats: number;
      posOrdersPerMonth: number;
    };
  };
  activationFunnel: ActivationFunnelSummary;
}

export interface EffectiveAuditRetention {
  configuredDays: number | null;
  effectiveDays: number;
  planDefaultDays: number;
  planMaxDays: number;
  globalMaxDays: number;
}

/** One row of the platform-admin organizations & quotas console. */
export interface AdminOrganization {
  id: string;
  name: string;
  plan: OrgPlan;
  propertyPlan: OrgPlan;
  posPlan: OrgPlan;
  billingExempt: boolean;
  auditRetention?: EffectiveAuditRetention;
  limits: PlanLimits;
  usage: {
    properties: number;
    spaces: number;
    seats: number;
    posOrdersPerMonth: number;
  };
  createdAt: string;
  lastActiveAt: string | null;
}

export interface OrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  email: string | null;
  fullName: string | null;
  role: MemberRole;
  isPrimaryOwner: boolean;
  status: 'active' | 'disabled';
  hideCostProfit?: boolean;
  scopes: MemberScope[];
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationInvitation {
  id: string;
  organizationId: string;
  organizationName?: string;
  email: string;
  invitedRole: MemberRole;
  roleTemplate: InviteRoleTemplate;
  scopes: Array<{
    module: AppModuleKey;
    scopeType: ScopeType;
    scopeId?: string | null;
    accessLevel: AccessLevel;
  }>;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  invitedBy: string;
  acceptedBy?: string | null;
  acceptedAt?: string | null;
  createdAt: string;
}

export interface CreateInvitationResponse {
  invitation: OrganizationInvitation;
  inviteUrl: string;
  whatsappShareUrl: string;
  emailSent: boolean;
  emailNote: string;
}

export interface InvitationPreview {
  id: string;
  organizationId: string;
  organizationName: string;
  maskedEmail: string;
  invitedRole: MemberRole;
  roleTemplate: InviteRoleTemplate;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
}

export type SupportTicketStatus =
  | 'open'
  | 'in_progress'
  | 'resolved'
  | 'closed';

export interface SupportTicket {
  id: string;
  organizationId: string;
  userId: string;
  email: string | null;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  route: string | null;
  appVersion: string | null;
  correlationId: string | null;
  consentSupportAccess: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSupportTicketInput {
  subject: string;
  message: string;
  route?: string;
  consentSupportAccess?: boolean;
}

export interface ActiveSessionInfo {
  id?: string;
  sessionId: string | null;
  sessionLabel?: string | null;
  userId: string;
  email: string | null;
  userAgent: string | null;
  ip: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  lastSeenAt?: string | null;
  current: boolean;
}

export interface ActiveSessionsResponse {
  currentSession: ActiveSessionInfo;
  sessions: ActiveSessionInfo[];
  otherSessionsListable: boolean;
  limitation: string;
}

export interface RevokeOtherSessionsResponse {
  revoked: boolean;
  scope: 'others';
  revokedCount?: number;
}

export interface RevokeSessionResponse {
  revoked: boolean;
  sessionId: string;
}

export interface SelfPurgeOrganizationPayload {
  confirmOrganizationName: string;
  acknowledgeBackupDownloaded: boolean;
  backupExportId?: string;
  reason?: string;
  totpCode?: string;
  recoveryCode?: string;
  deleteAuthUserIfOrphan?: boolean;
}

export interface SelfPurgeOrganizationResult {
  purgedOrganizationId: string;
  purgedOrganizationName: string;
  storageObjectsAttempted: number;
  storageObjectsDeleted: number;
  storageWarnings: string[];
  authAccountDeleted: boolean;
  authAccountWarning: string | null;
  subscriptionCancellation: 'not_applicable';
}

export type OrganizationExportStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed';

export interface OrganizationExport {
  id: string;
  organizationId: string;
  requestedBy: string;
  jobId: string | null;
  status: OrganizationExportStatus;
  bucketName: string;
  objectPath: string | null;
  byteSize: number | null;
  rowCounts: Record<string, number>;
  error: string | null;
  progressTables?: number;
  totalTables?: number;
  attempts?: number;
  startedAt?: string | null;
  downloadedAt?: string | null;
  downloadUrl?: string | null;
  expiresInSeconds?: number;
  createdAt: string;
  completedAt: string | null;
}

export type DemoMode = 'full' | 'property' | 'pos';

export interface DemoCounts {
  properties: number;
  spaces: number;
  businesses: number;
  products: number;
  otcItems: number;
  tenants: number;
  leases: number;
  rentCharges: number;
  lodgeRooms: number;
  dormBeds: number;
}

export interface OnboardingChecklistStatus {
  hasProperty: boolean;
  hasSpace: boolean;
  hasBusiness: boolean;
  hasTenantOrLease: boolean;
  hasRentPayment: boolean;
  hasPosProduct: boolean;
  hasPosCheckout: boolean;
}

export interface DemoStatus {
  demoSeeded: boolean;
  demoSeededAt: string | null;
  demoMode: DemoMode | null;
  counts: DemoCounts;
  checklist: OnboardingChecklistStatus;
}

export interface DemoSeedResult extends DemoStatus {
  seededNow: boolean;
}

export interface DemoResetResult extends DemoStatus {
  removedCount: number;
  archivedCount: number;
  /** Tracked sample records that could neither be removed nor archived. */
  residualCount: number;
}

export type ImportEntityType =
  | 'properties'
  | 'buildings'
  | 'spaces'
  | 'tenants'
  | 'leases'
  | 'products';

export type ImportFileFormat = 'csv' | 'xlsx';
export type ImportDuplicateMode = 'skip_existing' | 'upsert';
export type ImportStockMode = 'set' | 'add';

export interface ImportRowError {
  rowNumber: number;
  identifier?: string;
  field?: string;
  message: string;
}

export interface ImportPreviewRow {
  rowNumber: number;
  action: 'create' | 'update' | 'skip' | 'error';
  identifier: string;
  summary: string;
  error?: string;
}

export interface ImportQuotaSummary {
  resource: 'properties' | 'spaces' | null;
  used: number;
  limit: number | null;
  requestedNew: number;
  exceeded: boolean;
}

export interface ImportExecutionResult {
  entityType: ImportEntityType;
  format: ImportFileFormat;
  dryRun: boolean;
  mode: ImportDuplicateMode;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: ImportRowError[];
  previewRows: ImportPreviewRow[];
  quotaCheck: ImportQuotaSummary | null;
}

export interface ImportTemplateMetadata {
  entityType: ImportEntityType;
  stepOrder: number;
  label: string;
  description: string;
  requiredModule: AppModuleKey;
  dependsOn: ImportEntityType[];
  requiredColumns: string[];
  optionalColumns: string[];
  sampleCsv: string;
}

export const DOCUMENT_ENTITY_TYPES = [
  'tenant_kyc',
  'lease',
  'lodge_guest_id',
  'dorm_resident_id',
  'expense_receipt',
  'vendor_bill',
  'support_ticket',
  'general',
] as const;
export type DocumentEntityType = (typeof DOCUMENT_ENTITY_TYPES)[number];

export const DOCUMENT_CATEGORIES = [
  'aadhaar_kyc',
  'pan_kyc',
  'signed_agreement',
  'passport_visa',
  'form_c_id',
  'bill_receipt',
  'screenshot',
  'other',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export type VaultDocumentStatus = 'pending_upload' | 'active' | 'deleted';

export interface VaultDocument {
  id: string;
  organizationId: string;
  entityType: DocumentEntityType;
  entityId: string | null;
  category: DocumentCategory;
  title: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256: string | null;
  status: VaultDocumentStatus;
  uploadedBy: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  downloadUrl?: string | null;
}

export interface DocumentUploadIntent {
  document: VaultDocument;
  uploadUrl: string;
  expiresInSeconds: number;
}

export interface DocumentDownloadLink {
  documentId: string;
  fileName: string;
  mimeType: string;
  downloadUrl: string;
  expiresInSeconds: number;
}

export const AUDIT_CATEGORIES = [
  'auth',
  'quota',
  'admin',
  'export',
  'support',
  'impersonation',
  'member',
  'onboarding',
  'import',
  'tenancy',
  'pos',
  'billing',
  'document',
  'notification',
  'organization',
  'system',
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export interface AuditLogEntry {
  id: string;
  organizationId: string | null;
  category: string;
  action: string;
  actorUserId: string | null;
  actorEmail: string | null;
  impersonatorUserId: string | null;
  impersonationId: string | null;
  resourceType: string | null;
  resourceId: string | null;
  correlationId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/** Shared retention preset choices for owner viewer + platform admin UI. */
export const AUDIT_RETENTION_PRESET_DAYS = [7, 14, 30, 60, 90, 180, 365] as const;

export interface AuditRetentionSummary extends EffectiveAuditRetention {
  systemRetentionDays: number;
  totalRows: number;
  estimatedBytes: number;
  oldestEntryAt: string | null;
}

export interface AuditLogListResponse extends PaginatedResult<AuditLogEntry> {
  retention: AuditRetentionSummary;
}

export type AdminJobStatus = 'running' | 'succeeded' | 'failed' | 'skipped';

export interface AdminJobRow {
  id: string;
  jobName: string;
  status: AdminJobStatus;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}

export interface AdminJobRunResult {
  jobId?: string;
  jobName: string;
  idempotencyKey: string;
  status: 'succeeded' | 'failed' | 'skipped';
  reason?: 'disabled' | 'duplicate';
  existingStatus?: AdminJobStatus;
  result?: Record<string, unknown>;
  error?: string;
}

export interface AdminJobsListResponse {
  registeredJobs: string[];
  runs: AdminJobRow[];
}

export interface PurgeOrganizationInput {
  confirmOrganizationId: string;
  reason: string;
  totpCode?: string;
  recoveryCode?: string;
  allowBillingExempt?: boolean;
  deleteOrphanAuthUsers?: boolean;
}

export interface PurgeOrganizationResult {
  purgedOrganizationId: string;
  purgedOrganizationName: string;
  storageObjectsAttempted: number;
  storageObjectsDeleted: number;
  storageWarnings: string[];
  orphanUserIdsCount: number;
  authUsersDeleted: number;
  authUserWarnings: string[];
}

export const NOTIFICATION_TRIGGER_TYPES = [
  'rent_due',
  'rent_overdue',
  'rent_receipt',
  'lease_expiry',
  'lodge_confirmation',
  'lodge_checkout_reminder',
  'dorm_fee_due',
  'dorm_stay_end_reminder',
  'credit_reminder',
] as const;

export type NotificationTriggerType =
  (typeof NOTIFICATION_TRIGGER_TYPES)[number];

export const NOTIFICATION_CHANNELS = ['email', 'whatsapp_link'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_RECIPIENT_TYPES = [
  'tenant',
  'lodge_guest',
  'dorm_resident',
  'pos_customer',
] as const;
export type NotificationRecipientType =
  (typeof NOTIFICATION_RECIPIENT_TYPES)[number];

export const NOTIFICATION_STATUSES = [
  'pending',
  'sent',
  'prepared',
  'skipped',
  'failed',
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export interface NotificationSettings {
  organizationId: string;
  emailEnabled: boolean;
  whatsappLinksEnabled: boolean;
  rentDueReminderEnabled: boolean;
  rentDueDaysBefore: number;
  rentOverdueReminderEnabled: boolean;
  rentReceiptEmailEnabled: boolean;
  leaseExpiryAlertEnabled: boolean;
  leaseExpiryDaysBefore: number;
  lodgeConfirmationEnabled: boolean;
  lodgeCheckoutReminderEnabled: boolean;
  lodgeCheckoutDaysBefore: number;
  dormFeeReminderEnabled: boolean;
  dormStayEndReminderEnabled: boolean;
  dormStayEndDaysBefore: number;
  creditReminderEnabled: boolean;
  updatedAt: string | null;
}

export interface LodgeSettlementPreview {
  reservationId: string;
  asOfDate: string;
  bookedCheckOutDate: string;
  overstayNights: number;
  additionalChargePaise: number;
  totalChargesPaise: number;
  totalPaymentsPaise: number;
  balanceDuePaise: number;
}

export interface DormSettlementPreview {
  allocationId: string;
  moveOutDate: string;
  coveredThroughDate: string | null;
  uncoveredDays: number;
  additionalChargePaise: number;
  totalChargesPaise: number;
  totalPaymentsPaise: number;
  balanceDuePaise: number;
}

export interface NotificationLogEntry {
  id: string;
  organizationId: string;
  triggerType: NotificationTriggerType;
  channel: NotificationChannel;
  recipientType: NotificationRecipientType;
  recipientId: string;
  recipientName: string;
  recipientContact: string | null;
  entityType: string;
  entityId: string;
  subject: string | null;
  messagePreview: string;
  whatsappUrl: string | null;
  status: NotificationStatus;
  idempotencyKey: string;
  errorMessage: string | null;
  triggeredBy: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface SendNotificationInput {
  triggerType: NotificationTriggerType;
  channel: NotificationChannel;
  entityId: string;
}

export interface SendNotificationResult {
  log: NotificationLogEntry;
  whatsappUrl?: string | null;
  delivered?: boolean;
  skipped?: boolean;
  error?: string;
}

export type NotificationSweepResult = {
  mailConfigured: boolean;
  organizationsScanned: number;
  sent: number;
  skipped: number;
  failed: number;
};

export interface OrganizationTaxProfile {
  organizationId: string;
  organizationName: string;
  taxRegistrationNumber: string | null;
  taxLegalName: string | null;
  taxAddress: string | null;
  taxStateName: string | null;
}

export interface AccountingRateSlabRow {
  sourceModule: 'pos' | 'rent' | 'lodge' | 'dormitory';
  supplyCategory: 'b2b' | 'b2c' | 'credit_note';
  hsnSacCode: string | null;
  gstRateBps: number;
  invoiceCount: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  grossPaise: number;
}

export interface AccountingTaxTotals {
  invoiceCount: number;
  b2bCount: number;
  b2cCount: number;
  creditNoteCount: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  grossPaise: number;
  expectedTdsPaise: number;
  tdsDeductedPaise: number;
  financeIncomePaise: number;
  financeExpensePaise: number;
  vendorBillsTotalPaise: number;
}

export interface AccountingCompletenessWarning {
  code:
    | 'MISSING_ORG_STATE'
    | 'MISSING_BUSINESS_STATE'
    | 'MISSING_COUNTERPARTY_STATE'
    | 'MISSING_HSN_SAC'
    | 'INVALID_GSTIN_CHECK_DIGIT'
    | 'VENDOR_BILL_TAX_SPLIT_ESTIMATED';
  severity: 'warning' | 'info';
  message: string;
  count: number;
  affectedScope: 'organization' | 'pos' | 'rent' | 'lodge' | 'vendor_bills';
}

export interface AccountingItcNettingSummary {
  output: {
    igstPaise: number;
    cgstPaise: number;
    sgstPaise: number;
    totalPaise: number;
  };
  inputItc: {
    igstPaise: number;
    cgstPaise: number;
    sgstPaise: number;
    totalPaise: number;
    ineligibleTaxPaise: number;
    explicitSplitCount: number;
    estimatedFromTotalCount: number;
  };
  utilization: {
    igstToIgstPaise: number;
    igstToCgstPaise: number;
    igstToSgstPaise: number;
    cgstToCgstPaise: number;
    cgstToIgstPaise: number;
    sgstToSgstPaise: number;
    sgstToIgstPaise: number;
  };
  netCashPayable: {
    igstPaise: number;
    cgstPaise: number;
    sgstPaise: number;
    totalPaise: number;
  };
  itcCarryForward: {
    igstPaise: number;
    cgstPaise: number;
    sgstPaise: number;
    totalPaise: number;
  };
}

export interface AccountingTaxSummary {
  fromDate: string;
  toDate: string;
  taxProfile: OrganizationTaxProfile;
  totals: AccountingTaxTotals;
  slabs: AccountingRateSlabRow[];
  itcNetting?: AccountingItcNettingSummary;
  completenessWarnings?: AccountingCompletenessWarning[];
}

// --- Extended POS Additions ---
export const INVENTORY_REASON_CODES = [
  'expired',
  'damaged',
  'kitchen_waste',
  'spillage',
  'theft',
  'shrinkage',
  'count_variance',
  'supplier_return',
  'transfer',
  'receiving',
  'bom_deduction',
  'other',
] as const;
export type InventoryReasonCode = (typeof INVENTORY_REASON_CODES)[number];

export const SUPPLIER_TYPES = ['goods', 'service'] as const;
export type SupplierType = (typeof SUPPLIER_TYPES)[number];

export const DIET_TYPES = [
  'unspecified',
  'veg',
  'non_veg',
  'egg',
  'vegan',
] as const;
export type DietType = (typeof DIET_TYPES)[number];

export const POS_SLOT_TYPES = [
  'dine_in',
  'takeaway',
  'delivery',
  'room_service',
] as const;
export type PosSlotType = (typeof POS_SLOT_TYPES)[number];

export const KOT_STATUSES = [
  'queued',
  'preparing',
  'ready',
  'served',
  'cancelled',
] as const;
export type KotStatus = (typeof KOT_STATUSES)[number];

export const WEIGHTED_BARCODE_MODES = ['weight_grams', 'price_paise'] as const;
export type WeightedBarcodeMode = (typeof WEIGHTED_BARCODE_MODES)[number];

export interface Supplier {
  id: string;
  organizationId: string;
  businessId: string | null;
  name: string;
  supplierType: SupplierType;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  taxStateName: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockReceivingItem {
  id: string;
  receivingId: string;
  productId: string;
  productName?: string;
  quantityPacks: number;
  packMultiplier: number;
  baseUnitsAdded: number;
  unitCostPaise: number;
  lineTotalPaise: number;
  costHidden?: boolean;
}

export interface StockReceiving {
  id: string;
  organizationId: string;
  businessId: string;
  supplierId: string | null;
  supplierName?: string | null;
  receivingNumber: string;
  referenceNumber: string | null;
  receivedDate: string;
  paymentMethod: string | null;
  totalPaise: number;
  costHidden?: boolean;
  financeTransactionId: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  items?: StockReceivingItem[];
}

export interface ProductBarcodeAlias {
  id: string;
  organizationId: string;
  businessId: string;
  productId: string;
  barcode: string;
  packMultiplier: number;
  label: string | null;
  isPrimary: boolean;
  createdAt: string;
}

export interface InventoryAuditLine {
  id: string;
  sessionId: string;
  productId: string;
  productName?: string;
  sku?: string;
  expectedStock: number;
  countedStock: number;
  variance: number;
  unitCostPaise: number;
  costImpactPaise: number;
  costHidden?: boolean;
}

export interface InventoryAuditSession {
  id: string;
  organizationId: string;
  businessId: string;
  auditNumber: string;
  status: 'draft' | 'completed' | 'cancelled';
  notes: string | null;
  totalVarianceUnits: number;
  totalCostImpactPaise: number;
  costHidden?: boolean;
  createdBy: string | null;
  confirmedBy: string | null;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  lines?: InventoryAuditLine[];
}

export interface ProductBomItem {
  id: string;
  parentProductId: string;
  componentProductId: string;
  componentName?: string;
  componentStock?: number;
  componentQuantity: number;
}

export interface WeightedBarcodeRule {
  organizationId: string;
  businessId: string;
  enabled: boolean;
  prefix: string;
  mode: WeightedBarcodeMode;
  itemCodeDigits: number;
  valueDigits: number;
}

export interface PosCashMovement {
  id: string;
  shiftId: string;
  direction: 'in' | 'out';
  amountPaise: number;
  reason: string;
  cashierId: string | null;
  cashierName: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface BusinessDaypart {
  id: string;
  organizationId: string;
  businessId: string;
  name: string;
  startTime: string;
  endTime: string;
  sortOrder: number;
  isActive: boolean;
  activeNow?: boolean;
}

export interface PosServiceSlot {
  id: string;
  organizationId: string;
  businessId: string;
  name: string;
  slotType: PosSlotType;
  capacity: number;
  status: 'available' | 'occupied';
  sortOrder: number;
  isActive: boolean;
}

export interface KitchenTicketItem {
  id: string;
  ticketId: string;
  productId: string | null;
  otcItemId: string | null;
  itemName: string;
  quantity: number;
  prepNote: string | null;
  prepMinutes: number | null;
  spiceLevel: string | null;
  customerNote: string | null;
  status: KotStatus;
}

export interface KitchenTicket {
  id: string;
  organizationId: string;
  businessId: string;
  salesOrderId: string | null;
  heldOrderId: string | null;
  slotId: string | null;
  slotLabel: string | null;
  tradingDate: string;
  kotNumber: number;
  tokenNumber: string;
  serviceType: PosSlotType;
  status: KotStatus;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  cancelledAt: string | null;
  items: KitchenTicketItem[];
}

export interface PublicCafeMenuResponse {
  businessId: string;
  businessName: string;
  businessType: string;
  currency: string;
  timezone: string;
  locale: string;
  currentTimeLocal: string;
  dayparts: BusinessDaypart[];
  items: Array<{
    id: string;
    name: string;
    category: string;
    pricePaise: number;
    diet: DietType;
    prepNote: string | null;
    prepMinutes: number | null;
    spiceChoiceEnabled: boolean;
    daypartIds: string[];
    foodTags: string[];
    source: 'menu_item' | 'product';
    availableNow: boolean;
  }>;
}

export interface MoneyInvariantViolation {
  rule: string;
  entityType: 'sales_order' | 'product' | 'finance_transaction';
  recordId: string;
  expected: number;
  actual: number;
  message: string;
}

export interface MoneyInvariantReport {
  businessId: string;
  checkedAt: string;
  ok: boolean;
  violationCount: number;
  violations: MoneyInvariantViolation[];
}

// --- P3.4 Org Locale ---
export interface OrganizationLocaleSettings {
  organizationId: string;
  organizationName: string;
  defaultCurrency: string;
  timezone: string;
  locale: string;
}

// --- P2.8 Feature Flags ---
export const KNOWN_FEATURE_FLAG_KEYS = [
  'payment_links',
  'self_service_portal',
  'maintenance_tickets',
  'utility_submetering',
  'owner_digests',
  'custom_locale',
] as const;
export type FeatureFlagKey =
  | (typeof KNOWN_FEATURE_FLAG_KEYS)[number]
  | (string & {});

export interface FeatureFlagDefinition {
  key: string;
  name: string;
  description: string | null;
  defaultEnabled: boolean;
  killSwitch: boolean;
  rolloutPercent: number;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationFeatureFlagOverride {
  organizationId: string;
  flagKey: string;
  enabled: boolean;
  reason: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface FeatureFlagAdminView extends FeatureFlagDefinition {
  overrides: OrganizationFeatureFlagOverride[];
}

export interface ResolvedFeatureFlags {
  flags: Record<string, boolean>;
  details: Array<{
    key: string;
    name: string;
    enabled: boolean;
    source: 'kill_switch' | 'org_override' | 'rollout' | 'default';
  }>;
}

// --- P3.1 Maintenance & Housekeeping Tickets ---
export const MAINTENANCE_CATEGORIES = [
  'plumbing',
  'electrical',
  'hvac',
  'carpentry',
  'cleaning',
  'appliance',
  'security',
  'painting',
  'pest_control',
  'general',
] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

export const MAINTENANCE_PRIORITIES = [
  'low',
  'medium',
  'high',
  'urgent',
] as const;
export type MaintenancePriority = (typeof MAINTENANCE_PRIORITIES)[number];

export const MAINTENANCE_STATUSES = [
  'open',
  'assigned',
  'in_progress',
  'resolved',
  'closed',
  'cancelled',
] as const;
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

export const MAINTENANCE_REPORTER_TYPES = [
  'staff',
  'tenant',
  'lodge_guest',
  'dorm_resident',
] as const;
export type MaintenanceReporterType =
  (typeof MAINTENANCE_REPORTER_TYPES)[number];

export interface MaintenanceTicket {
  id: string;
  organizationId: string;
  ticketNumber: string;
  title: string;
  description: string | null;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  propertyId: string | null;
  propertyName?: string | null;
  spaceId: string | null;
  spaceLabel?: string | null;
  lodgeRoomId: string | null;
  dormBedId: string | null;
  businessId: string | null;
  businessName?: string | null;
  reportedByType: MaintenanceReporterType;
  reportedById: string | null;
  reportedByName: string | null;
  vendorName: string | null;
  vendorPhone: string | null;
  estimatedCostPaise: number;
  actualCostPaise: number;
  financeTransactionId: string | null;
  expensePostedAt: string | null;
  markCleanOnResolve: boolean;
  resolutionNotes: string | null;
  assignedAt: string | null;
  startedAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- P3.2 Utility Sub-Metering ---
export const UTILITY_METER_TYPES = [
  'electricity',
  'water',
  'gas',
  'internet',
  'other',
] as const;
export type UtilityMeterType = (typeof UTILITY_METER_TYPES)[number];

export const UTILITY_TARGET_TYPES = [
  'space',
  'lodge_room',
  'dorm_bed',
] as const;
export type UtilityTargetType = (typeof UTILITY_TARGET_TYPES)[number];

export const UTILITY_READING_STATUSES = [
  'recorded',
  'billed',
  'void',
] as const;
export type UtilityReadingStatus = (typeof UTILITY_READING_STATUSES)[number];

export interface UtilityMeter {
  id: string;
  organizationId: string;
  meterCode: string;
  meterType: UtilityMeterType;
  unitLabel: string;
  targetType: UtilityTargetType;
  spaceId: string | null;
  lodgeRoomId: string | null;
  dormBedId: string | null;
  targetLabel?: string | null;
  ratePerUnitPaise: number;
  fixedChargePaise: number;
  initialReadingMilli: number;
  lastReadingMilli: number;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UtilityReading {
  id: string;
  organizationId: string;
  meterId: string;
  meterCode?: string;
  meterType?: UtilityMeterType;
  unitLabel?: string;
  targetType?: UtilityTargetType;
  targetLabel?: string | null;
  periodStart: string;
  periodEnd: string;
  readingDate: string;
  previousReadingMilli: number;
  currentReadingMilli: number;
  consumptionMilli: number;
  ratePerUnitPaise: number;
  fixedChargePaise: number;
  amountPaise: number;
  status: UtilityReadingStatus;
  billedChargeType: 'rent_charge' | 'lodge_charge' | 'dorm_fee_charge' | null;
  billedChargeId: string | null;
  billedAt: string | null;
  notes: string | null;
  recordedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- P2.6 Payment Links ---
export const PAYMENT_LINK_PROVIDERS = [
  'upi_manual',
  'razorpay',
  'cashfree',
] as const;
export type PaymentLinkProvider = (typeof PAYMENT_LINK_PROVIDERS)[number];

export const PAYMENT_LINK_TARGET_TYPES = [
  'rent_charge',
  'lodge_reservation',
  'dorm_fee_charge',
] as const;
export type PaymentLinkTargetType = (typeof PAYMENT_LINK_TARGET_TYPES)[number];

export const PAYMENT_LINK_PAYER_TYPES = [
  'tenant',
  'lodge_guest',
  'dorm_resident',
] as const;
export type PaymentLinkPayerType = (typeof PAYMENT_LINK_PAYER_TYPES)[number];

export const PAYMENT_LINK_STATUSES = [
  'active',
  'paid',
  'expired',
  'cancelled',
] as const;
export type PaymentLinkStatus = (typeof PAYMENT_LINK_STATUSES)[number];

export interface OrganizationPaymentSettings {
  organizationId: string;
  upiId: string | null;
  upiPayeeName: string | null;
  defaultProvider: PaymentLinkProvider;
  defaultExpiryHours: number;
  razorpayConfigured: boolean;
  cashfreeConfigured: boolean;
}

export interface PaymentLink {
  id: string;
  organizationId: string;
  tokenPrefix: string;
  linkCode: string;
  provider: PaymentLinkProvider;
  providerLinkId: string | null;
  providerPaymentUrl: string | null;
  targetType: PaymentLinkTargetType;
  targetId: string;
  payerType: PaymentLinkPayerType;
  payerId: string;
  payerName: string;
  payerPhone: string | null;
  payerEmail: string | null;
  title: string;
  description: string | null;
  currency: string;
  amountPaise: number;
  upiId: string | null;
  upiPayeeName: string | null;
  upiIntentUrl: string | null;
  status: PaymentLinkStatus;
  referenceNumber: string | null;
  recordedPaymentId: string | null;
  expiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePaymentLinkResponse {
  link: PaymentLink;
  rawToken: string;
  publicUrl: string;
}

export interface PublicPaymentLinkView {
  linkCode: string;
  organizationName: string;
  provider: PaymentLinkProvider;
  providerPaymentUrl: string | null;
  targetType: PaymentLinkTargetType;
  payerName: string;
  title: string;
  description: string | null;
  currency: string;
  amountPaise: number;
  upiId: string | null;
  upiPayeeName: string | null;
  upiIntentUrl: string | null;
  qrSvg: string | null;
  status: PaymentLinkStatus;
  referenceNumber: string | null;
  expiresAt: string;
  paidAt: string | null;
}

// --- P2.7 Self-Service Portal ---
export const PORTAL_SUBJECT_TYPES = [
  'tenant',
  'lodge_guest',
  'dorm_resident',
] as const;
export type PortalSubjectType = (typeof PORTAL_SUBJECT_TYPES)[number];

export interface PortalAccessToken {
  id: string;
  organizationId: string;
  tokenPrefix: string;
  subjectType: PortalSubjectType;
  subjectId: string;
  subjectName: string;
  subjectEmail: string | null;
  subjectPhone: string | null;
  expiresAt: string;
  lastAccessedAt: string | null;
  revokedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface IssuePortalTokenResponse {
  token: PortalAccessToken;
  portalUrl: string;
  whatsappUrl: string | null;
  emailDelivered: boolean;
}

export interface PublicPortalSummary {
  organizationName: string;
  defaultCurrency: string;
  timezone: string;
  locale: string;
  subjectType: PortalSubjectType;
  subjectName: string;
  expiresAt: string | null;
  agreements: Array<{
    id: string;
    reference: string;
    startDate: string;
    endDate: string | null;
    ratePaise: number;
    status: string;
  }>;
  charges: Array<{
    id: string;
    number: string;
    type: string;
    periodStart: string;
    periodEnd: string;
    dueDate: string;
    amountPaise: number;
    paidPaise: number;
    status: string;
  }>;
  payments: Array<{
    id: string;
    receiptNumber: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethod: string;
    referenceNumber: string | null;
    status: string;
  }>;
  activePaymentLinks: Array<{
    linkCode: string;
    title: string;
    amountPaise: number;
    currency: string;
    upiId: string | null;
    upiPayeeName: string | null;
    upiIntentUrl: string | null;
    providerPaymentUrl: string | null;
    status: string;
    expiresAt: string | null;
  }>;
  tickets: Array<{
    id: string;
    ticketNumber: string;
    title: string;
    category: MaintenanceCategory;
    priority: MaintenancePriority;
    status: MaintenanceStatus;
    resolutionNotes: string | null;
    createdAt: string | null;
    resolvedAt: string | null;
  }>;
}

// --- P3.3 Owner Digests ---
export const OWNER_DIGEST_FREQUENCIES = ['weekly', 'monthly'] as const;
export type OwnerDigestFrequency = (typeof OWNER_DIGEST_FREQUENCIES)[number];

export interface OwnerDigestSettings {
  organizationId: string;
  enabled: boolean;
  frequency: OwnerDigestFrequency;
  dayOfWeek: number;
  dayOfMonth: number;
  sendHourLocal: number;
  recipientEmails: string[];
  includePosRevenue: boolean;
  includeMaintenance: boolean;
  includeExpenses: boolean;
  lastSentAt: string | null;
}

export interface OwnerDigestSummary {
  periodStart: string;
  periodEnd: string;
  currency: string;
  timezone: string;
  rentCollectedPaise: number;
  lodgeCollectedPaise: number;
  dormCollectedPaise: number;
  posRevenuePaise: number;
  totalCollectedPaise: number;
  pendingDuesPaise: number;
  occupancyPercent: number;
  totalSpaces: number;
  occupiedSpaces: number;
  openMaintenanceTickets: number;
  urgentMaintenanceTickets: number;
  totalExpensesPaise: number;
  topExpenses: Array<{ category: string; amountPaise: number }>;
}

export interface OwnerDigestLog {
  id: string;
  organizationId: string;
  periodType: 'weekly' | 'monthly' | 'manual';
  periodStart: string;
  periodEnd: string;
  recipientEmails: string[];
  subject: string;
  summaryJson: OwnerDigestSummary;
  status: 'sent' | 'skipped' | 'failed';
  errorMessage: string | null;
  triggeredBy: string | null;
  sentAt: string | null;
  createdAt: string;
}

// --- Configurable POS Counter Settings ---
export interface PosCounterHotkeys {
  focusSearch: string;
  holdOrder: string;
  clearCart: string;
  checkout: string;
  showHelp: string;
  [key: string]: string;
}

export interface PosCounterSettings {
  businessId: string;
  invoicePrefix: string | null;
  invoiceFormat: string | null;
  invoicePadding: number;
  hotkeys: PosCounterHotkeys;
  sampleNumber: string;
  availableTokens: string[];
}

// --- Universal Command Palette Search ---
export const SEARCH_RESULT_CATEGORIES = [
  'property',
  'building',
  'space',
  'tenant',
  'lease',
  'business',
  'product',
  'order',
  'lodge_guest',
  'lodge_reservation',
  'dorm_resident',
  'maintenance_ticket',
] as const;
export type SearchResultCategory = (typeof SEARCH_RESULT_CATEGORIES)[number];

export interface SearchResultItem {
  id: string;
  category: SearchResultCategory;
  title: string;
  subtitle: string | null;
  href: string;
}

export interface UniversalSearchResponse {
  query: string;
  results: SearchResultItem[];
}
