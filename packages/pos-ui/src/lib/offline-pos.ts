import type {
  BarcodeReference,
  Business,
  OtcItem,
  PosCustomer,
  PrintableReceipt,
  Product,
} from '@nexestate/types';
import {
  checkoutOrder,
  createProduct,
  fetchBarcodeReferenceStats,
  fetchProducts,
  formatPaise,
  syncBarcodeReferencePage,
} from '@nexestate/api-client';

export type OfflineCreateProductPayload = Parameters<typeof createProduct>[1];
export type OfflineCheckoutPayload = Parameters<typeof checkoutOrder>[1];

export type OfflineMutationStatus = 'pending' | 'syncing' | 'conflict';

export interface OfflineCreateProductMutation {
  id: string;
  kind: 'create_product';
  businessId: string;
  localProductId: string;
  payload: OfflineCreateProductPayload;
  createdAt: string;
  status: OfflineMutationStatus;
  attempts: number;
  lastError?: string | null;
}

export interface OfflineCheckoutMutation {
  id: string;
  kind: 'checkout';
  businessId: string;
  clientIdempotencyKey: string;
  offlineCreatedAt: string;
  terminalPrefix: string;
  provisionalRef: string;
  totalPaise: number;
  paymentLabel: string;
  cashierName?: string | null;
  customerName?: string | null;
  payload: OfflineCheckoutPayload;
  printableReceiptPreview: PrintableReceipt;
  createdAt: string;
  status: OfflineMutationStatus;
  attempts: number;
  lastError?: string | null;
}

export type OfflineMutation =
  | OfflineCreateProductMutation
  | OfflineCheckoutMutation;

export interface OfflineCatalogSyncState {
  syncedAt: string | null;
  cursor: string | null;
  totalCount: number;
  cachedCount: number;
  fullGen: number;
}

export interface OfflineFlushSummary {
  syncedCount: number;
  conflictCount: number;
  remainingCount: number;
  stoppedOnNetworkError: boolean;
}

const DB_NAME = 'nexestate-pos-offline-v1';
const DB_VERSION = 1;

const STORE_PRODUCTS = 'products';
const STORE_OTC_ITEMS = 'otc_items';
const STORE_CUSTOMERS = 'customers';
const STORE_BARCODE_REF = 'barcode_reference';
const STORE_SYNC_QUEUE = 'sync_queue';
const STORE_META = 'meta';

const BARCODE_REF_META_KEY = 'barcode_ref_state';
const DEFAULT_TERMINAL_PREFIX_META_KEY = 'default_terminal_prefix';

const activeFlushPromises = new Map<string, Promise<OfflineFlushSummary>>();
let activeCatalogSyncPromise: Promise<{
  cachedCount: number;
  totalCount: number;
  upToDate: boolean;
}> | null = null;

/**
 * Cross-tab exclusivity via the Web Locks API when available, so two POS
 * tabs/windows cannot flush the same IndexedDB queue concurrently
 * (product creates carry no idempotency key). Falls back to the
 * in-memory promise maps in browsers without navigator.locks.
 */
async function withCrossTabLock<T>(
  lockName: string,
  fn: () => Promise<T>,
): Promise<T> {
  const locks = (
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { locks?: LockManager }).locks
      : undefined
  ) as
    | { request: (name: string, cb: () => Promise<T>) => Promise<T> }
    | undefined;
  if (!locks?.request) return fn();
  return locks.request(lockName, fn);
}

function canUseIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!canUseIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
          const store = db.createObjectStore(STORE_PRODUCTS, { keyPath: 'cacheKey' });
          store.createIndex('businessId', 'businessId', { unique: false });
          store.createIndex('by_business_barcode', ['businessId', 'barcode'], {
            unique: false,
          });
        }
        if (!db.objectStoreNames.contains(STORE_OTC_ITEMS)) {
          const store = db.createObjectStore(STORE_OTC_ITEMS, { keyPath: 'cacheKey' });
          store.createIndex('businessId', 'businessId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_CUSTOMERS)) {
          const store = db.createObjectStore(STORE_CUSTOMERS, { keyPath: 'cacheKey' });
          store.createIndex('businessId', 'businessId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_BARCODE_REF)) {
          db.createObjectStore(STORE_BARCODE_REF, { keyPath: 'barcode' });
        }
        if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
          const store = db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id' });
          store.createIndex('businessId', 'businessId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeOfflineTerminalPrefix(raw?: string | null): string {
  const cleaned = (raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12);
  return cleaned.length >= 2 ? cleaned : '';
}

function generateDefaultDevicePrefix(): string {
  const raw = makeUuid().replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4);
  return `OF${raw || 'POS1'}`;
}

export function isNetworkSyncError(err: unknown): boolean {
  // A known HTTP status always wins: a 4xx received just as connectivity
  // dropped is a domain rejection, not a queueable network failure.
  if (err && typeof err === 'object' && 'status' in err) {
    const status = Number((err as { status?: unknown }).status);
    if (Number.isFinite(status) && status > 0) {
      return status >= 500 || status === 408 || status === 429;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  // NOTE: no blanket TypeError→network rule. Fetch failures surface as
  // TypeErrors with fetch-specific messages (matched below), while
  // TypeErrors from malformed queued records must classify as local
  // corruption (conflict), not as transient network failures.
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('the internet connection appears to be offline') ||
    msg.includes('timeout')
  );
}

export function rewriteCheckoutPayloadWithIdMap(
  payload: OfflineCheckoutPayload,
  idMap: Record<string, string>,
): { payload: OfflineCheckoutPayload; changed: boolean } {
  let changed = false;
  const nextItems = payload.items.map((item) => {
    if (item.productId && idMap[item.productId]) {
      changed = true;
      return { ...item, productId: idMap[item.productId] };
    }
    return item;
  });
  return {
    payload: changed ? { ...payload, items: nextItems } : payload,
    changed,
  };
}

function formatRupeesPlain(paise: number): string {
  return (Math.round(paise) / 100).toFixed(2);
}

export function buildProvisionalOfflineReceipt(input: {
  business: Business;
  propertyName?: string | null;
  provisionalRef: string;
  terminalPrefix: string;
  offlineCreatedAt: string;
  cashierName?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  lineItems: Array<{
    productName: string;
    itemType: 'inventory' | 'custom_otc';
    hsnSacCode?: string | null;
    gstRateBps: number;
    taxInclusive: boolean;
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
  }>;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paidPaise: number;
  amountDuePaise: number;
  paymentMethod: OfflineCheckoutPayload['paymentMethod'];
  payments?: OfflineCheckoutPayload['payments'];
  cashTenderedPaise?: number;
  changeReturnedPaise?: number;
  documentType?: OfflineCheckoutPayload['documentType'];
}): PrintableReceipt {
  const isEstimate = input.documentType === 'ESTIMATE';
  const totalTaxPaise = input.lineItems.reduce((sum, li) => {
    if (li.gstRateBps <= 0) return sum;
    if (li.taxInclusive) {
      return (
        sum +
        Math.round(
          (li.totalPaise * li.gstRateBps) / (10000 + li.gstRateBps),
        )
      );
    }
    return sum + Math.round((li.totalPaise * li.gstRateBps) / 10000);
  }, 0);
  // Manual tax entered at the counter is part of the printed tax total;
  // split the actual bill tax (not just line-derived tax) across CGST/SGST.
  const billTaxPaise = input.taxPaise > 0 ? input.taxPaise : totalTaxPaise;
  const halfTaxPaise = Math.round(billTaxPaise / 2);

  let createdAtFormatted = input.offlineCreatedAt;
  try {
    createdAtFormatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(input.offlineCreatedAt));
  } catch {
    // Keep ISO fallback
  }

  return {
    shopName: input.business.name,
    businessType: input.business.businessType,
    spaceIdentifier: input.business.spaceName || 'Shop',
    propertyName: input.propertyName ?? null,
    orderNumber: input.provisionalRef,
    invoiceNumber: input.provisionalRef,
    documentType: input.documentType ?? 'TAX_INVOICE',
    documentTitle: isEstimate
      ? 'Estimate (Offline Queue)'
      : 'Provisional Offline Bill',
    terminalPrefix: input.terminalPrefix,
    isTaxInvoice: false,
    status: 'COMPLETED',
    createdAtFormatted,
    items: input.lineItems.map((li) => ({
      productName: li.productName,
      itemType: li.itemType,
      hsnSacCode: li.hsnSacCode ?? null,
      gstRateBps: li.gstRateBps,
      taxInclusive: li.taxInclusive,
      quantity: li.quantity,
      unitPriceRupees: formatRupeesPlain(li.unitPricePaise),
      totalRupees: formatRupeesPlain(li.totalPaise),
    })),
    subtotalRupees: formatRupeesPlain(input.subtotalPaise),
    taxRupees: formatRupeesPlain(input.taxPaise),
    discountRupees: formatRupeesPlain(input.discountPaise),
    roundOffRupees:
      input.roundOffPaise !== 0
        ? formatRupeesPlain(input.roundOffPaise)
        : undefined,
    totalRupees: formatRupeesPlain(input.totalPaise),
    paidRupees: formatRupeesPlain(input.paidPaise),
    amountDueRupees: formatRupeesPlain(input.amountDuePaise),
    paymentStatus:
      input.amountDuePaise === 0
        ? 'PAID'
        : input.paidPaise > 0
          ? 'PARTIALLY_PAID'
          : 'UNPAID',
    paymentMethod: input.paymentMethod ?? 'CASH',
    payments: input.payments?.map((leg) => ({
      paymentMethod: leg.paymentMethod,
      amountRupees: formatRupeesPlain(leg.amountPaise),
      paymentState: leg.paymentState ?? 'CAPTURED',
      externalReference: leg.externalReference ?? null,
    })),
    cashTenderedRupees:
      input.cashTenderedPaise !== undefined
        ? formatRupeesPlain(input.cashTenderedPaise)
        : undefined,
    changeReturnedRupees:
      input.changeReturnedPaise !== undefined && input.changeReturnedPaise > 0
        ? formatRupeesPlain(input.changeReturnedPaise)
        : undefined,
    sellerGstin: input.business.gstin ?? null,
    sellerAddress: input.business.address ?? null,
    placeOfSupply: input.business.stateName ?? null,
    cgstRupees: formatRupeesPlain(halfTaxPaise),
    sgstRupees: formatRupeesPlain(billTaxPaise - halfTaxPaise),
    igstRupees: '0.00',
    taxSummary: [],
    amountInWords: `INR ${formatPaise(input.totalPaise)} (Pending GST invoice on sync)`,
    cashierName: input.cashierName ?? null,
    customerName: input.customerName ?? null,
    customerPhone: input.customerPhone ?? null,
    printCount: 0,
    isDuplicate: false,
  };
}

export async function getOfflineDeviceTerminalPrefix(): Promise<string> {
  const db = await openOfflineDb();
  if (!db) return 'OFFL1';
  try {
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    const existing = (await idbReq(
      store.get(DEFAULT_TERMINAL_PREFIX_META_KEY),
    )) as { key: string; value: string } | undefined;
    const normalized = normalizeOfflineTerminalPrefix(existing?.value);
    if (normalized) {
      await txDone(tx);
      return normalized;
    }
    const generated = generateDefaultDevicePrefix();
    store.put({ key: DEFAULT_TERMINAL_PREFIX_META_KEY, value: generated });
    await txDone(tx);
    return generated;
  } catch {
    return 'OFFL1';
  }
}

export async function setOfflineDeviceTerminalPrefix(
  rawPrefix: string,
): Promise<string> {
  const normalized =
    normalizeOfflineTerminalPrefix(rawPrefix) || generateDefaultDevicePrefix();
  const db = await openOfflineDb();
  if (!db) return normalized;
  const tx = db.transaction(STORE_META, 'readwrite');
  tx.objectStore(STORE_META).put({
    key: DEFAULT_TERMINAL_PREFIX_META_KEY,
    value: normalized,
  });
  await txDone(tx);
  return normalized;
}

async function allocateProvisionalRef(
  businessId: string,
  terminalPrefix: string,
): Promise<string> {
  const db = await openOfflineDb();
  let seq = Math.floor(Date.now() % 10000);
  if (db) {
    try {
      const key = `offline_seq:${businessId}`;
      const tx = db.transaction(STORE_META, 'readwrite');
      const store = tx.objectStore(STORE_META);
      const row = (await idbReq(store.get(key))) as
        | { key: string; value: number }
        | undefined;
      seq = Number(row?.value ?? 0) + 1;
      store.put({ key, value: seq });
      await txDone(tx);
    } catch {
      // Fallback seq
    }
  }
  return `OFF-${terminalPrefix}-${String(seq).padStart(4, '0')}`;
}

export async function cacheBusinessProducts(
  businessId: string,
  serverProducts: Product[],
): Promise<Product[]> {
  const db = await openOfflineDb();
  if (!db) return serverProducts;
  try {
    // Queued offline checkouts have already deducted local cache stock;
    // a server refresh must not resurrect those units. Re-apply pending
    // deductions over the authoritative server stock.
    const pendingQtyByProduct = new Map<string, number>();
    try {
      const [queue, idMap] = await Promise.all([
        listOfflineQueue(businessId),
        loadTempIdMap(businessId),
      ]);
      for (const entry of queue) {
        if (entry.kind !== 'checkout') continue;
        if (entry.payload.documentType === 'ESTIMATE') continue;
        for (const item of entry.payload.items) {
          if (!item.productId) continue;
          const serverId = idMap[item.productId] ?? item.productId;
          pendingQtyByProduct.set(
            serverId,
            (pendingQtyByProduct.get(serverId) ?? 0) + item.quantity,
          );
        }
      }
    } catch {
      // Deduction merge is best-effort; server stock wins on failure.
    }
    const withPendingDeductions = (prod: Product): Product => {
      const qty = pendingQtyByProduct.get(prod.id);
      return qty
        ? { ...prod, currentStock: Math.max(0, prod.currentStock - qty) }
        : prod;
    };

    const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
    const store = tx.objectStore(STORE_PRODUCTS);
    const existingRows = (await idbReq(
      store.index('businessId').getAll(businessId),
    )) as Array<Product & { cacheKey: string; _localPending?: boolean }>;

    const pendingLocals: Product[] = [];
    for (const row of existingRows) {
      if (row._localPending) {
        pendingLocals.push(row);
      } else {
        store.delete(row.cacheKey);
      }
    }

    for (const prod of serverProducts) {
      const effective = withPendingDeductions(prod);
      store.put({
        ...effective,
        cacheKey: `${businessId}::${prod.id}`,
        _localPending: false,
      });
    }
    await txDone(tx);

    // Merge unsynced locally created SKUs so they stay scannable until flush completes
    const serverIds = new Set(serverProducts.map((p) => p.id));
    const mergedPending = pendingLocals.filter((p) => !serverIds.has(p.id));
    return [...mergedPending, ...serverProducts.map(withPendingDeductions)];
  } catch {
    return serverProducts;
  }
}

export async function loadCachedBusinessProducts(
  businessId: string,
): Promise<Product[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE_PRODUCTS, 'readonly');
    const rows = (await idbReq(
      tx.objectStore(STORE_PRODUCTS).index('businessId').getAll(businessId),
    )) as Product[];
    await txDone(tx);
    return rows;
  } catch {
    return [];
  }
}

