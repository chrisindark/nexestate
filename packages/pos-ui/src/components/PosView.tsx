'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Barcode,
  Camera,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Flame,
  Keyboard,
  KeyRound,
  Lock,
  Minus,
  Package,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  Printer,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Split,
  Tag,
  Trash2,
  Unlock,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  BarcodeReference,
  Business,
  CartItem,
  FinanceAccount,
  OrderDocumentType,
  OtcItem,
  PaymentMethod,
  PosCashier,
  PosCashierSettings,
  PosCounterHotkeys,
  PosCustomer,
  PosHeldOrder,
  PrintableReceipt,
  Product,
  SalesOrder,
  SplitTenderMethod,
} from '@nexestate/types';
import {
  cancelHeldOrder,
  checkoutOrder,
  createHeldOrder,
  createOtcItem,
  createProduct,
  deleteOtcItem,
  fetchHeldOrders,
  fetchOtcItems,
  fetchPosCounterSettings,
  fetchPosCustomers,
  fetchPosOrders,
  fetchReceipt,
  formatPaise,
  kickPosCashDrawer,
  rupeesToPaiseExact,
  scanBarcode,
  setOtcItemRecipe,
  updateOtcItem,
} from '@nexestate/api-client';
import { suggestSku } from '../lib/csv';
import { derivePosQuickPicks } from '../lib/pos-quick-picks';
import { buildSplitPaymentsPayload } from '../lib/split-tender';
import { playScanFeedback } from '../lib/scan-feedback';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { CameraBarcodeModal } from './CameraBarcodeModal';
import { DEFAULT_POS_HOTKEYS, PosHotkeysModal } from './PosHotkeysModal';
import { matchesPosHotkey } from '../lib/pos-hotkeys';
import { PrintableReceiptModal } from './PrintableReceiptModal';
import {
  loadPrinterConfig,
  triggerHardwareDrawerKick,
} from '../lib/escpos-printer';
import {
  buildProvisionalOfflineReceipt,
  cacheBusinessCustomers,
  enqueueOfflineCheckout,
  enqueueOfflineCreateProduct,
  findOfflineBarcodeReference,
  findOfflineProductByBarcode,
  getOfflineDeviceTerminalPrefix,
  isNetworkSyncError,
  loadCachedBusinessCustomers,
  saveEditedBarcodeReferenceOffline,
  saveOfflineProductToCache,
  type OfflineCheckoutPayload,
} from '../lib/offline-pos';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  Select,
  useToast,
} from '@nexestate/ui';

interface PosViewProps {
  business: Business;
  products: Product[];
  otcItems?: OtcItem[];
  financeAccounts?: FinanceAccount[];
  propertyName?: string | null;
  standaloneCheckout?: boolean;
  activeCashier?: PosCashier | null;
  cashierSettings?: PosCashierSettings | null;
  cashiers?: PosCashier[];
  onRequestCashierUnlock?: () => void;
  onCashierSessionExpired?: () => void;
  onProductUpdated?: () => void;
  onOtcItemsUpdated?: () => void;
  onOpenInventory?: () => void;
  onOfflineProductCreated?: (product: Product) => void;
  onOfflineQueueChanged?: () => void;
}

function defaultAccountForMethod(
  accounts: FinanceAccount[],
  method: PaymentMethod,
): string {
  const active = accounts.filter((a) => a.status === 'active');
  if (active.length === 0) return '';
  const targetType =
    method === 'CASH' ? 'cash' : method === 'UPI' ? 'upi' : 'bank';
  return (active.find((a) => a.accountType === targetType) ?? active[0]).id;
}

function CartQtyInput({
  name,
  quantity,
  onCommit,
}: {
  name: string;
  quantity: number;
  onCommit: (nextQty: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <input
      type="number"
      min={1}
      aria-label={`Quantity for ${name}`}
      value={draft ?? String(quantity)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = Number.parseInt(raw, 10);
        if (Number.isFinite(parsed) && parsed >= 1) {
          onCommit(parsed);
        }
      }}
      onBlur={() => setDraft(null)}
      className="w-11 h-8 rounded-lg border border-zinc-800 bg-zinc-950 text-center font-semibold text-zinc-100 tabular-nums text-xs focus:border-emerald-500 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
    />
  );
}