export async function saveOfflineProductToCache(
  product: Product,
  localPending = false,
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
    tx.objectStore(STORE_PRODUCTS).put({
      ...product,
      cacheKey: `${product.businessId}::${product.id}`,
      _localPending: localPending,
    });
    await txDone(tx);
  } catch {
    // Best-effort cache write
  }
}

export async function applyOfflineStockDeductions(
  businessId: string,
  items: Array<{ productId?: string; quantity: number }>,
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
    const store = tx.objectStore(STORE_PRODUCTS);
    for (const line of items) {
      if (!line.productId) continue;
      const cacheKey = `${businessId}::${line.productId}`;
      const existing = (await idbReq(store.get(cacheKey))) as
        | (Product & { cacheKey: string; _localPending?: boolean })
        | undefined;
      if (existing) {
        store.put({
          ...existing,
          currentStock: Math.max(0, existing.currentStock - line.quantity),
        });
      }
    }
    await txDone(tx);
  } catch {
    // Ignore local stock deduction cache failure
  }
}

export async function findOfflineProductByBarcode(
  businessId: string,
  barcode: string,
): Promise<Product | null> {
  const db = await openOfflineDb();
  const code = barcode.trim();
  if (!db || !code) return null;
  try {
    const tx = db.transaction(STORE_PRODUCTS, 'readonly');
    const match = (await idbReq(
      tx
        .objectStore(STORE_PRODUCTS)
        .index('by_business_barcode')
        .get([businessId, code]),
    )) as Product | undefined;
    await txDone(tx);
    return match ?? null;
  } catch {
    return null;
  }
}

export async function cacheBusinessOtcItems(
  businessId: string,
  items: OtcItem[],
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_OTC_ITEMS, 'readwrite');
    const store = tx.objectStore(STORE_OTC_ITEMS);
    const existing = (await idbReq(
      store.index('businessId').getAll(businessId),
    )) as Array<{ cacheKey: string }>;
    for (const r of existing) store.delete(r.cacheKey);
    for (const item of items) {
      store.put({ ...item, cacheKey: `${businessId}::${item.id}` });
    }
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function loadCachedBusinessOtcItems(
  businessId: string,
): Promise<OtcItem[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE_OTC_ITEMS, 'readonly');
    const rows = (await idbReq(
      tx.objectStore(STORE_OTC_ITEMS).index('businessId').getAll(businessId),
    )) as OtcItem[];
    await txDone(tx);
    return rows;
  } catch {
    return [];
  }
}

export async function cacheBusinessCustomers(
  businessId: string,
  customers: PosCustomer[],
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOMERS);
    const existing = (await idbReq(
      store.index('businessId').getAll(businessId),
    )) as Array<{ cacheKey: string }>;
    for (const r of existing) store.delete(r.cacheKey);
    for (const cust of customers) {
      store.put({ ...cust, cacheKey: `${businessId}::${cust.id}` });
    }
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function loadCachedBusinessCustomers(
  businessId: string,
): Promise<PosCustomer[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE_CUSTOMERS, 'readonly');
    const rows = (await idbReq(
      tx.objectStore(STORE_CUSTOMERS).index('businessId').getAll(businessId),
    )) as PosCustomer[];
    await txDone(tx);
    return rows;
  } catch {
    return [];
  }
}

function editedRefMetaKey(businessId: string, barcode: string): string {
  return `edited_ref:${businessId}:${barcode}`;
}

export async function findOfflineBarcodeReference(
  barcode: string,
  businessId?: string,
): Promise<BarcodeReference | null> {
  const db = await openOfflineDb();
  const code = barcode.trim();
  if (!db || !code) return null;
  try {
    const tx = db.transaction([STORE_BARCODE_REF, STORE_META], 'readonly');
    const globalRow = (await idbReq(
      tx.objectStore(STORE_BARCODE_REF).get(code),
    )) as BarcodeReference | undefined;
    const scopedRow = businessId
      ? ((await idbReq(
          tx.objectStore(STORE_META).get(editedRefMetaKey(businessId, code)),
        )) as { key: string; value: BarcodeReference } | undefined)?.value
      : undefined;
    await txDone(tx);
    if (scopedRow && globalRow) {
      // Last-write-wins between this business's merchant edit and the
      // curated global row.
      return globalRow.updatedAt &&
        scopedRow.updatedAt &&
        globalRow.updatedAt > scopedRow.updatedAt
        ? globalRow
        : scopedRow;
    }
    return scopedRow ?? globalRow ?? null;
  } catch {
    return null;
  }
}

/**
 * Persists a merchant's final edited version of a product's barcode metadata
 * so future offline scans or Quick Register hits see the edited version
 * instead of reverting to raw unedited upstream reference values. Edits are
 * scoped per business (stored in the meta store) so a rename made under one
 * shop never overrides reference suggestions for another shop on the same
 * browser; the curated global catalog remains shared.
 */
export async function saveEditedBarcodeReferenceOffline(
  ref: Pick<BarcodeReference, 'barcode' | 'name' | 'brand' | 'packSize' | 'category'>,
  businessId: string,
): Promise<void> {
  const db = await openOfflineDb();
  const code = ref.barcode.trim();
  if (!db || !code || !businessId) return;
  try {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({
      key: editedRefMetaKey(businessId, code),
      value: {
        barcode: code,
        name: ref.name.trim(),
        brand: ref.brand?.trim() || null,
        packSize: ref.packSize?.trim() || null,
        category: ref.category?.trim() || 'General',
        source: 'edited_offline',
        updatedAt: new Date().toISOString(),
      } satisfies BarcodeReference,
    });
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function getOfflineCatalogSyncState(): Promise<OfflineCatalogSyncState> {
  const db = await openOfflineDb();
  if (!db) {
    return {
      syncedAt: null,
      cursor: null,
      totalCount: 0,
      cachedCount: 0,
      fullGen: 0,
    };
  }
  try {
    const tx = db.transaction([STORE_META, STORE_BARCODE_REF], 'readonly');
    const [metaRow, count] = await Promise.all([
      idbReq(tx.objectStore(STORE_META).get(BARCODE_REF_META_KEY)) as Promise<
        | {
            key: string;
            syncedAt: string | null;
            cursor: string | null;
            totalCount: number;
            fullGen?: number;
          }
        | undefined
      >,
      idbReq(tx.objectStore(STORE_BARCODE_REF).count()),
    ]);
    await txDone(tx);
    return {
      syncedAt: metaRow?.syncedAt ?? null,
      cursor: metaRow?.cursor ?? null,
      totalCount: metaRow?.totalCount ?? 0,
      cachedCount: count,
      fullGen: metaRow?.fullGen ?? 0,
    };
  } catch {
    return {
      syncedAt: null,
      cursor: null,
      totalCount: 0,
      cachedCount: 0,
      fullGen: 0,
    };
  }
}

/**
 * Delete cached global rows that a completed full sync did not touch.
 * The server catalog has no tombstones, so rows removed upstream are
 * reconciled here: every row written by the just-finished full sync is
 * stamped with its generation, and anything older (except preserved
 * legacy edited_offline rows) is pruned.
 */
async function pruneStaleBarcodeReferences(
  db: IDBDatabase,
  fullGen: number,
): Promise<void> {
  const tx = db.transaction(STORE_BARCODE_REF, 'readwrite');
  const store = tx.objectStore(STORE_BARCODE_REF);
  await new Promise<void>((resolve, reject) => {
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve();
        return;
      }
      const row = cursor.value as BarcodeReference & { _syncGen?: number };
      if (row._syncGen !== fullGen && row.source !== 'edited_offline') {
        cursor.delete();
      }
      cursor.continue();
    };
    req.onerror = () =>
      reject(req.error ?? new Error('IndexedDB cursor failed'));
  });
  await txDone(tx);
}