export function PosView({
  business,
  products,
  otcItems: otcItemsProp,
  financeAccounts = [],
  propertyName,
  standaloneCheckout = false,
  activeCashier = null,
  cashierSettings = null,
  cashiers = [],
  onRequestCashierUnlock,
  onCashierSessionExpired,
  onProductUpdated,
  onOtcItemsUpdated,
  onOfflineProductCreated,
  onOfflineQueueChanged,
}: PosViewProps) {
  const toast = useToast();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [localOtcItems, setLocalOtcItems] = useState<OtcItem[]>([]);
  const [recentOrders, setRecentOrders] = useState<SalesOrder[]>([]);
  const [isDesktopLandscape, setIsDesktopLandscape] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [manualBarcodeInput, setManualBarcodeInput] = useState<string>('');
  const [scanQty, setScanQty] = useState<string>('1');
  const [unmatchedBarcode, setUnmatchedBarcode] = useState<string | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [keepScannerFocused, setKeepScannerFocused] = useState<boolean>(true);
  const [isScannerSettingsOpen, setIsScannerSettingsOpen] = useState<boolean>(false);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState<boolean>(false);
  const [isQuickAdvancedOpen, setIsQuickAdvancedOpen] = useState<boolean>(false);
  const [lastCameraItemLabel, setLastCameraItemLabel] = useState<string | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const otcContainerRef = useRef<HTMLDivElement | null>(null);
  const otcPriceInputRef = useRef<HTMLInputElement | null>(null);
  const lastBarcodeInputAtRef = useRef<number>(0);
  const burstCharCountRef = useRef<number>(0);
  const autoScanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const otcItems = otcItemsProp ?? localOtcItems;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 1024px) and (orientation: landscape)');
    const sync = () => setIsDesktopLandscape(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const refreshQuickPickOrders = useCallback(async () => {
    if (!isDesktopLandscape) return;
    try {
      const orders = await fetchPosOrders(business.id, 100);
      setRecentOrders(orders);
    } catch {
      // Non-critical shortcut list; leave existing items intact
    }
  }, [business.id, isDesktopLandscape]);

  useEffect(() => {
    if (!isDesktopLandscape) {
      setRecentOrders([]);
      return;
    }
    let active = true;
    fetchPosOrders(business.id, 100)
      .then((orders) => {
        if (active) setRecentOrders(orders);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [business.id, isDesktopLandscape]);

  const quickPicks = useMemo(
    () => derivePosQuickPicks(recentOrders, products, otcItems, 6),
    [recentOrders, products, otcItems],
  );

  const hasQuickPicks =
    quickPicks.mostBoughtInventory.length > 0 ||
    quickPicks.recentInventory.length > 0 ||
    quickPicks.recentOtc.length > 0;

  useEffect(() => {
    if (otcItemsProp !== undefined) return;
    let active = true;
    fetchOtcItems(business.id)
      .then((items) => {
        if (active) setLocalOtcItems(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [business.id, otcItemsProp]);

  const refreshOtcItems = async () => {
    if (onOtcItemsUpdated) {
      onOtcItemsUpdated();
    } else {
      try {
        const fresh = await fetchOtcItems(business.id);
        setLocalOtcItems(fresh);
      } catch {
        // ignore
      }
    }
  };

  // Quick-register unknown scanned barcode modal
  const [quickRegisterOpen, setQuickRegisterOpen] = useState<boolean>(false);
  const [quickRefMatch, setQuickRefMatch] = useState<BarcodeReference | null>(null);
  const [quickBarcode, setQuickBarcode] = useState<string>('');
  const [quickName, setQuickName] = useState<string>('');
  const [quickSku, setQuickSku] = useState<string>('');
  const [quickBrand, setQuickBrand] = useState<string>('');
  const [quickPackSize, setQuickPackSize] = useState<string>('');
  const [quickCategory, setQuickCategory] = useState<string>('General');
  const [quickUnit, setQuickUnit] = useState<string>('packet');
  const [quickCostRupees, setQuickCostRupees] = useState<string>('');
  const [quickMrpRupees, setQuickMrpRupees] = useState<string>('');
  const [quickSellingRupees, setQuickSellingRupees] = useState<string>('');
  const [quickGstPercent, setQuickGstPercent] = useState<string>('0');
  const [quickTaxInclusive, setQuickTaxInclusive] = useState<boolean>(true);
  const [quickHsnSac, setQuickHsnSac] = useState<string>('');
  const [quickStock, setQuickStock] = useState<string>('10');
  const [quickError, setQuickError] = useState<string | null>(null);
  const [isQuickSaving, setIsQuickSaving] = useState<boolean>(false);

  // Quick Over-the-Counter (OTC) Custom Item State & Saved Dropdown
  const [otcName, setOtcName] = useState<string>('');
  const [otcPriceRupees, setOtcPriceRupees] = useState<string>('');
  const [otcQty, setOtcQty] = useState<string>('1');
  const [selectedVariableOtc, setSelectedVariableOtc] = useState<OtcItem | null>(null);
  const [saveOtcForFuture, setSaveOtcForFuture] = useState<boolean>(false);
  const [isOtcDropdownOpen, setIsOtcDropdownOpen] = useState<boolean>(false);
  const [highlightedOtcIndex, setHighlightedOtcIndex] = useState<number>(-1);
  const [isManageOtcOpen, setIsManageOtcOpen] = useState<boolean>(false);
  const [newSavedOtcName, setNewSavedOtcName] = useState<string>('');
  const [newSavedOtcCategory, setNewSavedOtcCategory] = useState<string>('General');
  const [newSavedOtcPriceRupees, setNewSavedOtcPriceRupees] = useState<string>('');
  const [newSavedOtcGstRateBps, setNewSavedOtcGstRateBps] = useState<string>('0');
  const [newSavedOtcTaxInclusive, setNewSavedOtcTaxInclusive] = useState<boolean>(true);
  const [editingOtcId, setEditingOtcId] = useState<string | null>(null);
  const [editOtcName, setEditOtcName] = useState<string>('');
  const [editOtcCategory, setEditOtcCategory] = useState<string>('General');
  const [editOtcPriceRupees, setEditOtcPriceRupees] = useState<string>('');
  const [editOtcGstRateBps, setEditOtcGstRateBps] = useState<string>('0');
  const [editOtcTaxInclusive, setEditOtcTaxInclusive] = useState<boolean>(true);
  const [recipeEditingItemId, setRecipeEditingItemId] = useState<string | null>(null);
  const [recipeDraftRows, setRecipeDraftRows] = useState<
    Array<{ ingredientProductId: string; quantityPerUnit: string }>
  >([]);
  const [otcManageBusy, setOtcManageBusy] = useState<boolean>(false);
  const [otcManageError, setOtcManageError] = useState<string | null>(null);

  // Optional Bill Discount / Tax / Notes & Manager Override
  const [discountRupees, setDiscountRupees] = useState<string>('');
  const [taxRupees, setTaxRupees] = useState<string>('');
  const [customerNotes, setCustomerNotes] = useState<string>('');
  const [managerOverridePin, setManagerOverridePin] = useState<string>('');
  const [managerOverrideCashierId, setManagerOverrideCashierId] = useState<string>('');
  const [requireOverrideFromServer, setRequireOverrideFromServer] = useState<boolean>(false);

  // Slice 2D: Customer Ledger, Held Bills, Document Type, Round-off, Idempotency & Split Tenders
  const [customers, setCustomers] = useState<PosCustomer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [heldOrders, setHeldOrders] = useState<PosHeldOrder[]>([]);
  const [isHeldDrawerOpen, setIsHeldDrawerOpen] = useState<boolean>(false);
  const [holdingBill, setHoldingBill] = useState<boolean>(false);
  const [resumedHoldId, setResumedHoldId] = useState<string | null>(null);
  const [documentType, setDocumentType] = useState<OrderDocumentType>('TAX_INVOICE');
  const [autoRoundOff, setAutoRoundOff] = useState<boolean>(false);
  const [cartIdempotencyKey, setCartIdempotencyKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `pos-${crypto.randomUUID()}`
      : `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );

  // Payment Modal State
  const [isPaymentOpen, setIsPaymentOpen] = useState<boolean>(false);
  const [counterHotkeys, setCounterHotkeys] =
    useState<PosCounterHotkeys>(DEFAULT_POS_HOTKEYS);
  const [isHotkeysModalOpen, setIsHotkeysModalOpen] = useState<boolean>(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [singleMarkPending, setSingleMarkPending] = useState<boolean>(false);
  const [singleExtRef, setSingleExtRef] = useState<string>('');
  const [isSplitMode, setIsSplitMode] = useState<boolean>(false);
  const [splitLegs, setSplitLegs] = useState<
    Array<{
      id: string;
      paymentMethod: SplitTenderMethod;
      amountRupees: string;
      tenderedRupees?: string;
      isPending: boolean;
      externalReference: string;
    }>
  >([]);
  const [cashTenderedRupees, setCashTenderedRupees] = useState<string>('');
  const [postToLedger, setPostToLedger] = useState<boolean>(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const refreshCustomersAndHolds = useCallback(async () => {
    try {
      const [custList, holds] = await Promise.all([
        fetchPosCustomers(business.id),
        fetchHeldOrders(business.id).catch(() => [] as PosHeldOrder[]),
      ]);
      setCustomers(custList);
      setHeldOrders(holds);
      void cacheBusinessCustomers(business.id, custList);
    } catch {
      const cached = await loadCachedBusinessCustomers(business.id);
      if (cached.length > 0) setCustomers(cached);
    }
  }, [business.id]);

  useEffect(() => {
    void refreshCustomersAndHolds();
  }, [refreshCustomersAndHolds]);

  // Receipt Modal State & On-Demand Reprint
  const [receipt, setReceipt] = useState<PrintableReceipt | null>(null);
  const [lastCompletedOrder, setLastCompletedOrder] = useState<{
    id: string;
    orderNumber: string;
    totalPaise: number;
    savedToLedger: boolean;
  } | null>(null);

  const trimmedSearchQuery = searchQuery.trim();
  const hasSearchQuery = trimmedSearchQuery.length > 0;

  const filteredProducts = useMemo(() => {
    const q = trimmedSearchQuery.toLowerCase();
    if (!q) return [];
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)),
    );
  }, [products, trimmedSearchQuery]);

  const cartQtyById = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      if (item.itemType === 'inventory' && item.product) {
        map.set(item.product.id, item.quantity);
      }
    }
    return map;
  }, [cart]);

  const addInventoryToCart = (product: Product, quantity = 1) => {
    if (product.currentStock <= 0) {
      toast.error(`${product.name} is out of stock`);
      return;
    }

    const currentQty = cartQtyById.get(product.id) ?? 0;
    if (currentQty + quantity > product.currentStock) {
      toast.error(
        'Stock limit reached',
        `Only ${product.currentStock} ${product.unit}(s) available for ${product.name}.`,
      );
      return;
    }

    setCart((prev) => {
      const key = `inv:${product.id}`;
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) =>
          item.key === key
            ? { ...item, quantity: Math.min(product.currentStock, item.quantity + quantity) }
            : item,
        );
      }
      return [
        ...prev,
        {
          key,
          itemType: 'inventory',
          name: product.name,
          unitPricePaise: product.sellingPricePaise,
          quantity,
          barcode: product.barcode ?? null,
          product,
        },
      ];
    });

    setUnmatchedBarcode(null);
    toast.success(`Added ${product.name}`);
  };

  const focusBarcodeInput = (selectAll = false) => {
    requestAnimationFrame(() => {
      barcodeInputRef.current?.focus();
      if (selectAll) barcodeInputRef.current?.select();
    });
  };

  useEffect(() => {
    focusBarcodeInput();
  }, [business.id]);

  useEffect(() => {
    if (
      keepScannerFocused &&
      !isPaymentOpen &&
      !receipt &&
      !quickRegisterOpen &&
      !isCameraOpen &&
      !isManageOtcOpen
    ) {
      focusBarcodeInput();
    }
  }, [
    keepScannerFocused,
    isPaymentOpen,
    receipt,
    quickRegisterOpen,
    isCameraOpen,
    isManageOtcOpen,
  ]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (otcContainerRef.current && !otcContainerRef.current.contains(e.target as Node)) {
        setIsOtcDropdownOpen(false);
        setHighlightedOtcIndex(-1);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const filteredOtcItems = useMemo(() => {
    const q = otcName.trim().toLowerCase();
    if (!q) return otcItems;
    return otcItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
  }, [otcItems, otcName]);

  const addOtcLineToCart = (
    name: string,
    pricePaise: number,
    qty: number,
    barcodeValue?: string | null,
    otcMeta?: {
      otcItemId?: string;
      gstRateBps?: number;
      taxInclusive?: boolean;
    },
  ) => {
    setCart((prev) => {
      const existing = prev.find(
        (item) =>
          item.itemType === 'custom_otc' &&
          item.name.toLowerCase() === name.toLowerCase() &&
          item.unitPricePaise === pricePaise &&
          (item.otcItemId ?? null) === (otcMeta?.otcItemId ?? null),
      );
      if (existing) {
        return prev.map((item) =>
          item.key === existing.key ? { ...item, quantity: item.quantity + qty } : item,
        );
      }
      const key = `otc:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return [
        ...prev,
        {
          key,
          itemType: 'custom_otc',
          otcItemId: otcMeta?.otcItemId,
          name,
          unitPricePaise: pricePaise,
          gstRateBps: otcMeta?.gstRateBps,
          taxInclusive: otcMeta?.taxInclusive,
          quantity: qty,
          barcode: barcodeValue ?? null,
        },
      ];
    });
  };

  const handleSelectSavedOtc = (item: OtcItem) => {
    setIsOtcDropdownOpen(false);
    setHighlightedOtcIndex(-1);
    const qty = Math.max(1, Number.parseInt(otcQty, 10) || 1);

    if (item.defaultPricePaise <= 0) {
      setSelectedVariableOtc(item);
      setOtcName(item.name);
      setOtcPriceRupees('');
      requestAnimationFrame(() => otcPriceInputRef.current?.focus());
      return;
    }

    setSelectedVariableOtc(null);
    addOtcLineToCart(item.name, item.defaultPricePaise, qty, unmatchedBarcode, {
      otcItemId: item.id,
      gstRateBps: item.gstRateBps,
      taxInclusive: item.taxInclusive,
    });
    toast.success(`Added ${item.name}`, `${formatPaise(item.defaultPricePaise)} × ${qty}`);
    setOtcName('');
    setOtcPriceRupees('');
    setOtcQty('1');
    setUnmatchedBarcode(null);
    if (keepScannerFocused) focusBarcodeInput();
  };

  const handleAddOtcItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = otcName.trim();
    if (!trimmedName) {
      toast.error('Item name required', 'Enter a description for the over-the-counter item.');
      return;
    }
    const pricePaise = rupeesToPaiseExact(otcPriceRupees);
    if (Number.isNaN(pricePaise) || pricePaise < 0 || !otcPriceRupees.trim()) {
      toast.error('Invalid price', 'Enter a valid item price in ₹.');
      return;
    }
    const qty = Math.max(1, Number.parseInt(otcQty, 10) || 1);

    const matchedOtc =
      selectedVariableOtc &&
      selectedVariableOtc.name.toLowerCase() === trimmedName.toLowerCase()
        ? selectedVariableOtc
        : otcItems.find(
            (existing) => existing.name.toLowerCase() === trimmedName.toLowerCase(),
          );

    addOtcLineToCart(
      trimmedName,
      pricePaise,
      qty,
      unmatchedBarcode,
      matchedOtc
        ? {
            otcItemId: matchedOtc.id,
            gstRateBps: matchedOtc.gstRateBps,
            taxInclusive: matchedOtc.taxInclusive,
          }
        : undefined,
    );

    let savedNote = formatPaise(pricePaise);
    if (saveOtcForFuture) {
      const alreadyExists = otcItems.some(
        (existing) => existing.name.toLowerCase() === trimmedName.toLowerCase(),
      );
      if (!alreadyExists) {
        try {
          await createOtcItem(business.id, {
            name: trimmedName,
            defaultPricePaise: pricePaise,
          });
          savedNote = `${formatPaise(pricePaise)} · Saved to quick list`;
          void refreshOtcItems();
        } catch {
          // Still added to bill even if duplicate/save skipped
        }
      }
    }

    toast.success(`Added OTC item: ${trimmedName}`, savedNote);
    setSelectedVariableOtc(null);
    setOtcName('');
    setOtcPriceRupees('');
    setOtcQty('1');
    setSaveOtcForFuture(false);
    setIsOtcDropdownOpen(false);
    setHighlightedOtcIndex(-1);
    setUnmatchedBarcode(null);
    if (keepScannerFocused) focusBarcodeInput();
  };

  const handleCreateSavedOtc = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtcManageError(null);
    const trimmedName = newSavedOtcName.trim();
    if (!trimmedName) {
      setOtcManageError('Item name is required.');
      return;
    }
    const pricePaise = rupeesToPaiseExact(newSavedOtcPriceRupees || '0');
    if (Number.isNaN(pricePaise) || pricePaise < 0) {
      setOtcManageError('Enter a valid non-negative price in ₹.');
      return;
    }
    setOtcManageBusy(true);
    try {
      await createOtcItem(business.id, {
        name: trimmedName,
        category: newSavedOtcCategory.trim() || 'General',
        defaultPricePaise: pricePaise,
        gstRateBps: Number.parseInt(newSavedOtcGstRateBps, 10) || 0,
        taxInclusive: newSavedOtcTaxInclusive,
      });
      setNewSavedOtcName('');
      setNewSavedOtcPriceRupees('');
      setNewSavedOtcGstRateBps('0');
      setNewSavedOtcTaxInclusive(true);
      toast.success(`Saved "${trimmedName}" to quick list`);
      await refreshOtcItems();
    } catch (err: unknown) {
      setOtcManageError(err instanceof Error ? err.message : 'Unable to save OTC item.');
    } finally {
      setOtcManageBusy(false);
    }
  };

  const startEditingOtc = (item: OtcItem) => {
    setOtcManageError(null);
    setRecipeEditingItemId(null);
    setEditingOtcId(item.id);
    setEditOtcName(item.name);
    setEditOtcCategory(item.category || 'General');
    setEditOtcPriceRupees((item.defaultPricePaise / 100).toFixed(2));
    setEditOtcGstRateBps(String(item.gstRateBps ?? 0));
    setEditOtcTaxInclusive(item.taxInclusive !== false);
  };

  const handleSaveEditedOtc = async (itemId: string) => {
    setOtcManageError(null);
    const trimmedName = editOtcName.trim();
    if (!trimmedName) {
      setOtcManageError('Item name cannot be empty.');
      return;
    }
    const pricePaise = rupeesToPaiseExact(editOtcPriceRupees || '0');
    if (Number.isNaN(pricePaise) || pricePaise < 0) {
      setOtcManageError('Enter a valid non-negative price in ₹.');
      return;
    }
    setOtcManageBusy(true);
    try {
      await updateOtcItem(business.id, itemId, {
        name: trimmedName,
        category: editOtcCategory.trim() || 'General',
        defaultPricePaise: pricePaise,
        gstRateBps: Number.parseInt(editOtcGstRateBps, 10) || 0,
        taxInclusive: editOtcTaxInclusive,
      });
      setEditingOtcId(null);
      toast.success('Updated OTC quick item');
      await refreshOtcItems();
    } catch (err: unknown) {
      setOtcManageError(err instanceof Error ? err.message : 'Unable to update OTC item.');
    } finally {
      setOtcManageBusy(false);
    }
  };

  const startEditingRecipe = (item: OtcItem) => {
    setOtcManageError(null);
    setEditingOtcId(null);
    if (recipeEditingItemId === item.id) {
      setRecipeEditingItemId(null);
      return;
    }
    setRecipeEditingItemId(item.id);
    const existing = item.recipeIngredients ?? [];
    if (existing.length > 0) {
      setRecipeDraftRows(
        existing.map((r) => ({
          ingredientProductId: r.ingredientProductId,
          quantityPerUnit: String(r.quantityPerUnit),
        })),
      );
    } else if (products.length > 0) {
      setRecipeDraftRows([{ ingredientProductId: products[0].id, quantityPerUnit: '1' }]);
    } else {
      setRecipeDraftRows([]);
    }
  };

  const handleSaveRecipe = async (item: OtcItem) => {
    setOtcManageError(null);
    const cleaned: Array<{ ingredientProductId: string; quantityPerUnit: number }> = [];
    const seen = new Set<string>();
    for (const row of recipeDraftRows) {
      if (!row.ingredientProductId) continue;
      const qty = Number.parseInt(row.quantityPerUnit, 10);
      if (!Number.isFinite(qty) || qty < 1) {
        setOtcManageError('Each recipe ingredient quantity must be a whole number of at least 1.');
        return;
      }
      if (seen.has(row.ingredientProductId)) {
        setOtcManageError('Select each ingredient only once per recipe.');
        return;
      }
      seen.add(row.ingredientProductId);
      cleaned.push({ ingredientProductId: row.ingredientProductId, quantityPerUnit: qty });
    }
    setOtcManageBusy(true);
    try {
      await setOtcItemRecipe(business.id, item.id, cleaned);
      setRecipeEditingItemId(null);
      toast.success(
        cleaned.length > 0
          ? `Saved ${cleaned.length} recipe ingredient(s) for ${item.name}`
          : `Cleared recipe for ${item.name}`,
      );
      await refreshOtcItems();
    } catch (err: unknown) {
      setOtcManageError(err instanceof Error ? err.message : 'Unable to save recipe.');
    } finally {
      setOtcManageBusy(false);
    }
  };

  const handleDeleteSavedOtc = async (item: OtcItem) => {
    setOtcManageError(null);
    setOtcManageBusy(true);
    try {
      await deleteOtcItem(business.id, item.id);
      if (editingOtcId === item.id) setEditingOtcId(null);
      toast.success(`Removed "${item.name}" from quick list`);
      await refreshOtcItems();
    } catch (err: unknown) {
      setOtcManageError(err instanceof Error ? err.message : 'Unable to remove OTC item.');
    } finally {
      setOtcManageBusy(false);
    }
  };

  const updateQuantity = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.key !== key) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (
            item.itemType === 'inventory' &&
            item.product &&
            nextQty > item.product.currentStock
          ) {
            toast.error(
              'Stock limit reached',
              `Only ${item.product.currentStock} available for ${item.name}.`,
            );
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter((item): item is CartItem => item !== null),
    );
  };

  const setExactQuantity = (key: string, rawQty: number) => {
    if (!Number.isFinite(rawQty)) return;
    const clamped = Math.max(1, Math.floor(rawQty));
    setCart((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        if (
          item.itemType === 'inventory' &&
          item.product &&
          clamped > item.product.currentStock
        ) {
          toast.error(
            'Stock limit reached',
            `Only ${item.product.currentStock} ${item.product.unit}(s) available for ${item.name}.`,
          );
          return { ...item, quantity: Math.max(1, item.product.currentStock) };
        }
        return { ...item, quantity: clamped };
      }),
    );
  };

  const removeFromCart = (key: string) => {
    setCart((prev) => prev.filter((item) => item.key !== key));
  };

  const newCartIdempotencyKey = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `pos-${crypto.randomUUID()}`
      : `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  // Synchronous in-flight guards (state alone races on burst double-submit).
  const checkoutInFlightRef = useRef(false);
  const quickRegisterInFlightRef = useRef(false);
  const failedCartSnapshotRef = useRef<{ sig: string } | null>(null);

  const clearCart = () => {
    setCart([]);
    setDiscountRupees('');
    setTaxRupees('');
    setCustomerNotes('');
    setSelectedCustomerId('');
    setResumedHoldId(null);
    setDocumentType('TAX_INVOICE');
    setAutoRoundOff(false);
    setManagerOverridePin('');
    setManagerOverrideCashierId('');
    setRequireOverrideFromServer(false);
    failedCartSnapshotRef.current = null;
    setCartIdempotencyKey(newCartIdempotencyKey());
  };

  const handleHoldCurrentCart = async () => {
    if (cart.length === 0 || holdingBill) return;
    if (
      cart.some(
        (i) =>
          i.itemType === 'inventory' && i.product?.id.startsWith('offprod-'),
      )
    ) {
      toast.error(
        'Offline items cannot be parked yet',
        'Sync the queued item first, or remove it from this bill.',
      );
      return;
    }
    setHoldingBill(true);
    try {
      const label =
        customerNotes.trim() ||
        customers.find((c) => c.id === selectedCustomerId)?.name ||
        `Bill (${cart.length} items)`;
      await createHeldOrder(business.id, {
        holdLabel: label,
        customerId: selectedCustomerId || undefined,
        discountPaise: discountPaise > 0 ? discountPaise : 0,
        taxPaise: manualTaxPaise > 0 ? manualTaxPaise : 0,
        customerNotes: customerNotes.trim() || undefined,
        items: buildCheckoutItems(cart),
      });
      clearCart();
      toast.success('Bill parked', 'Resume it anytime from Held Bills.');
      await refreshCustomersAndHolds();
    } catch (err: unknown) {
      toast.error(
        'Could not hold bill',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setHoldingBill(false);
    }
  };

  const handleResumeHeldOrder = (hold: PosHeldOrder) => {
    const restored: CartItem[] = [];
    for (const hi of hold.items) {
      if (hi.itemType === 'custom_otc') {
        restored.push({
          key: `otc:${hi.otcItemId || hi.customName}:${Date.now()}:${Math.random()}`,
          itemType: 'custom_otc',
          otcItemId: hi.otcItemId,
          name: hi.customName || 'OTC Item',
          unitPricePaise: hi.unitPricePaise ?? 0,
          gstRateBps: hi.gstRateBps ?? 0,
          taxInclusive: hi.taxInclusive ?? true,
          barcode: hi.barcode,
          quantity: hi.quantity,
        });
      } else if (hi.productId) {
        const prod = products.find((p) => p.id === hi.productId);
        if (prod) {
          restored.push({
            key: `inv:${prod.id}`,
            itemType: 'inventory',
            name: prod.name,
            unitPricePaise: prod.sellingPricePaise,
            gstRateBps: prod.gstRateBps,
            taxInclusive: prod.taxInclusive,
            barcode: prod.barcode,
            quantity: hi.quantity,
            product: prod,
          });
        }
      }
    }
    setCart(restored);
    setSelectedCustomerId(hold.customerId ?? '');
    setDiscountRupees(
      hold.discountPaise > 0 ? (hold.discountPaise / 100).toFixed(2) : '',
    );
    setTaxRupees(hold.taxPaise > 0 ? (hold.taxPaise / 100).toFixed(2) : '');
    setCustomerNotes(hold.customerNotes ?? '');
    setResumedHoldId(hold.id);
    setCartIdempotencyKey(newCartIdempotencyKey());
    setIsHeldDrawerOpen(false);
    toast.success(`Resumed held bill${hold.holdLabel ? `: ${hold.holdLabel}` : ''}`);
  };

  const openQuickRegisterModal = (code: string, ref: BarcodeReference | null) => {
    setQuickRefMatch(ref);
    setQuickBarcode(code);
    setQuickName(ref?.name ?? '');
    setQuickBrand(ref?.brand ?? '');
    setQuickPackSize(ref?.packSize ?? '');
    setQuickCategory(ref?.category || 'General');
    setQuickSku(suggestSku(ref?.name, code));
    setQuickUnit('packet');
    setQuickCostRupees('');
    setQuickMrpRupees('');
    setQuickSellingRupees('');
    setQuickGstPercent('0');
    setQuickTaxInclusive(true);
    setQuickHsnSac('');
    setQuickStock('10');
    setQuickError(null);
    setQuickRegisterOpen(true);
  };

  const handleQuickRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickRegisterInFlightRef.current) return;
    setQuickError(null);

    const name = quickName.trim();
    if (!name) {
      setQuickError('Product name is required.');
      return;
    }

    const costPaise = quickCostRupees.trim()
      ? rupeesToPaiseExact(quickCostRupees)
      : 0;
    const mrpPaise = quickMrpRupees.trim()
      ? rupeesToPaiseExact(quickMrpRupees)
      : undefined;
    const sellingPaise = quickSellingRupees.trim()
      ? rupeesToPaiseExact(quickSellingRupees)
      : (mrpPaise ?? NaN);

    if (Number.isNaN(costPaise) || costPaise < 0) {
      setQuickError('Enter a valid purchase price in ₹.');
      return;
    }
    if (mrpPaise !== undefined && (Number.isNaN(mrpPaise) || mrpPaise < 0)) {
      setQuickError('Enter a valid MRP in ₹.');
      return;
    }
    if (Number.isNaN(sellingPaise) || sellingPaise <= 0) {
      setQuickError('Enter a valid selling price or MRP greater than ₹0.');
      return;
    }

    const gstPct = Number.parseFloat(quickGstPercent || '0');
    const stock = Math.max(0, Number.parseInt(quickStock, 10) || 0);
    const rawSku = quickSku.trim() || suggestSku(name, quickBarcode);
    const sku = rawSku.replace(/\s+/g, '-').toUpperCase();

    const finalPayload = {
      name,
      sku,
      barcode: quickBarcode.trim() || undefined,
      category: quickCategory.trim() || 'General',
      brand: quickBrand.trim() || undefined,
      packSize: quickPackSize.trim() || undefined,
      hsnSacCode: quickHsnSac.trim() || undefined,
      costPricePaise: costPaise,
      mrpPaise,
      sellingPricePaise: sellingPaise,
      gstRateBps: Number.isFinite(gstPct) ? Math.round(gstPct * 100) : 0,
      taxInclusive: quickTaxInclusive,
      currentStock: stock,
      unit: quickUnit,
    };

    const duplicateProduct = products.find(
      (p) =>
        p.sku?.toUpperCase() === sku ||
        (finalPayload.barcode && p.barcode === finalPayload.barcode),
    );
    if (duplicateProduct) {
      const msg = `"${duplicateProduct.name}" already exists in this shop's catalog (same SKU or barcode).`;
      setQuickError(msg);
      toast.error('Duplicate item', msg);
      return;
    }

    const addSavedProductToCartAndCache = async (
      savedProduct: Product,
      isOfflineCreated: boolean,
    ) => {
      await saveOfflineProductToCache(savedProduct, isOfflineCreated);
      if (savedProduct.barcode) {
        await saveEditedBarcodeReferenceOffline(
          {
            barcode: savedProduct.barcode,
            name: savedProduct.name,
            brand: savedProduct.brand,
            packSize: savedProduct.packSize,
            category: savedProduct.category,
          },
          business.id,
        );
      }
      if (isOfflineCreated) {
        onOfflineProductCreated?.(savedProduct);
        onOfflineQueueChanged?.();
      } else {
        onProductUpdated?.();
      }
      setQuickRegisterOpen(false);
      setUnmatchedBarcode(null);
      if (savedProduct.currentStock > 0) {
        const requestedQty = Math.max(1, Number.parseInt(scanQty, 10) || 1);
        const addQty = Math.min(savedProduct.currentStock, requestedQty);
        addInventoryToCart(savedProduct, addQty);
        if (scanQty !== '1') setScanQty('1');
      } else {
        toast.success(
          isOfflineCreated
            ? `Saved "${savedProduct.name}" offline (queued for sync)`
            : `Saved "${savedProduct.name}" to inventory`,
        );
      }
    };

    quickRegisterInFlightRef.current = true;
    setIsQuickSaving(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const { localProduct } = await enqueueOfflineCreateProduct({
          businessId: business.id,
          payload: finalPayload,
        });
        await addSavedProductToCartAndCache(localProduct, true);
        toast.success(
          `Saved "${localProduct.name}" offline`,
          'Edited details cached locally and queued for sync.',
        );
        return;
      }

      const created = await createProduct(business.id, finalPayload);
      await addSavedProductToCartAndCache(created, false);
    } catch (err: unknown) {
      if (isNetworkSyncError(err)) {
        try {
          const { localProduct } = await enqueueOfflineCreateProduct({
            businessId: business.id,
            payload: finalPayload,
          });
          await addSavedProductToCartAndCache(localProduct, true);
          toast.success(
            `Saved "${localProduct.name}" offline`,
            'Connection lost — edited SKU cached & queued for sync.',
          );
        } catch (queueErr: unknown) {
          const queueMsg =
            queueErr instanceof Error
              ? queueErr.message
              : 'Offline storage unavailable.';
          setQuickError(queueMsg);
          toast.error('Could not save product offline', queueMsg);
        }
        return;
      }
      const msg = err instanceof Error ? err.message : 'Failed to save product';
      setQuickError(msg);
      toast.error('Could not save product', msg);
    } finally {
      quickRegisterInFlightRef.current = false;
      setIsQuickSaving(false);
    }
  };

  const handleBarcodeScanned = async (barcode: string, qtyOverride?: number) => {
    const code = barcode.trim();
    if (!code) return;

    const qtyToAdd = qtyOverride ?? Math.max(1, Number.parseInt(scanQty, 10) || 1);

    const localMatch = products.find((p) => p.barcode === code);
    if (localMatch) {
      if (soundEnabled) playScanFeedback('success');
      setLastCameraItemLabel(
        `${localMatch.name} × ${qtyToAdd} · ${formatPaise(localMatch.sellingPricePaise)}`,
      );
      addInventoryToCart(localMatch, qtyToAdd);
      if (scanQty !== '1') setScanQty('1');
      return;
    }

    const resolveFromOfflineCache = async () => {
      const cachedProduct = await findOfflineProductByBarcode(business.id, code);
      if (cachedProduct) {
        if (soundEnabled) playScanFeedback('success');
        setLastCameraItemLabel(
          `${cachedProduct.name} × ${qtyToAdd} · ${formatPaise(cachedProduct.sellingPricePaise)}`,
        );
        addInventoryToCart(cachedProduct, qtyToAdd);
        if (scanQty !== '1') setScanQty('1');
        return true;
      }

      const cachedRef = await findOfflineBarcodeReference(code, business.id);
      if (soundEnabled) playScanFeedback('error');
      setLastCameraItemLabel(null);
      setIsCameraOpen(false);
      setUnmatchedBarcode(code);
      if (cachedRef) {
        openQuickRegisterModal(code, cachedRef);
        toast.success(
          `Found "${cachedRef.name}" in offline barcode catalog`,
          'Review or edit details below to save locally & add to bill.',
        );
      } else {
        openQuickRegisterModal(code, null);
        toast.error(
          `Barcode "${code}" not found offline`,
          'Enter item details once to queue for sync, or bill as OTC.',
        );
      }
      return true;
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await resolveFromOfflineCache();
      return;
    }

    try {
      const result = await scanBarcode(business.id, code);
      if (result.status === 'found_in_inventory') {
        if (soundEnabled) playScanFeedback('success');
        setLastCameraItemLabel(
          `${result.product.name} × ${qtyToAdd} · ${formatPaise(result.product.sellingPricePaise)}`,
        );
        addInventoryToCart(result.product, qtyToAdd);
        if (scanQty !== '1') setScanQty('1');
        onProductUpdated?.();
        return;
      }

      if (soundEnabled) playScanFeedback('error');
      setLastCameraItemLabel(null);
      setIsCameraOpen(false);
      setUnmatchedBarcode(code);
      if (result.status === 'found_in_reference') {
        openQuickRegisterModal(code, result.reference);
        toast.success(
          `Found "${result.reference.name}" in barcode reference`,
          'Enter purchase price, MRP/selling price, GST%, and opening stock to save.',
        );
      } else {
        openQuickRegisterModal(code, null);
        toast.error(
          `Barcode "${code}" not in inventory`,
          'Enter details once to save to catalog, or bill as OTC.',
        );
      }
    } catch (err: unknown) {
      if (isNetworkSyncError(err)) {
        await resolveFromOfflineCache();
      } else {
        playScanFeedback('error');
        toast.error(
          'Barcode lookup failed',
          err instanceof Error ? err.message : 'Request failed.',
        );
      }
    }
  };

  useBarcodeScanner({
    onScan: (code) => void handleBarcodeScanned(code),
    enabled:
      !isPaymentOpen &&
      !receipt &&
      !quickRegisterOpen &&
      !isCameraOpen &&
      !isManageOtcOpen,
  });

  const clearAutoScanTimer = () => {
    if (autoScanTimerRef.current !== null) {
      clearTimeout(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }
  };

  const handleBarcodeInputChange = (nextValue: string) => {
    setManualBarcodeInput(nextValue);
    clearAutoScanTimer();

    const trimmed = nextValue.trim();
    if (!trimmed) {
      burstCharCountRef.current = 0;
      lastBarcodeInputAtRef.current = 0;
      return;
    }

    const now = Date.now();
    const delta = now - lastBarcodeInputAtRef.current;
    lastBarcodeInputAtRef.current = now;

    if (delta <= 120) {
      burstCharCountRef.current += 1;
    } else {
      burstCharCountRef.current = 1;
    }

    // 1. Instant auto-select when input matches a catalog product barcode
    const exactMatch = products.find((p) => p.barcode === trimmed);
    if (exactMatch) {
      autoScanTimerRef.current = setTimeout(() => {
        setManualBarcodeInput('');
        burstCharCountRef.current = 0;
        void handleBarcodeScanned(trimmed);
      }, 100);
      return;
    }

    // 2. Fast Bluetooth/USB HID burst without trailing Enter (e.g. >= 6 chars sent rapidly)
    if (burstCharCountRef.current >= 6 && trimmed.length >= 6) {
      autoScanTimerRef.current = setTimeout(() => {
        setManualBarcodeInput('');
        burstCharCountRef.current = 0;
        void handleBarcodeScanned(trimmed);
      }, 180);
    }
  };

  const handleManualBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearAutoScanTimer();
    burstCharCountRef.current = 0;
    const code = manualBarcodeInput.trim();
    if (!code) return;
    setManualBarcodeInput('');
    void handleBarcodeScanned(code);
  };

  const subtotalPaise = useMemo(
    () => cart.reduce((acc, item) => acc + item.unitPricePaise * item.quantity, 0),
    [cart],
  );

  const discountPaise = useMemo(() => {
    const parsed = rupeesToPaiseExact(discountRupees || '0');
    if (Number.isNaN(parsed) || parsed < 0) return 0;
    return Math.min(subtotalPaise, parsed);
  }, [discountRupees, subtotalPaise]);

  const resolveCartTaxConfig = (item: CartItem) => {
    if (item.itemType === 'inventory' && item.product) {
      return {
        rateBps: item.product.gstRateBps ?? 0,
        taxInclusive: item.product.taxInclusive !== false,
      };
    }
    return {
      rateBps: item.gstRateBps ?? 0,
      taxInclusive: item.taxInclusive !== false,
    };
  };

  const exclusiveItemTaxPaise = useMemo(
    () =>
      cart.reduce((acc, item) => {
        const { rateBps, taxInclusive } = resolveCartTaxConfig(item);
        if (rateBps <= 0 || taxInclusive) return acc;
        return acc + Math.round((item.unitPricePaise * item.quantity * rateBps) / 10000);
      }, 0),
    [cart],
  );

  const includedGstPaise = useMemo(
    () =>
      cart.reduce((acc, item) => {
        const { rateBps, taxInclusive } = resolveCartTaxConfig(item);
        if (rateBps <= 0 || !taxInclusive) return acc;
        const gross = item.unitPricePaise * item.quantity;
        return acc + Math.round((gross * rateBps) / (10000 + rateBps));
      }, 0),
    [cart],
  );

  const manualTaxPaise = useMemo(() => {
    const parsed = rupeesToPaiseExact(taxRupees || '0');
    return Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
  }, [taxRupees]);

  const taxPaise = manualTaxPaise + exclusiveItemTaxPaise;

  const rawTotalPaise = useMemo(
    () => Math.max(0, subtotalPaise - discountPaise) + taxPaise,
    [subtotalPaise, discountPaise, taxPaise],
  );

  const roundOffPaise = useMemo(() => {
    if (!autoRoundOff || rawTotalPaise <= 0) return 0;
    return Math.round(rawTotalPaise / 100) * 100 - rawTotalPaise;
  }, [autoRoundOff, rawTotalPaise]);

  const totalPaise = useMemo(
    () => Math.max(0, rawTotalPaise + roundOffPaise),
    [rawTotalPaise, roundOffPaise],
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const discountLimitBps = cashierSettings?.cashierDiscountLimitBps ?? 1000;
  const discountBps =
    subtotalPaise > 0 ? Math.round((discountPaise * 10000) / subtotalPaise) : 0;
  const managers = cashiers.filter(
    (c) => c.isActive && c.role === 'manager',
  );
  const needsManagerDiscountOverride = Boolean(
    discountPaise > 0 &&
      subtotalPaise > 0 &&
      discountBps > discountLimitBps &&
      activeCashier?.role !== 'manager' &&
      managers.length > 0,
  );
  const showManagerOverrideField =
    needsManagerDiscountOverride || requireOverrideFromServer;

  const cartSignature = () =>
    JSON.stringify({
      items: cart.map((i) => [
        i.itemType,
        i.product?.id ?? i.otcItemId ?? i.name,
        i.quantity,
        i.unitPricePaise,
      ]),
      discountPaise,
      manualTaxPaise,
      documentType,
      customerId: selectedCustomerId,
    });

  // If a checkout attempt failed and the cashier edits the cart, the old
  // idempotency key must rotate — reusing it with a different payload is
  // a permanent 409. An unchanged retry keeps the same key (safe replay).
  useEffect(() => {
    const snapshot = failedCartSnapshotRef.current;
    if (!snapshot) return;
    if (cartSignature() !== snapshot.sig) {
      failedCartSnapshotRef.current = null;
      setCartIdempotencyKey(newCartIdempotencyKey());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, discountPaise, manualTaxPaise, documentType, selectedCustomerId]);

  const totalItemCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );

  const cashTenderedPaise = useMemo(() => {
    const val = rupeesToPaiseExact(cashTenderedRupees || '0');
    return Number.isNaN(val) ? 0 : val;
  }, [cashTenderedRupees]);

  const changeReturnedPaise = useMemo(() => {
    if (paymentMethod !== 'CASH' || cashTenderedPaise < totalPaise) return 0;
    return cashTenderedPaise - totalPaise;
  }, [paymentMethod, cashTenderedPaise, totalPaise]);

  const openPaymentModal = () => {
    setPaymentError(null);
    setCashTenderedRupees((totalPaise / 100).toFixed(2));
    setPaymentMethod('CASH');
    setSingleMarkPending(false);
    setSingleExtRef('');
    setIsSplitMode(false);
    const half = Math.floor(totalPaise / 2);
    setSplitLegs([
      {
        id: 'leg-1',
        paymentMethod: 'CASH',
        amountRupees: (half / 100).toFixed(2),
        isPending: false,
        externalReference: '',
      },
      {
        id: 'leg-2',
        paymentMethod: 'UPI',
        amountRupees: ((totalPaise - half) / 100).toFixed(2),
        isPending: false,
        externalReference: '',
      },
    ]);
    setPostToLedger(true);
    setSelectedAccountId(defaultAccountForMethod(financeAccounts, 'CASH'));
    setIsPaymentOpen(true);
  };

  const selectPaymentMode = (mode: PaymentMethod) => {
    setPaymentMethod(mode);
    setSingleMarkPending(false);
    setPaymentError(null);
    if (mode === 'CREDIT') {
      setPostToLedger(false);
    } else {
      setPostToLedger(true);
      setSelectedAccountId(defaultAccountForMethod(financeAccounts, mode));
    }
  };

  const buildCheckoutItems = (items: CartItem[]) =>
    items.map((item) =>
      item.itemType === 'custom_otc'
        ? {
            itemType: 'custom_otc' as const,
            otcItemId: item.otcItemId,
            customName: item.name,
            unitPricePaise: item.unitPricePaise,
            gstRateBps: item.gstRateBps,
            taxInclusive: item.taxInclusive,
            barcode: item.barcode ?? undefined,
            quantity: item.quantity,
          }
        : {
            itemType: 'inventory' as const,
            productId: item.product!.id,
            quantity: item.quantity,
          },
    );

  const queueCheckoutOfflineFromCart = async (
    payload: OfflineCheckoutPayload,
    opts: {
      paymentLabel: string;
      paidPaise: number;
      amountDuePaise: number;
      cashTendered?: number;
      changeReturnedPaise?: number;
      openReceiptModal: boolean;
    },
  ): Promise<boolean> => {
    const terminalPrefix = await getOfflineDeviceTerminalPrefix();
    const provisionalSeq = `OFF-${terminalPrefix}-${Date.now().toString().slice(-4)}`;
    const offlineCreatedAt = new Date().toISOString();
    const lineItems = cart.map((item) => {
      const taxCfg = resolveCartTaxConfig(item);
      return {
        productName: item.name,
        itemType: item.itemType,
        hsnSacCode: item.product?.hsnSacCode ?? null,
        gstRateBps: taxCfg.rateBps,
        taxInclusive: taxCfg.taxInclusive,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        totalPaise: item.unitPricePaise * item.quantity,
      };
    });
    const receiptPreview = buildProvisionalOfflineReceipt({
      business,
      propertyName,
      provisionalRef: provisionalSeq,
      terminalPrefix,
      offlineCreatedAt,
      cashierName: activeCashier?.displayName ?? null,
      customerName: selectedCustomer?.name ?? null,
      customerPhone: selectedCustomer?.phone ?? null,
      lineItems,
      subtotalPaise,
      discountPaise,
      taxPaise,
      roundOffPaise,
      totalPaise,
      paidPaise: opts.paidPaise,
      amountDuePaise: opts.amountDuePaise,
      paymentMethod: payload.paymentMethod,
      payments: payload.payments,
      cashTenderedPaise: opts.cashTendered,
      changeReturnedPaise:
        opts.changeReturnedPaise ??
        (opts.cashTendered !== undefined && opts.cashTendered > totalPaise
          ? opts.cashTendered - totalPaise
          : 0),
      documentType: payload.documentType,
    });

    let queued: Awaited<ReturnType<typeof enqueueOfflineCheckout>>;
    try {
      queued = await enqueueOfflineCheckout({
        business,
        propertyName,
        payload: {
          ...payload,
          terminalPrefix,
          offlineCreatedAt,
        },
        totalPaise,
        paymentLabel: opts.paymentLabel,
        cashierName: activeCashier?.displayName ?? null,
        customerName: selectedCustomer?.name ?? null,
        printableReceiptPreview: receiptPreview,
      });
    } catch (err: unknown) {
      // Persistence failed: cart stays intact, no success claim, no kick.
      toast.error(
        'Could not save bill offline',
        err instanceof Error
          ? `${err.message} Cart kept — free storage / leave private mode and try again.`
          : 'Offline storage unavailable. Cart kept.',
      );
      return false;
    }

    if (opts.openReceiptModal) {
      setReceipt(queued.printableReceiptPreview);
    }

    const hwCfg = loadPrinterConfig();
    const hasCapturedCash =
      payload.paymentMethod === 'CASH' ||
      Boolean(
        payload.payments?.some(
          (p) =>
            p.paymentMethod === 'CASH' &&
            p.paymentState !== 'PENDING' &&
            p.paymentState !== 'FAILED',
        ),
      );
    if (hwCfg.transport !== 'browser' && hwCfg.autoKickOnCash && hasCapturedCash) {
      const kickRes = await triggerHardwareDrawerKick(hwCfg);
      if (!kickRes.ok) {
        toast.error(
          'Cash drawer pulse failed',
          kickRes.error ?? 'Check the printer connection.',
        );
      }
    }

    clearCart();
    setIsPaymentOpen(false);
    setCashTenderedRupees('');
    onOfflineQueueChanged?.();
    onProductUpdated?.();
    void refreshCustomersAndHolds();
    toast.success(
      `Bill ${queued.provisionalRef} saved offline`,
      'Queued in IndexedDB — will auto-sync & assign GST invoice on reconnect.',
    );
    if (payload.managerOverridePin) {
      toast.info(
        'Manager override not stored',
        'Discounts above the counter limit need manager re-approval when this bill syncs.',
      );
    }
    if (keepScannerFocused) focusBarcodeInput();
    return true;
  };

  const submitDirectCheckout = async (method: 'CASH' | 'UPI') => {
    if (cart.length === 0 || checkoutInFlightRef.current) return;

    if (cashierSettings?.requireCashierPin && !activeCashier) {
      toast.error('Cashier PIN required', 'Unlock the terminal with your staff PIN before charging.');
      onRequestCashierUnlock?.();
      return;
    }

    if (
      showManagerOverrideField &&
      (!managerOverrideCashierId || !/^\d{4,8}$/.test(managerOverridePin.trim()))
    ) {
      toast.error(
        'Manager override required',
        `Discounts above ${(discountLimitBps / 100).toFixed(0)}% require a Shift Manager. Select the manager and enter their PIN.`,
      );
      return;
    }

    checkoutInFlightRef.current = true;
    setPaymentError(null);
    setIsSubmitting(true);
    const accountId = defaultAccountForMethod(financeAccounts, method);
    const directPayload: OfflineCheckoutPayload = {
      paymentMethod: method,
      documentType,
      autoRoundOff,
      clientIdempotencyKey: cartIdempotencyKey,
      customerId: selectedCustomerId || undefined,
      resumedHoldId: resumedHoldId || undefined,
      cashTenderedPaise: method === 'CASH' ? totalPaise : undefined,
      discountPaise: discountPaise > 0 ? discountPaise : undefined,
      taxPaise: manualTaxPaise > 0 ? manualTaxPaise : undefined,
      customerNotes: customerNotes.trim() || undefined,
      postToLedger: true,
      financeAccountId: accountId || undefined,
      managerOverrideCashierId: managerOverrideCashierId || undefined,
      managerOverridePin: managerOverridePin.trim() || undefined,
      items: buildCheckoutItems(cart),
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueCheckoutOfflineFromCart(directPayload, {
          paymentLabel: method,
          paidPaise: documentType === 'ESTIMATE' ? 0 : totalPaise,
          amountDuePaise: 0,
          cashTendered: method === 'CASH' ? totalPaise : undefined,
          openReceiptModal: true,
        });
        return;
      }

      const order = await checkoutOrder(business.id, directPayload);

      setLastCompletedOrder({
        id: order.id,
        orderNumber: order.invoiceNumber || order.orderNumber,
        totalPaise: order.totalPaise,
        savedToLedger: Boolean(order.financeTransactionId),
      });

      clearCart();
      setIsPaymentOpen(false);
      setCashTenderedRupees('');
      toast.success(
        `${method} bill ${order.invoiceNumber || order.orderNumber} charged`,
        order.financeTransactionId
          ? `${formatPaise(order.totalPaise)} saved to Finance ledger.`
          : `${formatPaise(order.totalPaise)} recorded.`,
      );
      onProductUpdated?.();
      void refreshOtcItems();
      void refreshQuickPickOrders();
      void refreshCustomersAndHolds();
      if (keepScannerFocused) focusBarcodeInput();
      void fetchReceipt(order.id)
        .then((receiptData) => setReceipt({ ...receiptData, propertyName }))
        .catch(() =>
          toast.error(
            'Order charged — receipt did not load',
            'Open it from Orders to print the receipt.',
          ),
        );
    } catch (err: unknown) {
      if (isNetworkSyncError(err)) {
        await queueCheckoutOfflineFromCart(directPayload, {
          paymentLabel: method,
          paidPaise: documentType === 'ESTIMATE' ? 0 : totalPaise,
          amountDuePaise: 0,
          cashTendered: method === 'CASH' ? totalPaise : undefined,
          openReceiptModal: true,
        });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Checkout failed';
      failedCartSnapshotRef.current = { sig: cartSignature() };
      if (/idempotency key/i.test(msg)) {
        failedCartSnapshotRef.current = null;
        setCartIdempotencyKey(newCartIdempotencyKey());
      }
      if (/manager|override/i.test(msg)) {
        setRequireOverrideFromServer(true);
      } else if (/cashier pin|expired/i.test(msg)) {
        onCashierSessionExpired?.();
        onRequestCashierUnlock?.();
      }
      toast.error('Checkout failed', msg);
    } finally {
      checkoutInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const quickCheckoutRef = useRef<(method: 'CASH' | 'UPI') => void>(() => {});
  const holdCartRef = useRef<() => void>(() => {});
  const clearCartRef = useRef<() => void>(() => {});
  const openPaymentModalRef = useRef<() => void>(() => {});
  useEffect(() => {
    let active = true;
    fetchPosCounterSettings(business.id)
      .then((res) => {
        if (!active) return;
        setCounterHotkeys({ ...DEFAULT_POS_HOTKEYS, ...res.hotkeys });
      })
      .catch(() => {
        // Keep default hotkeys when offline or unavailable.
      });
    return () => {
      active = false;
    };
  }, [business.id]);

  useEffect(() => {
    quickCheckoutRef.current = (method) => {
      void submitDirectCheckout(method);
    };
    holdCartRef.current = () => {
      void handleHoldCurrentCart();
    };
    clearCartRef.current = () => {
      clearCart();
    };
    openPaymentModalRef.current = () => {
      if (cart.length > 0) openPaymentModal();
    };
  });

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const onShortcut = (e: KeyboardEvent) => {
      const noBlockingModal =
        !isPaymentOpen &&
        !receipt &&
        !quickRegisterOpen &&
        !isCameraOpen &&
        !isManageOtcOpen &&
        !isHotkeysModalOpen;
      const isFnKey = /^F([1-9]|1[0-2])$/i.test(e.key);
      const typingInField = isEditableTarget(e.target);

      if (
        matchesPosHotkey(e, counterHotkeys.focusSearch) &&
        (!typingInField || isFnKey)
      ) {
        e.preventDefault();
        focusBarcodeInput(true);
        return;
      }
      if (
        matchesPosHotkey(e, counterHotkeys.showHelp) &&
        (!typingInField || isFnKey) &&
        !isPaymentOpen &&
        !receipt &&
        !quickRegisterOpen &&
        !isCameraOpen &&
        !isManageOtcOpen
      ) {
        e.preventDefault();
        setIsHotkeysModalOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape' && noBlockingModal) {
        setIsOtcDropdownOpen(false);
        setHighlightedOtcIndex(-1);
        focusBarcodeInput();
        return;
      }
      if (!noBlockingModal || (typingInField && !isFnKey)) return;

      if (matchesPosHotkey(e, counterHotkeys.holdOrder)) {
        e.preventDefault();
        holdCartRef.current();
        return;
      }
      if (matchesPosHotkey(e, counterHotkeys.clearCart)) {
        e.preventDefault();
        clearCartRef.current();
        return;
      }
      if (matchesPosHotkey(e, counterHotkeys.checkout)) {
        e.preventDefault();
        openPaymentModalRef.current();
        return;
      }
      const boundKeys = Object.values(counterHotkeys).map((k) =>
        k.trim().toLowerCase(),
      );
      if (e.key === 'F9' && !boundKeys.includes('f9')) {
        e.preventDefault();
        quickCheckoutRef.current('CASH');
        return;
      }
      if (e.key === 'F10' && !boundKeys.includes('f10')) {
        e.preventDefault();
        quickCheckoutRef.current('UPI');
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => {
      window.removeEventListener('keydown', onShortcut);
      if (autoScanTimerRef.current !== null) {
        clearTimeout(autoScanTimerRef.current);
      }
    };
  }, [
    counterHotkeys,
    isCameraOpen,
    isHotkeysModalOpen,
    isManageOtcOpen,
    isPaymentOpen,
    quickRegisterOpen,
    receipt,
  ]);

  const submitCheckout = async () => {
    if (cart.length === 0 || checkoutInFlightRef.current) return;

    if (cashierSettings?.requireCashierPin && !activeCashier) {
      setPaymentError('Cashier PIN unlock is required before completing this sale.');
      onRequestCashierUnlock?.();
      return;
    }

    if (
      showManagerOverrideField &&
      (!managerOverrideCashierId || !/^\d{4,8}$/.test(managerOverridePin.trim()))
    ) {
      setPaymentError(
        `Select the approving Shift Manager and enter their 4–8 digit PIN for discounts above ${(discountLimitBps / 100).toFixed(0)}%.`,
      );
      return;
    }

    setPaymentError(null);

    let paymentsPayload:
      | Array<{
          paymentMethod: SplitTenderMethod;
          amountPaise: number;
          tenderedPaise?: number;
          paymentState?: 'PENDING' | 'CAPTURED';
          externalReference?: string;
        }>
      | undefined;

    if (isSplitMode) {
      const built = buildSplitPaymentsPayload(splitLegs, totalPaise);
      if (!built.ok) {
        setPaymentError(built.error);
        return;
      }
      paymentsPayload = built.payments;
    } else if (paymentMethod === 'CASH' && cashTenderedPaise < totalPaise) {
      setPaymentError('Cash tendered must be at least the total bill amount.');
      return;
    } else if (
      (paymentMethod === 'UPI' || paymentMethod === 'CARD') &&
      (singleMarkPending || singleExtRef.trim())
    ) {
      paymentsPayload = [
        {
          paymentMethod,
          amountPaise: totalPaise,
          paymentState: singleMarkPending ? 'PENDING' : 'CAPTURED',
          ...(singleExtRef.trim() ? { externalReference: singleExtRef.trim() } : {}),
        },
      ];
    }

    checkoutInFlightRef.current = true;
    setIsSubmitting(true);
    const checkoutPayload: OfflineCheckoutPayload = {
      paymentMethod: isSplitMode ? 'SPLIT' : paymentMethod,
      payments: paymentsPayload,
      documentType,
      autoRoundOff,
      clientIdempotencyKey: cartIdempotencyKey,
      customerId: selectedCustomerId || undefined,
      resumedHoldId: resumedHoldId || undefined,
      cashTenderedPaise:
        !isSplitMode && paymentMethod === 'CASH'
          ? cashTenderedPaise
          : undefined,
      discountPaise: discountPaise > 0 ? discountPaise : undefined,
      taxPaise: manualTaxPaise > 0 ? manualTaxPaise : undefined,
      customerNotes: customerNotes.trim() || undefined,
      postToLedger:
        !isSplitMode && paymentMethod === 'CREDIT' ? false : postToLedger,
      financeAccountId:
        postToLedger && selectedAccountId ? selectedAccountId : undefined,
      managerOverrideCashierId: managerOverrideCashierId || undefined,
      managerOverridePin: managerOverridePin.trim() || undefined,
      items: buildCheckoutItems(cart),
    };

    const computedPaidPaise =
      documentType === 'ESTIMATE'
        ? 0
        : paymentsPayload
          ? paymentsPayload
              .filter(
                (p) =>
                  p.paymentMethod !== 'CREDIT' &&
                  p.paymentState !== 'PENDING',
              )
              .reduce((sum, p) => sum + p.amountPaise, 0)
          : paymentMethod === 'CREDIT'
            ? 0
            : totalPaise;
    const computedDuePaise =
      documentType === 'ESTIMATE'
        ? 0
        : Math.max(0, totalPaise - computedPaidPaise);
    const labelSummary = isSplitMode
      ? 'SPLIT'
      : paymentMethod;
    const splitCashLeg = paymentsPayload?.find(
      (p) => p.paymentMethod === 'CASH' && p.paymentState !== 'PENDING',
    );
    const offlineCashTendered = isSplitMode
      ? splitCashLeg?.tenderedPaise
      : paymentMethod === 'CASH'
        ? cashTenderedPaise
        : undefined;
    const offlineCashChange =
      splitCashLeg && splitCashLeg.tenderedPaise !== undefined
        ? Math.max(0, splitCashLeg.tenderedPaise - splitCashLeg.amountPaise)
        : undefined;

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueCheckoutOfflineFromCart(checkoutPayload, {
          paymentLabel: labelSummary,
          paidPaise: computedPaidPaise,
          amountDuePaise: computedDuePaise,
          cashTendered: offlineCashTendered,
          changeReturnedPaise: offlineCashChange,
          openReceiptModal: true,
        });
        return;
      }

      const order = await checkoutOrder(business.id, checkoutPayload);

      setLastCompletedOrder({
        id: order.id,
        orderNumber: order.invoiceNumber || order.orderNumber,
        totalPaise: order.totalPaise,
        savedToLedger: Boolean(order.financeTransactionId),
      });

      // Receipt fetch failure must not misreport a completed checkout.
      let receiptLoadFailed = false;
      try {
        const receiptData = await fetchReceipt(order.id);
        setReceipt({ ...receiptData, propertyName });
      } catch {
        receiptLoadFailed = true;
      }

      // Single drawer-kick owner: checkout completion for captured cash.
      // The hardware pulse runs first; its actual outcome is then audited.
      let drawerFailure: string | null = null;
      const paidCashLeg =
        order.paymentMethod === 'CASH' ||
        Boolean(
          order.payments?.some(
            (p) =>
              p.paymentMethod === 'CASH' && p.paymentState === 'CAPTURED',
          ),
        );
      if (paidCashLeg) {
        const hwCfg = loadPrinterConfig();
        if (hwCfg.transport !== 'browser' && hwCfg.autoKickOnCash) {
          const kickRes = await triggerHardwareDrawerKick(hwCfg);
          await kickPosCashDrawer(business.id, {
            reason: `Cash sale ${order.invoiceNumber || order.orderNumber}`,
            transport: hwCfg.transport,
            outcome: kickRes.ok ? 'SUCCEEDED' : 'FAILED',
          }).catch(() => {
            drawerFailure = 'Drawer pulse sent but the audit record failed.';
          });
          if (!kickRes.ok) {
            drawerFailure = `Cash drawer pulse failed: ${
              kickRes.error ?? 'check the printer connection'
            } (attempt audited).`;
          }
        }
      }

      clearCart();
      setIsPaymentOpen(false);
      setCashTenderedRupees('');
      toast.success(
        `Bill ${order.invoiceNumber || order.orderNumber} charged`,
        order.amountDuePaise && order.amountDuePaise > 0
          ? `Paid ${formatPaise(order.paidPaise ?? 0)} · Due ${formatPaise(order.amountDuePaise)}`
          : order.financeTransactionId
            ? `${formatPaise(order.totalPaise)} saved to Finance ledger.`
            : `${formatPaise(order.totalPaise)} recorded.`,
      );
      if (receiptLoadFailed) {
        toast.error(
          'Order charged — receipt did not load',
          'Open it from Orders to print the receipt.',
        );
      }
      if (drawerFailure) {
        toast.error('Cash drawer', drawerFailure);
      }
      onProductUpdated?.();
      void refreshOtcItems();
      void refreshQuickPickOrders();
      void refreshCustomersAndHolds();
    } catch (err: unknown) {
      if (isNetworkSyncError(err)) {
        await queueCheckoutOfflineFromCart(checkoutPayload, {
          paymentLabel: labelSummary,
          paidPaise: computedPaidPaise,
          amountDuePaise: computedDuePaise,
          cashTendered: offlineCashTendered,
          changeReturnedPaise: offlineCashChange,
          openReceiptModal: true,
        });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Checkout failed';
      failedCartSnapshotRef.current = { sig: cartSignature() };
      if (/idempotency key/i.test(msg)) {
        failedCartSnapshotRef.current = null;
        setCartIdempotencyKey(newCartIdempotencyKey());
      }
      if (/manager|override/i.test(msg)) {
        setRequireOverrideFromServer(true);
      } else if (/cashier pin|expired/i.test(msg)) {
        onCashierSessionExpired?.();
        onRequestCashierUnlock?.();
      }
      setPaymentError(msg);
      toast.error('Checkout failed', msg);
    } finally {
      checkoutInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleOpenLastReceipt = async () => {
    if (!lastCompletedOrder) return;
    try {
      const receiptData = await fetchReceipt(lastCompletedOrder.id);
      setReceipt({ ...receiptData, propertyName });
    } catch (err: unknown) {
      toast.error(
        'Unable to load receipt',
        err instanceof Error ? err.message : 'Request failed.',
      );
    }
  };

  const setExactCash = () => {
    setPaymentError(null);
    setCashTenderedRupees((totalPaise / 100).toFixed(2));
  };

  const addCashAmount = (amount: number) => {
    setPaymentError(null);
    const currentPaise = rupeesToPaiseExact(cashTenderedRupees || '0');
    const safeCurrent = Number.isNaN(currentPaise) ? 0 : currentPaise;
    setCashTenderedRupees(((safeCurrent + amount * 100) / 100).toFixed(2));
  };

  const renderInventoryQuickPickButton = (
    key: string,
    product: Product,
    soldPrefix?: string,
  ) => {
    const isOut = product.currentStock <= 0;
    const inCart = cartQtyById.get(product.id) ?? 0;
    return (
      <button
        key={key}
        type="button"
        disabled={isOut}
        onClick={() => addInventoryToCart(product, 1)}
        className={`min-h-10 px-2.5 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
          isOut
            ? 'border-zinc-800/60 bg-zinc-950/50 text-zinc-500 cursor-not-allowed'
            : 'border-zinc-800 bg-zinc-950/70 hover:border-emerald-500/40 hover:bg-zinc-900 cursor-pointer'
        }`}
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold text-zinc-100 truncate">
            {product.name}
          </div>
          <div className="text-[11px] text-zinc-400 tabular-nums">
            {soldPrefix ?? ''}
            {isOut ? (soldPrefix ? 'Out' : 'Out of stock') : `${product.currentStock} left`}
            {inCart > 0 ? ` · In bill (${inCart})` : ''}
          </div>
        </div>
        <span className="text-xs font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
          {formatPaise(product.sellingPricePaise)}
        </span>
      </button>
    );
  };

  return (
    <div className={`space-y-4 ${cart.length > 0 ? 'pb-20 lg:pb-0' : ''}`}>
      <PrintableReceiptModal
        receipt={receipt}
        businessId={business.id}
        propertyName={propertyName}
        onClose={() => setReceipt(null)}
      />

      <PosHotkeysModal
        open={isHotkeysModalOpen}
        onClose={() => setIsHotkeysModalOpen(false)}
        hotkeys={counterHotkeys}
      />

      <CameraBarcodeModal
        open={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onDetected={(code) => void handleBarcodeScanned(code)}
        mode="continuous"
        title={`Scan items for ${business.name}`}
        description="Point your phone or webcam at each barcode to add items straight into the bill."
        lastScannedLabel={lastCameraItemLabel}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start print:hidden">
        {/* Left: Barcode, Quick OTC Entry, Search-only Matches */}
        <div className="lg:col-span-6 space-y-4">
          <Card padding="sm" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                <Barcode className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Scan items to add them to the bill</span>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsHotkeysModalOpen(true)}
                  aria-label="Show keyboard shortcuts"
                  title={`Keyboard shortcuts (${counterHotkeys.showHelp})`}
                  className="gap-1 px-2 text-[11px]"
                >
                  <Keyboard className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                  <span className="hidden sm:inline">{counterHotkeys.showHelp}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsScannerSettingsOpen((v) => !v)}
                  aria-expanded={isScannerSettingsOpen}
                  className="gap-1.5 px-2 text-[11px]"
                >
                  <Settings2 className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                  <span>Scanner settings</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${isScannerSettingsOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </Button>
              </div>
            </div>

            {isScannerSettingsOpen && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={keepScannerFocused}
                  onClick={() => {
                    setKeepScannerFocused((v) => {
                      const next = !v;
                      if (next) focusBarcodeInput();
                      return next;
                    });
                  }}
                  title={
                    keepScannerFocused
                      ? 'Barcode input auto-focuses after actions'
                      : 'Free cursor focus mode'
                  }
                  className={`gap-1 px-2 text-[11px] ${
                    keepScannerFocused
                      ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : ''
                  }`}
                >
                  {keepScannerFocused ? (
                    <Lock className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Unlock className="h-3 w-3 text-zinc-500" aria-hidden="true" />
                  )}
                  <span>{keepScannerFocused ? 'Auto-focus on' : 'Free focus'}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={soundEnabled}
                  onClick={() => setSoundEnabled((v) => !v)}
                  title={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
                  className="gap-1 px-2 text-[11px]"
                >
                  {soundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                  )}
                  <span>{soundEnabled ? 'Beep on' : 'Muted'}</span>
                </Button>
                <Badge variant="success">
                  USB / IR Ready ({counterHotkeys.focusSearch})
                </Badge>
                <span className="ml-auto text-[11px] text-zinc-500">
                  {counterHotkeys.focusSearch} Scan · {counterHotkeys.holdOrder} Hold ·{' '}
                  {counterHotkeys.checkout} Pay · {counterHotkeys.clearCart} Clear ·{' '}
                  {counterHotkeys.showHelp} Help
                </span>
              </div>
            )}

            <div className="space-y-2.5">
              <form
                onSubmit={handleManualBarcodeSubmit}
                className="flex flex-wrap gap-2 min-w-0"
              >
                <Input
                  ref={barcodeInputRef}
                  type="text"
                  aria-label="Scan or enter barcode"
                  placeholder="Scan or type barcode (auto-selects)..."
                  value={manualBarcodeInput}
                  onChange={(e) => handleBarcodeInputChange(e.target.value)}
                  className="min-w-0 basis-full font-mono text-xs min-h-10 sm:min-w-[140px] sm:flex-1"
                />
                <div className="flex items-center gap-1 shrink-0" title="Quantity to add on next scan">
                  <span className="text-[11px] font-medium text-zinc-400">Qty</span>
                  <Input
                    type="number"
                    min={1}
                    aria-label="Quantity for next barcode scan"
                    value={scanQty}
                    onChange={(e) => setScanQty(e.target.value)}
                    className="!w-16 text-center font-mono text-xs min-h-10 px-2 tabular-nums"
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm" className="shrink-0">
                  Add
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setLastCameraItemLabel(null);
                    setIsCameraOpen(true);
                  }}
                  className="shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Camera</span>
                </Button>
              </form>

              <div className="relative min-w-0">
                <Search
                  className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Search products"
                  placeholder="Search catalog by name or SKU..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 text-xs min-h-10"
                />
              </div>
            </div>

            {unmatchedBarcode && !isAdvancedOpen && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-amber-300">
                <Badge variant="warning" className="font-mono">
                  Unmatched scan: {unmatchedBarcode}
                </Badge>
                <span>Open More options to bill it as a custom item.</span>
              </div>
            )}

            {/* Advanced: quick over-the-counter / custom non-barcoded item entry */}
            <div className="pt-2.5 border-t border-zinc-800/80">
              <button
                type="button"
                onClick={() => setIsAdvancedOpen((v) => !v)}
                aria-expanded={isAdvancedOpen}
                className="inline-flex items-center gap-1.5 min-h-9 text-xs font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>More options — custom item &amp; saved list</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${isAdvancedOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {isAdvancedOpen && (
                <form
                  onSubmit={(e) => void handleAddOtcItem(e)}
                  className="pt-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
                      <Tag className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      <span>
                        Over-the-counter item (pick from saved list or type custom)
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      {unmatchedBarcode && (
                        <Badge variant="warning" className="font-mono">
                          Unmatched scan: {unmatchedBarcode}
                        </Badge>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setOtcManageError(null);
                          setIsManageOtcOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-zinc-900 text-[11px] font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer"
                      >
                        <Settings2 className="w-3 h-3 text-amber-400" aria-hidden="true" />
                        <span>Saved OTC ({otcItems.length})</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-2">
                    <div ref={otcContainerRef} className="relative col-span-12 sm:col-span-5">
                      <div className="relative">
                        <Input
                          type="text"
                          role="combobox"
                          aria-expanded={isOtcDropdownOpen}
                          aria-autocomplete="list"
                          aria-label="Over-the-counter item name"
                          placeholder={
                            otcItems.length > 0
                              ? `Select or type OTC item (${otcItems.length} saved)...`
                              : 'Item name (e.g. Filter Coffee, Loose Snacks)'
                          }
                          value={otcName}
                          onFocus={() => setIsOtcDropdownOpen(true)}
                          onChange={(e) => {
                            setOtcName(e.target.value);
                            setSelectedVariableOtc(null);
                            setIsOtcDropdownOpen(true);
                            setHighlightedOtcIndex(-1);
                          }}
                          onKeyDown={(e) => {
                            if (!isOtcDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                              setIsOtcDropdownOpen(true);
                              setHighlightedOtcIndex(0);
                              return;
                            }
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              if (filteredOtcItems.length === 0) return;
                              setHighlightedOtcIndex((prev) =>
                                prev + 1 >= filteredOtcItems.length ? 0 : prev + 1,
                              );
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              if (filteredOtcItems.length === 0) return;
                              setHighlightedOtcIndex((prev) =>
                                prev <= 0 ? filteredOtcItems.length - 1 : prev - 1,
                              );
                            } else if (
                              e.key === 'Enter' &&
                              isOtcDropdownOpen &&
                              highlightedOtcIndex >= 0 &&
                              highlightedOtcIndex < filteredOtcItems.length
                            ) {
                              e.preventDefault();
                              handleSelectSavedOtc(filteredOtcItems[highlightedOtcIndex]);
                            } else if (e.key === 'Escape' && isOtcDropdownOpen) {
                              e.stopPropagation();
                              setIsOtcDropdownOpen(false);
                              setHighlightedOtcIndex(-1);
                            }
                          }}
                          className="text-xs min-h-9 pr-8"
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label="Toggle saved OTC items dropdown"
                          onClick={() => setIsOtcDropdownOpen((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                        >
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${
                              isOtcDropdownOpen ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>

                      {isOtcDropdownOpen && (
                        <div
                          role="listbox"
                          aria-label="Saved over-the-counter items"
                          className="absolute left-0 right-0 mt-1 z-30 max-h-60 overflow-y-auto rounded-xl border border-zinc-700/80 bg-zinc-950 shadow-xl py-1"
                        >
                          {filteredOtcItems.length === 0 ? (
                            <div className="px-3 py-2 text-[11px] text-zinc-400 flex items-center justify-between gap-2">
                              <span>
                                {otcItems.length === 0
                                  ? 'No saved OTC items yet. Check "Save to quick list" to add one.'
                                  : `No saved match for "${otcName.trim()}"`}
                              </span>
                            </div>
                          ) : (
                            filteredOtcItems.map((item, idx) => {
                              const highlighted = idx === highlightedOtcIndex;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  role="option"
                                  aria-selected={highlighted}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectSavedOtc(item);
                                  }}
                                  onMouseEnter={() => setHighlightedOtcIndex(idx)}
                                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                    highlighted
                                      ? 'bg-emerald-500/15 text-emerald-200'
                                      : 'text-zinc-200 hover:bg-zinc-900'
                                  }`}
                                >
                                  <div className="min-w-0 flex items-center gap-2">
                                    <span className="font-medium truncate">{item.name}</span>
                                    {item.category && item.category !== 'General' && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                                        {item.category}
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
                                    {item.defaultPricePaise > 0
                                      ? formatPaise(item.defaultPricePaise)
                                      : 'Custom ₹'}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                    <div className="col-span-5 sm:col-span-3">
                      <Input
                        ref={otcPriceInputRef}
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label="Over-the-counter price in rupees"
                        placeholder="Price ₹"
                        value={otcPriceRupees}
                        onChange={(e) => setOtcPriceRupees(e.target.value)}
                        className="text-xs font-mono min-h-9"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <Input
                        type="number"
                        min="1"
                        aria-label="Over-the-counter quantity"
                        placeholder="Qty"
                        value={otcQty}
                        onChange={(e) => setOtcQty(e.target.value)}
                        className="text-xs font-mono min-h-9"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Button type="submit" variant="secondary" size="sm" className="w-full min-h-9">
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add</span>
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-zinc-200">
                      <input
                        type="checkbox"
                        checked={saveOtcForFuture}
                        onChange={(e) => setSaveOtcForFuture(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
                      />
                      <span>Save this item to quick dropdown for future bills</span>
                    </label>
                  </div>
                </form>
              )}
            </div>
          </Card>

          {hasSearchQuery && (
            <Card padding="sm" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p aria-live="polite" className="min-w-0 break-words text-xs font-medium text-zinc-300">
                  {filteredProducts.length === 0
                    ? `No catalog matches for "${trimmedSearchQuery}"`
                    : `${filteredProducts.length} ${filteredProducts.length === 1 ? 'match' : 'matches'} for "${trimmedSearchQuery}"`}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSearchQuery('')}
                  className="shrink-0 text-xs"
                >
                  Clear
                </Button>
              </div>

              {filteredProducts.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="No matching products"
                  description="Try a different product name, SKU, or barcode, or use More options for a custom item."
                />
              ) : (
                <ul className="divide-y divide-zinc-800/70 max-h-80 overflow-y-auto pr-1">
                  {filteredProducts.map((p) => {
                    const isOutOfStock = p.currentStock <= 0;
                    const isLow = !isOutOfStock && p.currentStock <= p.lowStockThreshold;
                    const inCartQty = cartQtyById.get(p.id) ?? 0;

                    return (
                      <li
                        key={p.id}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-sm text-zinc-100 truncate">
                              {p.name}
                            </span>
                            {isLow && (
                              <Badge
                                variant="warning"
                                title={`Low stock: at or below ${p.lowStockThreshold} ${p.unit}`}
                              >
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                <span>Low</span>
                              </Badge>
                            )}
                            <Badge
                              variant={
                                isOutOfStock ? 'danger' : isLow ? 'warning' : 'neutral'
                              }
                            >
                              <span className="tabular-nums">
                                {isOutOfStock ? 'Out' : `${p.currentStock} left`}
                              </span>
                            </Badge>
                            {inCartQty > 0 && (
                              <span className="text-[11px] font-semibold text-emerald-400 tabular-nums">
                                In bill ({inCartQty})
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                            <span>{p.category}</span>
                            {p.barcode && <span className="font-mono">{p.barcode}</span>}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-sm font-bold text-zinc-100 tabular-nums">
                            {formatPaise(p.sellingPricePaise)}
                          </span>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={isOutOfStock}
                            onClick={() => addInventoryToCart(p, 1)}
                            className="min-h-9"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{isOutOfStock ? 'Out' : 'Add'}</span>
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}

          {!hasSearchQuery && hasQuickPicks && (
            <div className="hidden lg:landscape:block space-y-3">
              {(quickPicks.mostBoughtInventory.length > 0 ||
                quickPicks.recentInventory.length > 0) && (
                <Card padding="sm" className="space-y-3">
                  {quickPicks.mostBoughtInventory.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                        <Flame className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                        <span>Most bought inventory</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {quickPicks.mostBoughtInventory.map(({ product, totalQuantity }) =>
                          renderInventoryQuickPickButton(
                            `most:${product.id}`,
                            product,
                            `${totalQuantity} sold · `,
                          ),
                        )}
                      </div>
                    </div>
                  )}

                  {quickPicks.recentInventory.length > 0 && (
                    <div
                      className={`space-y-2 ${
                        quickPicks.mostBoughtInventory.length > 0
                          ? 'pt-2.5 border-t border-zinc-800/80'
                          : ''
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                        <Clock className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                        <span>Recently bought inventory</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {quickPicks.recentInventory.map((product) =>
                          renderInventoryQuickPickButton(`recent:${product.id}`, product),
                        )}
                      </div>
                    </div>
                  )}
                </Card>
              )}

              {quickPicks.recentOtc.length > 0 && (
                <Card padding="sm" className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                    <Tag className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    <span>Recently bought OTC</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {quickPicks.recentOtc.map((otc) => (
                      <button
                        key={otc.key}
                        type="button"
                        onClick={() => {
                          addOtcLineToCart(otc.name, otc.unitPricePaise, 1, null, {
                            otcItemId: otc.otcItemId,
                            gstRateBps: otc.gstRateBps,
                            taxInclusive: otc.taxInclusive,
                          });
                          toast.success(`Added ${otc.name}`, formatPaise(otc.unitPricePaise));
                          if (keepScannerFocused) focusBarcodeInput();
                        }}
                        className="min-h-10 px-2.5 py-2 rounded-xl border border-zinc-800 bg-zinc-950/70 hover:border-amber-500/40 hover:bg-zinc-900 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="text-xs font-semibold text-zinc-100 truncate">
                          {otc.name}
                        </span>
                        <span className="text-xs font-mono font-semibold text-amber-300 tabular-nums shrink-0">
                          {formatPaise(otc.unitPricePaise)}
                        </span>
                      </button>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          )}
        </div>

        {/* Right: Sticky Cart / Bill Summary */}
        <Card
          padding="md"
          className="lg:col-span-6 lg:sticky lg:top-20 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-zinc-100">Current bill</h2>
                <p className="truncate text-xs text-zinc-400">{business.name}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                {heldOrders.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setIsHeldDrawerOpen(true)}
                    title="Resume parked / held bills"
                  >
                    <Play className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    <span>Held ({heldOrders.length})</span>
                  </Button>
                )}
                {cart.length > 0 && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={holdingBill}
                      onClick={() => void handleHoldCurrentCart()}
                      title="Park this bill and start a fresh counter cart"
                    >
                      <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Hold</span>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={clearCart}>
                      Clear
                    </Button>
                  </>
                )}
              </div>
            </div>

            {lastCompletedOrder && cart.length === 0 && (
              <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{lastCompletedOrder.orderNumber}</span>
                  </div>
                  <div className="text-zinc-300 tabular-nums mt-0.5">
                    {formatPaise(lastCompletedOrder.totalPaise)}
                    {lastCompletedOrder.savedToLedger ? ' · Saved to ledger' : ''}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleOpenLastReceipt}
                  className="shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Print</span>
                </Button>
              </div>
            )}

            {cart.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <div className="mx-auto w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 flex items-center justify-center">
                  <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium text-zinc-300">Bill is empty</p>
                <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                  Scan a barcode, search catalog by name or SKU, or enter an over-the-counter item.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/70 max-h-[320px] overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div
                    key={item.key}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="min-w-0 flex-1 font-semibold text-zinc-100 truncate">{item.name}</p>
                        {item.itemType === 'custom_otc' && (
                          <Badge variant="warning">OTC</Badge>
                        )}
                      </div>
                      <p className="text-zinc-400 font-mono tabular-nums mt-0.5">
                        {formatPaise(item.unitPricePaise)} each
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:shrink-0">
                      <div className="flex items-center gap-1 shrink-0">
                        <IconButton
                          aria-label={`Decrease quantity for ${item.name}`}
                          variant="secondary"
                          onClick={() => updateQuantity(item.key, -1)}
                        >
                          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                        </IconButton>
                        <CartQtyInput
                          name={item.name}
                          quantity={item.quantity}
                          onCommit={(parsed) => setExactQuantity(item.key, parsed)}
                        />
                        <IconButton
                          aria-label={`Increase quantity for ${item.name}`}
                          variant="secondary"
                          disabled={
                            item.itemType === 'inventory' &&
                            Boolean(item.product) &&
                            item.quantity >= item.product!.currentStock
                          }
                          onClick={() => updateQuantity(item.key, 1)}
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </IconButton>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="w-16 text-right font-semibold text-zinc-100 tabular-nums shrink-0">
                          {formatPaise(item.unitPricePaise * item.quantity)}
                        </div>

                        <IconButton
                          aria-label={`Remove ${item.name} from bill`}
                          variant="danger"
                          onClick={() => removeFromCart(item.key)}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </IconButton>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-zinc-800 space-y-3">
            {cart.length > 0 && (
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Field label="Customer (Credit / Adv)">
                    <Select
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="text-xs min-h-9"
                    >
                      <option value="">Walk-in Customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.advanceBalancePaise > 0
                            ? ` (Adv ${formatPaise(c.advanceBalancePaise)})`
                            : c.outstandingCreditPaise > 0
                              ? ` (Due ${formatPaise(c.outstandingCreditPaise)})`
                              : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Document Type">
                    <Select
                      value={documentType}
                      onChange={(e) =>
                        setDocumentType(e.target.value as OrderDocumentType)
                      }
                      className="text-xs min-h-9"
                    >
                      <option value="TAX_INVOICE">Tax Invoice (GST)</option>
                      <option value="ESTIMATE">Estimate / Non-Tax</option>
                    </Select>
                  </Field>
                </div>

                {selectedCustomer &&
                  (selectedCustomer.advanceBalancePaise > 0 ||
                    selectedCustomer.outstandingCreditPaise > 0) && (
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {selectedCustomer.advanceBalancePaise > 0 && (
                        <Badge variant="success">
                          Adv available: {formatPaise(selectedCustomer.advanceBalancePaise)}
                        </Badge>
                      )}
                      {selectedCustomer.outstandingCreditPaise > 0 && (
                        <Badge variant="warning">
                          Open Credit: {formatPaise(selectedCustomer.outstandingCreditPaise)}
                        </Badge>
                      )}
                    </div>
                  )}

                <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoRoundOff}
                    onChange={(e) => setAutoRoundOff(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                  />
                  <span>Auto round-off to nearest ₹1</span>
                </label>
              </div>
            )}

            {cart.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <Field label="Discount (₹)">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={discountRupees}
                    onChange={(e) => setDiscountRupees(e.target.value)}
                    className="text-xs font-mono min-h-11 sm:min-h-8"
                  />
                </Field>
                <Field label="Tax / GST (₹)">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={taxRupees}
                    onChange={(e) => setTaxRupees(e.target.value)}
                    className="text-xs font-mono min-h-11 sm:min-h-8"
                  />
                </Field>
              </div>
            )}

            {showManagerOverrideField && cart.length > 0 && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>
                    Manager Override (discount exceeds {(discountLimitBps / 100).toFixed(0)}%)
                  </span>
                </div>
                <Select
                  value={managerOverrideCashierId}
                  onChange={(e) => setManagerOverrideCashierId(e.target.value)}
                  className="text-xs min-h-9"
                  aria-label="Approving Shift Manager"
                >
                  <option value="">Select Shift Manager</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </Select>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={managerOverridePin}
                  onChange={(e) =>
                    setManagerOverridePin(e.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder="Enter 4–8 digit Manager PIN"
                  className="text-xs font-mono tabular-nums min-h-9"
                />
              </div>
            )}

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-400">
                <span>Items ({totalItemCount})</span>
                <span className="text-zinc-200 font-medium tabular-nums">
                  {formatPaise(subtotalPaise)}
                </span>
              </div>
              {discountPaise > 0 && (
                <div className="flex justify-between text-zinc-400">
                  <span>Discount</span>
                  <span className="text-amber-300 tabular-nums">
                    -{formatPaise(discountPaise)}
                  </span>
                </div>
              )}
              {taxPaise > 0 && (
                <div className="flex justify-between text-zinc-400">
                  <span>Tax / GST (added)</span>
                  <span className="text-zinc-200 tabular-nums">
                    +{formatPaise(taxPaise)}
                  </span>
                </div>
              )}
              {includedGstPaise > 0 && (
                <div className="flex justify-between text-zinc-400">
                  <span>Incl. GST (in MRP/rate)</span>
                  <span className="text-zinc-300 tabular-nums">
                    {formatPaise(includedGstPaise)}
                  </span>
                </div>
              )}
              {roundOffPaise !== 0 && (
                <div className="flex justify-between text-zinc-400">
                  <span>Round-off</span>
                  <span className="text-zinc-300 tabular-nums">
                    {roundOffPaise > 0 ? '+' : ''}
                    {formatPaise(roundOffPaise)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-baseline text-sm font-semibold text-zinc-100 pt-1">
                <span>Total payable</span>
                <span className="text-lg font-bold text-emerald-400 tabular-nums">
                  {formatPaise(totalPaise)}
                </span>
              </div>
            </div>

            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-3 py-4 text-center">
                <p className="text-xs font-medium text-zinc-300">No payment needed yet</p>
                <p className="mt-1 text-[11px] text-zinc-400">
                  Add items to the bill, then choose Cash, UPI, or Card.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-300">Choose payment</span>
                  <span className="text-xs font-semibold text-emerald-400 tabular-nums">
                    {formatPaise(totalPaise)}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    loading={isSubmitting}
                    onClick={() => void submitDirectCheckout('CASH')}
                    className="w-full min-h-11"
                    title="Instant Cash checkout (F9) — saves to ledger and opens the bill preview"
                  >
                    <Banknote className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Cash</span>
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    loading={isSubmitting}
                    onClick={() => void submitDirectCheckout('UPI')}
                    className="w-full min-h-11 bg-sky-600 hover:bg-sky-500 border-sky-500/40"
                    title="Instant UPI checkout (F10) — saves to ledger and opens the bill preview"
                  >
                    <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>UPI</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    disabled={isSubmitting}
                    onClick={openPaymentModal}
                    className="w-full min-h-11"
                    title="Card, credit, change calculation, and receipt printing"
                  >
                    <CreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Card</span>
                  </Button>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Card also covers credit and printing. Change is calculated for cash only.
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Mobile Bottom Checkout Bar */}
      {cart.length > 0 && (
        <div
          className={`lg:hidden fixed inset-x-0 z-30 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur-md px-3 py-2 flex items-center justify-between gap-2 print:hidden ${
            standaloneCheckout
              ? 'bottom-0 pb-[calc(0.5rem+env(safe-area-inset-bottom))]'
              : 'bottom-[calc(3.0625rem+env(safe-area-inset-bottom))]'
          }`}
        >
          <div className="min-w-0">
            <p className="text-[11px] text-zinc-400 tabular-nums">
              {totalItemCount} {totalItemCount === 1 ? 'item' : 'items'}
            </p>
            <p className="text-sm font-bold text-emerald-400 tabular-nums truncate">
              {formatPaise(totalPaise)}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isSubmitting}
              onClick={() => void submitDirectCheckout('CASH')}
            >
              <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cash</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isSubmitting}
              onClick={() => void submitDirectCheckout('UPI')}
              className="bg-sky-600 hover:bg-sky-500 border-sky-500/40"
            >
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              <span>UPI</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSubmitting}
              onClick={openPaymentModal}
            >
              <span>More</span>
            </Button>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      <Modal
        open={isPaymentOpen}
        onClose={() => setIsPaymentOpen(false)}
        title="Settle payment"
        description={business.name}
        size="md"
        footer={
          <div className="w-full flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2">
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => setIsPaymentOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={isSubmitting}
                onClick={() => void submitCheckout()}
                className="text-zinc-400 hover:text-zinc-100"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Complete sale &amp; print</span>
              </Button>
            </div>
            <Button
              type="submit"
              form="pos-payment-form"
              variant="primary"
              size="md"
              loading={isSubmitting}
              className="w-full sm:w-auto"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Complete sale</span>
            </Button>
          </div>
        }
      >
        <form
          id="pos-payment-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submitCheckout();
          }}
          className="space-y-4"
        >
          {paymentError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{paymentError}</span>
            </div>
          )}

          <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-center space-y-1">
            <span className="text-xs text-zinc-400">Total due</span>
            <div className="text-3xl font-bold text-emerald-400 tabular-nums">
              {formatPaise(totalPaise)}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-medium text-zinc-300">
                {isSplitMode ? 'Split tender legs' : 'Payment method'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsSplitMode((v) => !v);
                  setPaymentError(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  isSplitMode
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Split className="w-3 h-3" aria-hidden="true" />
                <span>{isSplitMode ? 'Using Split Tenders' : '+ Split Payment'}</span>
              </button>
            </div>

            {!isSplitMode ? (
              <>
                <div className="grid grid-cols-4 gap-2">
                  {(['CASH', 'UPI', 'CARD', 'CREDIT'] as PaymentMethod[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={paymentMethod === mode}
                      onClick={() => selectPaymentMode(mode)}
                      className={`min-h-10 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        paymentMethod === mode
                          ? 'bg-emerald-600 text-white border-emerald-500/40'
                          : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
                {(paymentMethod === 'UPI' || paymentMethod === 'CARD') && (
                  <div className="mt-2 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2 text-xs">
                    <Field label="Transaction / UTR Reference (optional)">
                      <Input
                        value={singleExtRef}
                        onChange={(e) => setSingleExtRef(e.target.value)}
                        placeholder="UPI ref or card RRN"
                      />
                    </Field>
                    <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={singleMarkPending}
                        onChange={(e) => setSingleMarkPending(e.target.checked)}
                        className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                      />
                      <span>
                        Mark as PENDING (awaiting confirmation — leaves balance open)
                      </span>
                    </label>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-xs">
                {splitLegs.map((leg, idx) => (
                  <div
                    key={leg.id}
                    className="grid grid-cols-2 gap-2 items-center border-b border-zinc-800/70 pb-2 last:border-b-0 last:pb-0 sm:grid-cols-12"
                  >
                    <div className="col-span-1 sm:col-span-4">
                      <Select
                        value={leg.paymentMethod}
                        onChange={(e) => {
                          const nextMethod = e.target.value as SplitTenderMethod;
                          setSplitLegs((prev) =>
                            prev.map((l) =>
                              l.id === leg.id
                                ? {
                                    ...l,
                                    paymentMethod: nextMethod,
                                    isPending: false,
                                  }
                                : l,
                            ),
                          );
                        }}
                      >
                        <option value="CASH">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="CARD">Card</option>
                        <option value="CREDIT">Credit</option>
                        {selectedCustomer && selectedCustomer.advanceBalancePaise > 0 && (
                          <option value="ADVANCE">Customer Advance</option>
                        )}
                      </Select>
                    </div>
                    <div className="col-span-1 sm:col-span-4">
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={leg.amountRupees}
                        onChange={(e) => {
                          const v = e.target.value;
                          setSplitLegs((prev) =>
                            prev.map((l) =>
                              l.id === leg.id ? { ...l, amountRupees: v } : l,
                            ),
                          );
                        }}
                        className="font-mono tabular-nums"
                      />
                    </div>
                    <div className="col-span-2 flex flex-wrap items-center justify-end gap-1.5 sm:col-span-4">
                      {leg.paymentMethod === 'CASH' && (
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Tendered ₹"
                          aria-label="Cash tendered for split leg"
                          value={leg.tenderedRupees ?? ''}
                          onChange={(e) => {
                            const v = e.target.value;
                            setSplitLegs((prev) =>
                              prev.map((l) =>
                                l.id === leg.id ? { ...l, tenderedRupees: v } : l,
                              ),
                            );
                          }}
                          className="w-24 font-mono tabular-nums"
                        />
                      )}
                      {(leg.paymentMethod === 'UPI' || leg.paymentMethod === 'CARD') && (
                        <label className="inline-flex items-center gap-1 text-[10px] text-amber-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={leg.isPending}
                            onChange={(e) => {
                              const chk = e.target.checked;
                              setSplitLegs((prev) =>
                                prev.map((l) =>
                                  l.id === leg.id ? { ...l, isPending: chk } : l,
                                ),
                              );
                            }}
                          />
                          <span>Pending</span>
                        </label>
                      )}
                      {splitLegs.length > 1 && idx > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSplitLegs((prev) =>
                              prev.filter((l) => l.id !== leg.id),
                            )
                          }
                          aria-label="Remove split leg"
                          className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const usedPaise = splitLegs.reduce((s, l) => {
                        const v = rupeesToPaiseExact(l.amountRupees || '0');
                        return s + (Number.isNaN(v) ? 0 : v);
                      }, 0);
                      const rem = Math.max(0, totalPaise - usedPaise);
                      setSplitLegs((prev) => [
                        ...prev,
                        {
                          id: `leg-${Date.now()}`,
                          paymentMethod: 'CARD',
                          amountRupees: (rem / 100).toFixed(2),
                          isPending: false,
                          externalReference: '',
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:underline cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" aria-hidden="true" />
                    <span>+ Add tender leg</span>
                  </button>
                  <span className="text-[11px] text-zinc-400 tabular-nums">
                    Target: {formatPaise(totalPaise)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {!isSplitMode && paymentMethod === 'CASH' && (
            <div className="space-y-3 p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">
                  Cash tendered (₹)
                </span>
                <button
                  type="button"
                  onClick={setExactCash}
                  className="text-xs font-medium text-emerald-400 hover:underline cursor-pointer"
                >
                  Exact amount
                </button>
              </div>

              <Field label="Amount received" required>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 font-semibold text-sm">
                    ₹
                  </span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    autoFocus
                    placeholder="0.00"
                    value={cashTenderedRupees}
                    onChange={(e) => {
                      setCashTenderedRupees(e.target.value);
                      if (paymentError) setPaymentError(null);
                    }}
                    className="pl-8 font-mono tabular-nums font-semibold"
                  />
                </div>
              </Field>

              <div className="grid grid-cols-4 gap-1.5">
                {[50, 100, 200, 500].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => addCashAmount(amt)}
                    className="min-h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200 font-mono tabular-nums transition-colors cursor-pointer"
                  >
                    +₹{amt}
                  </button>
                ))}
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-zinc-800 text-xs">
                <span className="text-zinc-400">Change to return</span>
                <span className="text-base font-bold text-amber-400 font-mono tabular-nums">
                  {formatPaise(changeReturnedPaise)}
                </span>
              </div>
            </div>
          )}

          {/* Finance Ledger Sync Option */}
          {paymentMethod !== 'CREDIT' && (
            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2.5 text-xs">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-medium text-zinc-200">
                  Save directly to Finance ledger
                </span>
                <input
                  type="checkbox"
                  checked={postToLedger}
                  onChange={(e) => setPostToLedger(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                />
              </label>

              {postToLedger && financeAccounts.length > 0 && (
                <Field label="Deposit into account">
                  <Select
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                  >
                    {financeAccounts
                      .filter((a) => a.status === 'active')
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({formatPaise(a.currentBalancePaise)})
                        </option>
                      ))}
                  </Select>
                </Field>
              )}
            </div>
          )}

          <Field label="Customer / Table / Token note (optional)">
            <Input
              value={customerNotes}
              onChange={(e) => setCustomerNotes(e.target.value)}
              placeholder="Table 4 / Parcel / Customer name"
            />
          </Field>

          {showManagerOverrideField && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-200">
                <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  Shift Manager Override required (discount above {(discountLimitBps / 100).toFixed(0)}%)
                </span>
              </div>
              <Select
                value={managerOverrideCashierId}
                onChange={(e) => {
                  setManagerOverrideCashierId(e.target.value);
                  if (paymentError) setPaymentError(null);
                }}
                aria-label="Approving Shift Manager"
              >
                <option value="">Select Shift Manager</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName}
                  </option>
                ))}
              </Select>
              <Input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={managerOverridePin}
                onChange={(e) => {
                  setManagerOverridePin(e.target.value.replace(/\D/g, '').slice(0, 8));
                  if (paymentError) setPaymentError(null);
                }}
                placeholder="4–8 digit Manager PIN"
                className="font-mono tabular-nums"
              />
            </div>
          )}
        </form>
      </Modal>

      {/* Quick Register Unknown Scanned Barcode Modal */}
      <Modal
        open={quickRegisterOpen}
        onClose={() => setQuickRegisterOpen(false)}
        title="Register scanned product"
        description={`Barcode ${quickBarcode} is not in ${business.name}'s inventory yet. Save it once to add it to this bill and future scans.`}
        size="md"
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setQuickRegisterOpen(false);
                setOtcName(quickName);
                setIsAdvancedOpen(true);
              }}
            >
              Bill as one-off OTC instead
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setQuickRegisterOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="quick-register-product-form"
                variant="primary"
                size="md"
                loading={isQuickSaving}
              >
                Save &amp; add to bill
              </Button>
            </div>
          </div>
        }
      >
        <form
          id="quick-register-product-form"
          onSubmit={handleQuickRegisterSubmit}
          className="space-y-4"
        >
          {quickError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{quickError}</span>
            </div>
          )}

          {quickRefMatch ? (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                Auto-filled from barcode reference ({quickRefMatch.source}). Enter purchase price, MRP/selling price, GST%, and opening stock.
              </span>
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-400 text-xs">
              Not found in barcode reference. Fill in the product details once to save it to your catalog.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Barcode" required>
              <Input
                readOnly
                className="font-mono text-zinc-400"
                value={quickBarcode}
              />
            </Field>
            <Field label="SKU Code" required>
              <Input
                required
                className="font-mono"
                value={quickSku}
                onChange={(e) => setQuickSku(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <Field label="Product Name" required>
                <Input
                  required
                  placeholder="e.g. Parle-G Gold 100g"
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Brand">
                <Input
                  placeholder="Brand"
                  value={quickBrand}
                  onChange={(e) => setQuickBrand(e.target.value)}
                />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Pack Size">
                <Input
                  placeholder="100g"
                  value={quickPackSize}
                  onChange={(e) => setQuickPackSize(e.target.value)}
                />
              </Field>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category" required>
              <Input
                required
                value={quickCategory}
                onChange={(e) => setQuickCategory(e.target.value)}
              />
            </Field>
            <Field label="Unit" required>
              <Select value={quickUnit} onChange={(e) => setQuickUnit(e.target.value)}>
                <option value="packet">packet</option>
                <option value="piece">piece</option>
                <option value="pack">pack</option>
                <option value="bottle">bottle</option>
                <option value="can">can</option>
                <option value="kg">kg</option>
                <option value="litre">litre</option>
              </Select>
            </Field>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setIsQuickAdvancedOpen((v) => !v)}
              aria-expanded={isQuickAdvancedOpen}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <span>More options (HSN / SAC)</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${isQuickAdvancedOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {isQuickAdvancedOpen && (
              <Field label="HSN / SAC Code">
                <Input
                  placeholder="Optional"
                  className="font-mono"
                  value={quickHsnSac}
                  onChange={(e) => setQuickHsnSac(e.target.value)}
                />
              </Field>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Purchase Price (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0"
                required
                autoFocus={Boolean(quickRefMatch)}
                placeholder="0.00"
                className="font-mono tabular-nums"
                value={quickCostRupees}
                onChange={(e) => setQuickCostRupees(e.target.value)}
              />
            </Field>
            <Field label="MRP (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                className="font-mono tabular-nums"
                value={quickMrpRupees}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuickMrpRupees(val);
                  if (!quickSellingRupees || quickSellingRupees === quickMrpRupees) {
                    setQuickSellingRupees(val);
                  }
                }}
              />
            </Field>
            <Field label="Selling Price (₹)" required>
              <Input
                type="number"
                step="0.01"
                min="0"
                required
                placeholder="0.00"
                className="font-mono tabular-nums font-semibold"
                value={quickSellingRupees}
                onChange={(e) => setQuickSellingRupees(e.target.value)}
              />
            </Field>
            <Field label="Opening Stock" required>
              <Input
                type="number"
                min="0"
                required
                className="font-mono tabular-nums"
                value={quickStock}
                onChange={(e) => setQuickStock(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <Field label="GST %">
              <Select
                value={quickGstPercent}
                onChange={(e) => setQuickGstPercent(e.target.value)}
              >
                <option value="0">0% (Exempt / Nil)</option>
                <option value="5">5% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST</option>
                <option value="28">28% GST</option>
              </Select>
            </Field>
            <label className="inline-flex items-center gap-2 pt-4 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={quickTaxInclusive}
                onChange={(e) => setQuickTaxInclusive(e.target.checked)}
                className="h-4 w-4 accent-emerald-500 rounded"
              />
              <span>Price includes GST (standard MRP)</span>
            </label>
          </div>
        </form>
      </Modal>

      {/* Manage Saved OTC Quick Items Modal */}
      <Modal
        open={isManageOtcOpen}
        onClose={() => {
          setEditingOtcId(null);
          setRecipeEditingItemId(null);
          setIsManageOtcOpen(false);
        }}
        title="Manage menu & OTC items"
        description={`Quick counter menu & loose items for ${business.name}. Configure GST and ingredient recipes (auto-deducted from Inventory on sale).`}
        size="lg"
        footer={
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => {
              setEditingOtcId(null);
              setRecipeEditingItemId(null);
              setIsManageOtcOpen(false);
            }}
          >
            Done
          </Button>
        }
      >
        <div className="space-y-4">
          {otcManageError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{otcManageError}</span>
            </div>
          )}

          <form
            onSubmit={(e) => void handleCreateSavedOtc(e)}
            className="p-3 rounded-xl border border-zinc-800 bg-zinc-950/70 space-y-2.5"
          >
            <div className="text-xs font-semibold text-zinc-200">Add new menu / OTC item</div>
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-12 sm:col-span-4">
                <Input
                  type="text"
                  placeholder="Name (e.g. Filter Coffee)"
                  value={newSavedOtcName}
                  onChange={(e) => setNewSavedOtcName(e.target.value)}
                  className="text-xs min-h-9"
                />
              </div>
              <div className="col-span-6 sm:col-span-3">
                <Input
                  type="text"
                  placeholder="Category"
                  value={newSavedOtcCategory}
                  onChange={(e) => setNewSavedOtcCategory(e.target.value)}
                  className="text-xs min-h-9"
                />
              </div>
              <div className="col-span-6 sm:col-span-2">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="₹ Price"
                  value={newSavedOtcPriceRupees}
                  onChange={(e) => setNewSavedOtcPriceRupees(e.target.value)}
                  className="text-xs font-mono min-h-9"
                />
              </div>
              <div className="col-span-6 sm:col-span-2">
                <Select
                  aria-label="New OTC GST rate"
                  value={newSavedOtcGstRateBps}
                  onChange={(e) => setNewSavedOtcGstRateBps(e.target.value)}
                  className="text-xs min-h-9"
                >
                  <option value="0">0% GST</option>
                  <option value="500">5% GST</option>
                  <option value="1200">12% GST</option>
                  <option value="1800">18% GST</option>
                </Select>
              </div>
              <div className="col-span-6 sm:col-span-1">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={otcManageBusy}
                  className="w-full min-h-9"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="sm:hidden">Add</span>
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
              <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newSavedOtcTaxInclusive}
                  onChange={(e) => setNewSavedOtcTaxInclusive(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
                />
                <span>Price is GST-inclusive (uncheck to add GST on top)</span>
              </label>
              <span>Set price to 0 for variable-price loose items.</span>
            </div>
          </form>

          {otcItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-400 border border-dashed border-zinc-800 rounded-xl">
              No saved OTC items yet. Add one above so cashiers can pick it in 1 click.
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/80 max-h-96 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/40">
              {otcItems.map((item) => {
                const isEditing = editingOtcId === item.id;
                const isEditingRecipe = recipeEditingItemId === item.id;
                const recipeCount = item.recipeIngredients?.length ?? 0;
                const gstPct = (item.gstRateBps ?? 0) / 100;
                return (
                  <div key={item.id} className="p-2.5 space-y-2 text-xs">
                    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                      {isEditing ? (
                        <>
                          <div className="grid flex-1 basis-full grid-cols-12 gap-1.5 min-w-0 sm:basis-0">
                            <Input
                              type="text"
                              value={editOtcName}
                              onChange={(e) => setEditOtcName(e.target.value)}
                              className="col-span-12 sm:col-span-4 text-xs min-h-11 sm:min-h-8"
                            />
                            <Input
                              type="text"
                              value={editOtcCategory}
                              onChange={(e) => setEditOtcCategory(e.target.value)}
                              className="col-span-6 sm:col-span-3 text-xs min-h-11 sm:min-h-8"
                            />
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              value={editOtcPriceRupees}
                              onChange={(e) => setEditOtcPriceRupees(e.target.value)}
                              className="col-span-6 sm:col-span-2 text-xs font-mono min-h-11 sm:min-h-8"
                            />
                            <Select
                              aria-label={`GST rate for ${item.name}`}
                              value={editOtcGstRateBps}
                              onChange={(e) => setEditOtcGstRateBps(e.target.value)}
                              className="col-span-6 sm:col-span-3 text-xs min-h-11 sm:min-h-8"
                            >
                              <option value="0">0% GST</option>
                              <option value="500">5% GST</option>
                              <option value="1200">12% GST</option>
                              <option value="1800">18% GST</option>
                            </Select>
                            <label className="col-span-12 inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editOtcTaxInclusive}
                                onChange={(e) => setEditOtcTaxInclusive(e.target.checked)}
                                className="rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
                              />
                              <span>GST-inclusive pricing</span>
                            </label>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              loading={otcManageBusy}
                              onClick={() => void handleSaveEditedOtc(item.id)}
                            >
                              Save
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingOtcId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1 basis-full sm:basis-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-zinc-100 truncate">
                                {item.name}
                              </span>
                              {gstPct > 0 && (
                                <Badge variant="neutral">
                                  {gstPct}% GST {item.taxInclusive === false ? 'excl.' : 'incl.'}
                                </Badge>
                              )}
                              {recipeCount > 0 && (
                                <Badge variant="success">
                                  {recipeCount} ingredient{recipeCount === 1 ? '' : 's'}
                                </Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-400">
                              {item.category || 'General'}
                              {recipeCount > 0 && item.recipeIngredients
                                ? ` · ${item.recipeIngredients
                                    .map(
                                      (r) =>
                                        `${r.quantityPerUnit} ${r.ingredientUnit} ${r.ingredientName}`,
                                    )
                                    .join(', ')}`
                                : ''}
                            </div>
                          </div>
                          <div className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0 px-2">
                            {item.defaultPricePaise > 0
                              ? formatPaise(item.defaultPricePaise)
                              : 'Variable ₹'}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              variant={isEditingRecipe ? 'primary' : 'secondary'}
                              size="sm"
                              onClick={() => startEditingRecipe(item)}
                            >
                              <Package className="w-3 h-3" aria-hidden="true" />
                              <span>Recipe</span>
                            </Button>
                            <IconButton
                              aria-label={`Edit ${item.name}`}
                              variant="secondary"
                              onClick={() => startEditingOtc(item)}
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </IconButton>
                            <IconButton
                              aria-label={`Delete ${item.name}`}
                              variant="danger"
                              onClick={() => void handleDeleteSavedOtc(item)}
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </IconButton>
                          </div>
                        </>
                      )}
                    </div>

                    {isEditingRecipe && (
                      <div className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-900/70 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-zinc-200">
                            Recipe / BOM for 1 × {item.name}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={products.length === 0}
                            onClick={() =>
                              setRecipeDraftRows((prev) => [
                                ...prev,
                                {
                                  ingredientProductId: products[0]?.id ?? '',
                                  quantityPerUnit: '1',
                                },
                              ])
                            }
                          >
                            <Plus className="w-3 h-3" aria-hidden="true" />
                            <span>Add ingredient</span>
                          </Button>
                        </div>

                        {products.length === 0 ? (
                          <p className="text-[11px] text-zinc-400">
                            Add raw ingredients in Inventory first to map recipes.
                          </p>
                        ) : recipeDraftRows.length === 0 ? (
                          <p className="text-[11px] text-zinc-400">
                            No ingredients mapped. Save to clear recipe deductions, or add an ingredient above.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {recipeDraftRows.map((row, idx) => (
                              <div key={idx} className="flex items-center gap-1.5">
                                <Select
                                  aria-label="Ingredient product"
                                  value={row.ingredientProductId}
                                  onChange={(e) =>
                                    setRecipeDraftRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, ingredientProductId: e.target.value }
                                          : r,
                                      ),
                                    )
                                  }
                                  className="flex-1 text-xs min-h-11 sm:min-h-8"
                                >
                                  {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} ({p.currentStock} {p.unit} in stock)
                                    </option>
                                  ))}
                                </Select>
                                <Input
                                  type="number"
                                  min="1"
                                  step="1"
                                  aria-label="Quantity per unit"
                                  placeholder="Qty"
                                  value={row.quantityPerUnit}
                                  onChange={(e) =>
                                    setRecipeDraftRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx ? { ...r, quantityPerUnit: e.target.value } : r,
                                      ),
                                    )
                                  }
                                  className="w-20 text-xs font-mono min-h-11 sm:min-h-8"
                                />
                                <IconButton
                                  aria-label="Remove ingredient"
                                  variant="danger"
                                  onClick={() =>
                                    setRecipeDraftRows((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </IconButton>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-1.5 pt-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setRecipeEditingItemId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            loading={otcManageBusy}
                            onClick={() => void handleSaveRecipe(item)}
                          >
                            Save Recipe
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Held / Parked Bills Modal */}
      <Modal
        open={isHeldDrawerOpen}
        onClose={() => setIsHeldDrawerOpen(false)}
        title={`Held Bills · ${business.name}`}
        description="Resume any parked cart onto the billing screen or discard cancelled holds."
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setIsHeldDrawerOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="space-y-2.5">
          {heldOrders.length === 0 ? (
            <p className="text-xs text-zinc-400 py-4 text-center">
              No parked bills right now.
            </p>
          ) : (
            heldOrders.map((h) => (
              <div
                key={h.id}
                className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-zinc-100 truncate">
                    {h.holdLabel || 'Parked Bill'}
                  </div>
                  <div className="text-zinc-400">
                    {h.items.length} line(s)
                    {h.customerName ? ` · ${h.customerName}` : ''}
                    {h.cashierName ? ` · Parked by ${h.cashierName}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => handleResumeHeldOrder(h)}
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Resume</span>
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      void cancelHeldOrder(business.id, h.id).then(
                        refreshCustomersAndHolds,
                      )
                    }
                  >
                    Discard
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