export async function syncBarcodeReferenceCatalogToIdb(options?: {
  forceFull?: boolean;
  onProgress?: (state: { cachedCount: number; totalCount: number }) => void;
}): Promise<{ cachedCount: number; totalCount: number; upToDate: boolean }> {
  if (activeCatalogSyncPromise) return activeCatalogSyncPromise;

  const runner = (async () =>
    withCrossTabLock('nexestate-offline-catalog-sync', async () => {
    const db = await openOfflineDb();
    if (!db) return { cachedCount: 0, totalCount: 0, upToDate: false };

    const state = await getOfflineCatalogSyncState();
    const stats = await fetchBarcodeReferenceStats();

    if (
      !options?.forceFull &&
      state.syncedAt &&
      !state.cursor &&
      state.cachedCount >= stats.count &&
      stats.count > 0
    ) {
      // Lightweight delta check for records added/edited since last sync
      const delta = await syncBarcodeReferencePage({
        updatedAfter: state.syncedAt,
        limit: 2000,
      });
      if (delta.items.length === 0) {
        return {
          cachedCount: state.cachedCount,
          totalCount: delta.totalCount,
          upToDate: true,
        };
      }
      let cursor: string | undefined = delta.nextCursor ?? undefined;
      let batch = delta;
      // Pages are barcode-ordered, so the last page's watermark can be
      // older than an earlier page's — track the max across all pages.
      let maxSyncedAt = delta.syncedAt;
      while (true) {
        const tx = db.transaction([STORE_BARCODE_REF, STORE_META], 'readwrite');
        const refStore = tx.objectStore(STORE_BARCODE_REF);
        for (const item of batch.items) {
          const existing = (await idbReq(refStore.get(item.barcode))) as
            | BarcodeReference
            | undefined;
          // Preserve local offline edits if newer than the server reference row
          if (
            existing?.source === 'edited_offline' &&
            existing.updatedAt &&
            (!item.updatedAt || existing.updatedAt >= item.updatedAt)
          ) {
            continue;
          }
          refStore.put({
            ...item,
            _syncGen: state.fullGen,
          } as BarcodeReference);
        }
        await txDone(tx);
        if (!cursor) break;
        batch = await syncBarcodeReferencePage({
          updatedAfter: state.syncedAt,
          cursor,
          limit: 2000,
        });
        if (batch.syncedAt > maxSyncedAt) maxSyncedAt = batch.syncedAt;
        cursor = batch.nextCursor ?? undefined;
      }

      const finalCountTx = db.transaction([STORE_BARCODE_REF, STORE_META], 'readwrite');
      const finalCount = await idbReq(finalCountTx.objectStore(STORE_BARCODE_REF).count());
      finalCountTx.objectStore(STORE_META).put({
        key: BARCODE_REF_META_KEY,
        syncedAt: maxSyncedAt,
        cursor: null,
        totalCount: batch.totalCount,
        fullGen: state.fullGen,
      });
      await txDone(finalCountTx);
      options?.onProgress?.({ cachedCount: finalCount, totalCount: batch.totalCount });
      return {
        cachedCount: finalCount,
        totalCount: batch.totalCount,
        upToDate: true,
      };
    }

    // Full or resumed paginated sync into IndexedDB. A fresh full sync
    // bumps the generation; a resumed one continues the same generation
    // so pruning at completion only removes rows no page ever touched.
    const resumingFullSync = !options?.forceFull && Boolean(state.cursor);
    const fullGen = resumingFullSync
      ? state.fullGen || 1
      : state.fullGen + 1;
    let cursor = options?.forceFull ? undefined : (state.cursor ?? undefined);
    let syncedAt: string = new Date().toISOString();
    let maxSyncedAt = '';
    let totalCount = stats.count;

    while (true) {
      const page = await syncBarcodeReferencePage({ cursor, limit: 2000 });
      totalCount = page.totalCount;
      syncedAt = page.syncedAt;
      if (syncedAt > maxSyncedAt) maxSyncedAt = syncedAt;

      const tx = db.transaction([STORE_BARCODE_REF, STORE_META], 'readwrite');
      const refStore = tx.objectStore(STORE_BARCODE_REF);
      for (const item of page.items) {
        const existing = (await idbReq(refStore.get(item.barcode))) as
          | BarcodeReference
          | undefined;
        // Same edited_offline rule as delta sync: a local edit wins only
        // while it is at least as new as the server row.
        if (
          existing?.source === 'edited_offline' &&
          existing.updatedAt &&
          (!item.updatedAt || existing.updatedAt >= item.updatedAt)
        ) {
          continue;
        }
        refStore.put({
          ...item,
          _syncGen: fullGen,
        } as BarcodeReference);
      }
      tx.objectStore(STORE_META).put({
        key: BARCODE_REF_META_KEY,
        syncedAt: page.nextCursor ? state.syncedAt : maxSyncedAt,
        cursor: page.nextCursor,
        totalCount: page.totalCount,
        fullGen,
      });
      await txDone(tx);

      const countTx = db.transaction(STORE_BARCODE_REF, 'readonly');
      let cachedCount = await idbReq(countTx.objectStore(STORE_BARCODE_REF).count());
      await txDone(countTx);
      options?.onProgress?.({ cachedCount, totalCount: page.totalCount });

      if (!page.nextCursor) {
        await pruneStaleBarcodeReferences(db, fullGen);
        const recountTx = db.transaction(STORE_BARCODE_REF, 'readonly');
        cachedCount = await idbReq(recountTx.objectStore(STORE_BARCODE_REF).count());
        await txDone(recountTx);
        return { cachedCount, totalCount: page.totalCount, upToDate: true };
      }
      cursor = page.nextCursor;
    }
    }))().finally(() => {
    activeCatalogSyncPromise = null;
  });

  activeCatalogSyncPromise = runner;
  return runner;
}

export async function listOfflineQueue(
  businessId: string,
): Promise<OfflineMutation[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
    const rows = (await idbReq(
      tx.objectStore(STORE_SYNC_QUEUE).index('businessId').getAll(businessId),
    )) as OfflineMutation[];
    await txDone(tx);
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function enqueueOfflineCreateProduct(input: {
  businessId: string;
  payload: OfflineCreateProductPayload;
}): Promise<{ mutation: OfflineCreateProductMutation; localProduct: Product }> {
  ensureOfflineStoragePersistence();
  const now = new Date().toISOString();
  const localProductId = `offprod-${makeUuid().replace(/-/g, '').slice(0, 20)}`;
  const localProduct: Product = {
    id: localProductId,
    businessId: input.businessId,
    name: input.payload.name.trim(),
    sku: input.payload.sku.trim(),
    barcode: input.payload.barcode?.trim() || undefined,
    barcodeKind: input.payload.barcodeKind ?? null,
    category: input.payload.category.trim() || 'General',
    costPricePaise: input.payload.costPricePaise,
    mrpPaise: input.payload.mrpPaise ?? null,
    sellingPricePaise: input.payload.sellingPricePaise,
    gstRateBps: input.payload.gstRateBps ?? 0,
    taxInclusive: input.payload.taxInclusive ?? true,
    hsnSacCode: input.payload.hsnSacCode?.trim() || null,
    brand: input.payload.brand?.trim() || null,
    packSize: input.payload.packSize?.trim() || null,
    currentStock: input.payload.currentStock,
    lowStockThreshold: input.payload.lowStockThreshold ?? 10,
    unit: input.payload.unit.trim() || 'packet',
    isActive: true,
  };

  const mutation: OfflineCreateProductMutation = {
    id: `mq-${makeUuid()}`,
    kind: 'create_product',
    businessId: input.businessId,
    localProductId,
    payload: {
      ...input.payload,
      name: localProduct.name,
      sku: localProduct.sku,
      barcode: localProduct.barcode ?? undefined,
      category: localProduct.category,
      brand: localProduct.brand ?? undefined,
      packSize: localProduct.packSize ?? undefined,
      hsnSacCode: localProduct.hsnSacCode ?? undefined,
      unit: localProduct.unit,
    },
    createdAt: now,
    status: 'pending',
    attempts: 0,
  };

  // Persist the queue entry first and fail loudly when IndexedDB is
  // unavailable: callers must never report "saved offline" for a sale or
  // product that was not actually stored.
  const db = await openOfflineDb();
  if (!db) {
    throw new Error(
      'Offline storage is unavailable on this device (IndexedDB blocked or full). The item was NOT saved.',
    );
  }
  const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
  tx.objectStore(STORE_SYNC_QUEUE).put(mutation);
  await txDone(tx);

  await saveOfflineProductToCache(localProduct, true);
  if (localProduct.barcode) {
    await saveEditedBarcodeReferenceOffline(
      {
        barcode: localProduct.barcode,
        name: localProduct.name,
        brand: localProduct.brand,
        packSize: localProduct.packSize,
        category: localProduct.category,
      },
      input.businessId,
    );
  }

  return { mutation, localProduct };
}

export async function enqueueOfflineCheckout(input: {
  business: Business;
  propertyName?: string | null;
  payload: OfflineCheckoutPayload;
  totalPaise: number;
  paymentLabel: string;
  cashierName?: string | null;
  customerName?: string | null;
  printableReceiptPreview: Omit<
    PrintableReceipt,
    'orderNumber' | 'invoiceNumber' | 'terminalPrefix'
  > &
    Partial<Pick<PrintableReceipt, 'orderNumber' | 'invoiceNumber'>>;
}): Promise<OfflineCheckoutMutation> {
  ensureOfflineStoragePersistence();
  const offlineCreatedAt =
    input.payload.offlineCreatedAt ?? new Date().toISOString();
  const terminalPrefix =
    normalizeOfflineTerminalPrefix(input.payload.terminalPrefix) ||
    (await getOfflineDeviceTerminalPrefix());
  const clientIdempotencyKey =
    input.payload.clientIdempotencyKey ?? `pos-off-${makeUuid()}`;
  const provisionalRef = await allocateProvisionalRef(
    input.business.id,
    terminalPrefix,
  );

  // Never persist a manager override PIN in browser storage. Discounted
  // offline sales above the counter limit will surface as conflicts at
  // sync time for manager re-approval instead of silently riding a
  // stored credential.
  const {
    managerOverridePin: _managerPin,
    managerOverrideCashierId: _managerId,
    ...payloadWithoutOverride
  } = input.payload;
  const finalizedPayload: OfflineCheckoutPayload = {
    ...payloadWithoutOverride,
    terminalPrefix,
    clientIdempotencyKey,
    offlineCreatedAt,
  };

  const receiptPreview: PrintableReceipt = {
    ...input.printableReceiptPreview,
    orderNumber: provisionalRef,
    invoiceNumber: provisionalRef,
    terminalPrefix,
    isTaxInvoice: false,
    documentTitle:
      input.payload.documentType === 'ESTIMATE'
        ? 'Estimate (Offline Queue)'
        : 'Provisional Offline Bill',
  };

  const mutation: OfflineCheckoutMutation = {
    id: `mq-${makeUuid()}`,
    kind: 'checkout',
    businessId: input.business.id,
    clientIdempotencyKey,
    offlineCreatedAt,
    terminalPrefix,
    provisionalRef,
    totalPaise: input.totalPaise,
    paymentLabel: input.paymentLabel,
    cashierName: input.cashierName ?? null,
    customerName: input.customerName ?? null,
    payload: finalizedPayload,
    printableReceiptPreview: receiptPreview,
    createdAt: offlineCreatedAt,
    status: 'pending',
    attempts: 0,
  };

  // Persist first, deduct second: if the queue write fails, cached stock
  // must not be deducted for a sale that was never stored. Throws when
  // IndexedDB is unavailable so callers cannot claim "saved offline".
  const db = await openOfflineDb();
  if (!db) {
    throw new Error(
      'Offline storage is unavailable on this device (IndexedDB blocked or full). The bill was NOT saved.',
    );
  }
  const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
  tx.objectStore(STORE_SYNC_QUEUE).put(mutation);
  await txDone(tx);

  // Estimates are quotations: never deduct cached stock for them (the
  // server skips stock movement for ESTIMATE documents at sync too).
  if (finalizedPayload.documentType !== 'ESTIMATE') {
    await applyOfflineStockDeductions(
      input.business.id,
      finalizedPayload.items,
    );
  }

  return mutation;
}

export async function removeOfflineProductFromCache(
  businessId: string,
  productId: string,
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
  tx.objectStore(STORE_PRODUCTS).delete(`${businessId}::${productId}`);
  await txDone(tx);
}

/**
 * JSON snapshot of the business queue + temp-id map for support-assisted
 * manual recovery. Stringified by the caller for download/clipboard.
 */
export async function exportOfflineQueueBackup(
  businessId: string,
): Promise<string> {
  const [queue, idMap] = await Promise.all([
    listOfflineQueue(businessId),
    loadTempIdMap(businessId),
  ]);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      businessId,
      queue,
      tempIdMap: idMap,
    },
    null,
    2,
  );
}

export async function removeOfflineMutation(mutationId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
  tx.objectStore(STORE_SYNC_QUEUE).delete(mutationId);
  await txDone(tx);
}

export async function retryConflictedMutations(businessId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const queue = await listOfflineQueue(businessId);
  const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
  const store = tx.objectStore(STORE_SYNC_QUEUE);
  for (const item of queue) {
    if (item.status === 'conflict') {
      store.put({ ...item, status: 'pending', lastError: null });
    }
  }
  await txDone(tx);
}

async function loadTempIdMap(businessId: string): Promise<Record<string, string>> {
  const db = await openOfflineDb();
  if (!db) return {};
  try {
    const tx = db.transaction(STORE_META, 'readonly');
    const row = (await idbReq(
      tx.objectStore(STORE_META).get(`id_map:${businessId}`),
    )) as { key: string; map: Record<string, string> } | undefined;
    await txDone(tx);
    return row?.map ?? {};
  } catch {
    return {};
  }
}

async function saveTempIdMapping(
  businessId: string,
  localId: string,
  serverId: string,
): Promise<Record<string, string>> {
  const db = await openOfflineDb();
  const current = await loadTempIdMap(businessId);
  const next = { ...current, [localId]: serverId };
  if (db) {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key: `id_map:${businessId}`, map: next });
    await txDone(tx);
  }
  return next;
}

/**
 * Structural validation for a queued record loaded from IndexedDB. A
 * record damaged by schema drift, partial writes from older app versions,
 * or tampering must be quarantined as a conflict for manual review
 * instead of wedging every future flush behind it.
 */
export function findCorruptOfflineMutationReason(
  entry: OfflineMutation,
): string | null {
  if (!entry || typeof entry !== 'object') return 'record is not an object';
  if (entry.kind !== 'create_product' && entry.kind !== 'checkout') {
    return `unknown mutation kind "${String((entry as { kind?: unknown }).kind)}"`;
  }
  if (!entry.id || !entry.businessId) return 'missing id/business binding';
  if (entry.kind === 'create_product') {
    const payload = entry.payload as Record<string, unknown> | undefined;
    if (!payload || typeof payload !== 'object') return 'missing product payload';
    if (!entry.localProductId) return 'missing local product id';
    if (typeof payload.name !== 'string' || !payload.name.trim()) {
      return 'product payload has no name';
    }
    if (typeof payload.sku !== 'string' || !payload.sku.trim()) {
      return 'product payload has no SKU';
    }
    return null;
  }
  const payload = entry.payload as Record<string, unknown> | undefined;
  if (!payload || typeof payload !== 'object') return 'missing checkout payload';
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    return 'checkout payload has no items';
  }
  for (const item of payload.items as Array<Record<string, unknown>>) {
    const qty = Number(item?.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return 'checkout payload has an invalid item quantity';
    }
  }
  if (!entry.clientIdempotencyKey) return 'missing idempotency key';
  return null;
}

/**
 * Best-effort request for persistent storage so the browser does not
 * evict IndexedDB under storage pressure (Safari evicts non-installed
 * PWAs after ~7 days). Denial is non-fatal; sync-on-mount remains the
 * primary recovery path.
 */
export function ensureOfflineStoragePersistence(): void {
  try {
    const storage = (
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { storage?: StorageManager }).storage
        : undefined
    );
    void storage?.persist?.().catch(() => {});
  } catch {
    // Ignore: persistence is advisory only.
  }
}

async function putMutation(item: OfflineMutation): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
  tx.objectStore(STORE_SYNC_QUEUE).put(item);
  await txDone(tx);
}

async function swapLocalProductForServerProduct(
  businessId: string,
  localProductId: string,
  serverProduct: Product,
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
  const store = tx.objectStore(STORE_PRODUCTS);
  store.delete(`${businessId}::${localProductId}`);
  store.put({
    ...serverProduct,
    cacheKey: `${businessId}::${serverProduct.id}`,
    _localPending: false,
  });
  await txDone(tx);
}

export async function flushOfflineQueue(
  businessId: string,
  options?: { onQueueChanged?: () => void },
): Promise<OfflineFlushSummary> {
  const inflight = activeFlushPromises.get(businessId);
  if (inflight) return inflight;

  const runner = (async (): Promise<OfflineFlushSummary> =>
    withCrossTabLock(
      `nexestate-offline-flush:${businessId}`,
      async (): Promise<OfflineFlushSummary> => {
    const queue = await listOfflineQueue(businessId);
    let tempIdMap = await loadTempIdMap(businessId);
    let syncedCount = 0;
    let conflictCount = queue.filter((q) => q.status === 'conflict').length;
    let stoppedOnNetworkError = false;
    const failedLocalProductIds = new Set<string>();

    for (const entry of queue) {
      if (entry.status === 'conflict') {
        if (entry.kind === 'create_product') {
          failedLocalProductIds.add(entry.localProductId);
        }
        continue;
      }

      // Quarantine damaged records instead of letting one poisoned entry
      // throw outside the per-entry try/catch and wedge every future flush.
      const corruptReason = findCorruptOfflineMutationReason(entry);
      if (corruptReason) {
        conflictCount += 1;
        await putMutation({
          ...entry,
          status: 'conflict',
          attempts: (entry.attempts ?? 0) + 1,
          lastError: `Damaged queued record (${corruptReason}). Review it below, then retry or discard.`,
        }).catch(() => {});
        options?.onQueueChanged?.();
        continue;
      }

      if (entry.kind === 'create_product') {
        await putMutation({ ...entry, status: 'syncing' }).catch(() => {});
        options?.onQueueChanged?.();
        try {
          let serverProduct: Product;
          try {
            serverProduct = await createProduct(businessId, entry.payload);
          } catch (err) {
            if (isNetworkSyncError(err)) throw err;
            const msg = err instanceof Error ? err.message : '';
            if (/already exists/i.test(msg)) {
              const candidates = await fetchProducts(businessId, {
                barcode: entry.payload.barcode || undefined,
              });
              const matched = candidates.find(
                (p) =>
                  (entry.payload.barcode &&
                    p.barcode === entry.payload.barcode) ||
                  (entry.payload.sku &&
                    p.sku?.toUpperCase() === entry.payload.sku.toUpperCase()),
              );
              if (!matched) throw err;
              serverProduct = matched;
            } else {
              throw err;
            }
          }

          tempIdMap = await saveTempIdMapping(
            businessId,
            entry.localProductId,
            serverProduct.id,
          );
          await swapLocalProductForServerProduct(
            businessId,
            entry.localProductId,
            serverProduct,
          );
          await removeOfflineMutation(entry.id);
          syncedCount += 1;
          options?.onQueueChanged?.();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Sync failed';
          if (isNetworkSyncError(err)) {
            await putMutation({
              ...entry,
              status: 'pending',
              attempts: entry.attempts + 1,
              lastError: msg,
            }).catch(() => {});
            stoppedOnNetworkError = true;
            options?.onQueueChanged?.();
            break;
          }
          failedLocalProductIds.add(entry.localProductId);
          conflictCount += 1;
          await putMutation({
            ...entry,
            status: 'conflict',
            attempts: entry.attempts + 1,
            lastError: msg,
          }).catch(() => {});
          options?.onQueueChanged?.();
        }
        continue;
      }

      // kind === 'checkout'
      let updatedEntry: OfflineCheckoutMutation;
      try {
        const dependsOnFailedProduct = entry.payload.items.find(
          (li) => li.productId && failedLocalProductIds.has(li.productId),
        );
        if (dependsOnFailedProduct) {
          conflictCount += 1;
          await putMutation({
            ...entry,
            status: 'conflict',
            attempts: entry.attempts + 1,
            lastError: `Blocked because offline item '${dependsOnFailedProduct.productId}' failed to sync.`,
          });
          options?.onQueueChanged?.();
          continue;
        }

        const rewritten = rewriteCheckoutPayloadWithIdMap(entry.payload, tempIdMap);
        updatedEntry = rewritten.changed
          ? { ...entry, payload: rewritten.payload, status: 'syncing' }
          : { ...entry, status: 'syncing' };
        // Persist rewritten server product IDs BEFORE firing HTTP request so retries preserve idempotency hash
        await putMutation(updatedEntry);
      } catch (prepErr) {
        // Payload that passed structural validation but still cannot be
        // prepared (e.g. older app-version shape): quarantine it as a
        // conflict for manual review instead of wedging the queue.
        conflictCount += 1;
        await putMutation({
          ...entry,
          status: 'conflict',
          attempts: (entry.attempts ?? 0) + 1,
          lastError: `Damaged queued record (${
            prepErr instanceof Error ? prepErr.message : 'unreadable payload'
          }). Review it below, then retry or discard.`,
        }).catch(() => {});
        options?.onQueueChanged?.();
        continue;
      }
      options?.onQueueChanged?.();

      try {
        await checkoutOrder(businessId, updatedEntry.payload);
        await removeOfflineMutation(entry.id);
        syncedCount += 1;
        options?.onQueueChanged?.();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Checkout sync failed';
        if (isNetworkSyncError(err)) {
          await putMutation({
            ...updatedEntry,
            status: 'pending',
            attempts: updatedEntry.attempts + 1,
            lastError: msg,
          }).catch(() => {});
          stoppedOnNetworkError = true;
          options?.onQueueChanged?.();
          break;
        }
        conflictCount += 1;
        await putMutation({
          ...updatedEntry,
          status: 'conflict',
          attempts: updatedEntry.attempts + 1,
          lastError: msg,
        }).catch(() => {});
        options?.onQueueChanged?.();
      }
    }

    const remaining = await listOfflineQueue(businessId);
    return {
      syncedCount,
      conflictCount: remaining.filter((q) => q.status === 'conflict').length || conflictCount,
      remainingCount: remaining.length,
      stoppedOnNetworkError,
    };
      },
    ))().finally(() => {
    activeFlushPromises.delete(businessId);
  });

  activeFlushPromises.set(businessId, runner);
  return runner;
}
