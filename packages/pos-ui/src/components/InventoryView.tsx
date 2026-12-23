'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Lock,
  Package,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Unlock,
  Upload,
} from 'lucide-react';
import type {
  BarcodeKind,
  BulkImportProductsResult,
  Business,
  CopyProductsResult,
  InventoryTransaction,
  InventoryTransactionType,
  Product,
} from '@nexestate/types';
import {
  adjustStock,
  bulkImportProducts,
  copyProductsToBusiness,
  createProduct,
  fetchBarcodeReference,
  fetchInventoryTransactions,
  formatPaise,
  rupeesToPaiseExact,
  updateProduct,
} from '@nexestate/api-client';
import {
  PRODUCTS_CSV_TEMPLATE,
  parseCsvPreview,
  suggestSku,
} from '../lib/csv';
import { playScanFeedback } from '../lib/scan-feedback';
import { generateInternalBarcode } from '../lib/internal-barcode';
import {
  enqueueOfflineCreateProduct,
  findOfflineBarcodeReference,
  isNetworkSyncError,
  saveEditedBarcodeReferenceOffline,
} from '../lib/offline-pos';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { CameraBarcodeModal } from './CameraBarcodeModal';
import { BarcodeLabelModal } from './BarcodeLabelModal';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  InfoHint,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@nexestate/ui';

interface InventoryViewProps {
  business: Business;
  businesses?: Business[];
  products: Product[];
  initialOpenAdd?: boolean;
  onRefresh: () => void;
}

const GST_SLAB_OPTIONS = [
  { label: '0% (Exempt / Nil)', value: '0' },
  { label: '5% GST', value: '5' },
  { label: '12% GST', value: '12' },
  { label: '18% GST', value: '18' },
  { label: '28% GST', value: '28' },
];

export function InventoryView({
  business,
  businesses = [],
  products,
  initialOpenAdd = false,
  onRefresh,
}: InventoryViewProps) {
  const toast = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // Stock Adjustment Modal
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<string>('10');
  const [adjustType, setAdjustType] = useState<
    'SET_EXACT' | 'STOCK_IN' | 'STOCK_OUT' | 'DAMAGE' | 'WASTAGE'
  >('SET_EXACT');
  const [adjustSupplierName, setAdjustSupplierName] = useState<string>('');
  const [adjustUnitCostRupees, setAdjustUnitCostRupees] = useState<string>('');
  const [adjustReferenceId, setAdjustReferenceId] = useState<string>('');
  const [adjustNotes, setAdjustNotes] = useState<string>('');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [isAdjusting, setIsAdjusting] = useState(false);

  // Stock Movement / Purchase / Wastage History
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [txLoading, setTxLoading] = useState<boolean>(true);
  const [txFilterType, setTxFilterType] = useState<'ALL' | InventoryTransactionType>('ALL');

  // Copy to Another Business Modal
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isCopyOpen, setIsCopyOpen] = useState(false);
  const [copyProductIds, setCopyProductIds] = useState<string[]>([]);
  const [copyTargetBusinessId, setCopyTargetBusinessId] = useState('');
  const [copyOnConflict, setCopyOnConflict] = useState<'skip' | 'update'>('skip');
  const [copyStock, setCopyStock] = useState(false);
  const [isCopying, setIsCopying] = useState(false);
  const [copyResult, setCopyResult] = useState<CopyProductsResult | null>(null);
  const [labelModalProducts, setLabelModalProducts] = useState<Product[] | null>(
    null,
  );

  // Fast Scan-to-Add / Restock Bar State
  const [quickInvScan, setQuickInvScan] = useState('');
  const [quickInvRestockQty, setQuickInvRestockQty] = useState('1');
  const [oneScanRestock, setOneScanRestock] = useState(false);
  const [keepScannerFocused, setKeepScannerFocused] = useState(true);
  const [isScannerAdvancedOpen, setIsScannerAdvancedOpen] = useState(false);
  const [isInventoryAdvancedOpen, setIsInventoryAdvancedOpen] = useState(false);
  const [isQuickScanBusy, setIsQuickScanBusy] = useState(false);
  const [cameraTarget, setCameraTarget] = useState<'toolbar' | 'form'>('form');
  const quickScanInputRef = useRef<HTMLInputElement | null>(null);
  const quickLastKeyTimeRef = useRef<number>(0);
  const quickFastStreakRef = useRef<number>(0);
  const quickAutoScanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Add / Edit Product Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [formName, setFormName] = useState('');
  const [formSku, setFormSku] = useState('');
  const [formBarcode, setFormBarcode] = useState('');
  const [formBarcodeKind, setFormBarcodeKind] = useState<'auto' | BarcodeKind>('auto');
  const [formCategory, setFormCategory] = useState('General');
  const [formBrand, setFormBrand] = useState('');
  const [formPackSize, setFormPackSize] = useState('');
  const [formHsnSac, setFormHsnSac] = useState('');
  const [formCostRupees, setFormCostRupees] = useState('');
  const [formMrpRupees, setFormMrpRupees] = useState('');
  const [formSellingRupees, setFormSellingRupees] = useState('');
  const [formGstPercent, setFormGstPercent] = useState('0');
  const [formTaxInclusive, setFormTaxInclusive] = useState(true);
  const [formStock, setFormStock] = useState('0');
  const [formLowStockThreshold, setFormLowStockThreshold] = useState('10');
  const [formUnit, setFormUnit] = useState('packet');
  const [formAutoFilledNote, setFormAutoFilledNote] = useState<string | null>(null);
  const [isLookingUpRef, setIsLookingUpRef] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const formBarcodeInputRef = useRef<HTMLInputElement | null>(null);
  const formNameInputRef = useRef<HTMLInputElement | null>(null);
  const formCostInputRef = useRef<HTMLInputElement | null>(null);
  const barcodeLastKeyTimeRef = useRef<number>(0);
  const barcodeFastStreakRef = useRef<number>(0);
  const barcodeAutoLookupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAutoLookedUpBarcodeRef = useRef<string>('');
  const [isSavingProduct, setIsSavingProduct] = useState(false);

  // Bulk CSV Import Modal
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [productsCsvText, setProductsCsvText] = useState('');
  const [importMode, setImportMode] = useState<'upsert' | 'skip_existing'>('upsert');
  const [stockMode, setStockMode] = useState<'set' | 'add'>('set');
  const [isImportingProducts, setIsImportingProducts] = useState(false);
  const [importProductsResult, setImportProductsResult] =
    useState<BulkImportProductsResult | null>(null);

  const focusQuickScanInput = (selectAll = false) => {
    requestAnimationFrame(() => {
      quickScanInputRef.current?.focus();
      if (selectAll) quickScanInputRef.current?.select();
    });
  };

  useEffect(() => {
    if (
      keepScannerFocused &&
      !isFormOpen &&
      !isCameraOpen &&
      !isImportOpen &&
      !adjustingProduct &&
      !isCopyOpen
    ) {
      focusQuickScanInput();
    }
  }, [
    keepScannerFocused,
    isFormOpen,
    isCameraOpen,
    isImportOpen,
    adjustingProduct,
    isCopyOpen,
    business.id,
  ]);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if (e.key === 'F2' && !isFormOpen && !isCameraOpen && !isImportOpen && !adjustingProduct && !isCopyOpen) {
        e.preventDefault();
        focusQuickScanInput(true);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => {
      window.removeEventListener('keydown', onShortcut);
      if (quickAutoScanTimerRef.current) {
        clearTimeout(quickAutoScanTimerRef.current);
      }
    };
  }, [isFormOpen, isCameraOpen, isImportOpen, adjustingProduct, isCopyOpen]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ['All', ...Array.from(set)];
  }, [products]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.currentStock <= p.lowStockThreshold).length,
    [products],
  );

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return products.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.includes(q)) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.hsnSacCode && p.hsnSacCode.toLowerCase().includes(q));
      const matchesCat =
        selectedCategory === 'All' || p.category === selectedCategory;
      const matchesLow =
        !onlyLowStock || p.currentStock <= p.lowStockThreshold;
      return matchesSearch && matchesCat && matchesLow;
    });
  }, [products, searchTerm, selectedCategory, onlyLowStock]);

  const productsCsvPreview = useMemo(
    () => parseCsvPreview(productsCsvText, 6),
    [productsCsvText],
  );

  const otherBusinesses = useMemo(
    () => businesses.filter((b) => b.id !== business.id),
    [businesses, business.id],
  );

  useEffect(() => {
    setSelectedIds(new Set());
  }, [business.id]);

  const loadTransactions = useCallback(async () => {
    setTxLoading(true);
    try {
      const list = await fetchInventoryTransactions(business.id, {
        type: txFilterType === 'ALL' ? undefined : txFilterType,
        limit: 40,
      });
      setTransactions(list);
    } catch {
      setTransactions([]);
    } finally {
      setTxLoading(false);
    }
  }, [business.id, txFilterType]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions, products]);

  const isPendingSyncProduct = (p: Product): boolean =>
    (p as Product & { _localPending?: boolean })._localPending === true ||
    p.id.startsWith('offprod-');

  const warnPendingSync = () => {
    toast.error(
      'Pending offline sync',
      'This item was created offline and has not synced yet. Sync it before editing, adjusting, or copying.',
    );
  };

  const openAdjustModal = (p: Product) => {
    if (isPendingSyncProduct(p)) {
      warnPendingSync();
      return;
    }
    setAdjustingProduct(p);
    setAdjustType('SET_EXACT');
    setAdjustDelta(String(p.currentStock));
    setAdjustSupplierName('');
    setAdjustUnitCostRupees('');
    setAdjustReferenceId('');
    setAdjustNotes('');
    setAdjustError(null);
  };

  const openCopyModal = (ids: string[]) => {
    const syncableIds = ids.filter(
      (id) => !products.find((p) => p.id === id && isPendingSyncProduct(p)),
    );
    if (syncableIds.length !== ids.length) warnPendingSync();
    if (otherBusinesses.length === 0 || syncableIds.length === 0) return;
    setCopyProductIds(syncableIds);
    setCopyTargetBusinessId((prev) =>
      prev && otherBusinesses.some((b) => b.id === prev) ? prev : otherBusinesses[0].id,
    );
    setCopyOnConflict('skip');
    setCopyStock(false);
    setCopyResult(null);
    setIsCopyOpen(true);
  };

  const toggleProductSelection = (id: string) => {
    const target = products.find((p) => p.id === id);
    if (target && isPendingSyncProduct(target)) {
      warnPendingSync();
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAllFiltered = (filteredIds: string[]) => {
    const syncableIds = filteredIds.filter((id) => {
      const p = products.find((prod) => prod.id === id);
      return !p || !isPendingSyncProduct(p);
    });
    const allSelected =
      syncableIds.length > 0 && syncableIds.every((id) => selectedIds.has(id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(syncableIds));
    }
  };

  const openLabelsModal = (targets: Product[]) => {
    if (targets.length === 0) {
      toast.error('No products to print', 'Select or filter at least one product.');
      return;
    }
    setLabelModalProducts(targets);
  };

  const handleCopySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copyTargetBusinessId || copyProductIds.length === 0) return;
    setIsCopying(true);
    setCopyResult(null);
    try {
      const result = await copyProductsToBusiness(business.id, {
        targetBusinessId: copyTargetBusinessId,
        productIds: copyProductIds,
        onConflict: copyOnConflict,
        copyStock,
      });
      setCopyResult(result);
      toast.success(
        `Copied to ${result.targetBusinessName}`,
        `${result.copiedCount} copied, ${result.updatedCount} updated, ${result.skippedCount} skipped`,
      );
      if (result.copiedCount > 0 || result.updatedCount > 0) {
        setSelectedIds(new Set());
      }
    } catch (err: unknown) {
      toast.error(
        'Copy failed',
        err instanceof Error ? err.message : 'Unable to copy products.',
      );
    } finally {
      setIsCopying(false);
    }
  };

  const openAddModal = useCallback((initialBarcode = '') => {
    setEditingProduct(null);
    setFormName('');
    setFormSku('');
    setFormBarcode(initialBarcode);
    setFormBarcodeKind('auto');
    setFormCategory('General');
    setFormBrand('');
    setFormPackSize('');
    setFormHsnSac('');
    setFormCostRupees('');
    setFormMrpRupees('');
    setFormSellingRupees('');
    setFormGstPercent('0');
    setFormTaxInclusive(true);
    setFormStock('0');
    setFormLowStockThreshold('10');
    setFormUnit('packet');
    setFormAutoFilledNote(null);
    setFormError(null);
    setIsFormOpen(true);
    if (!initialBarcode) {
      requestAnimationFrame(() => formBarcodeInputRef.current?.focus());
    }
  }, []);

  const initialOpenAddHandledRef = useRef(false);
  useEffect(() => {
    if (!initialOpenAdd || initialOpenAddHandledRef.current) return;
    initialOpenAddHandledRef.current = true;
    openAddModal();
  }, [initialOpenAdd, openAddModal]);

  const openEditModal = (p: Product) => {
    if (isPendingSyncProduct(p)) {
      warnPendingSync();
      return;
    }
    setEditingProduct(p);
    setFormName(p.name);
    setFormSku(p.sku);
    setFormBarcode(p.barcode ?? '');
    setFormBarcodeKind(p.barcodeKind ?? 'auto');
    setFormCategory(p.category);
    setFormBrand(p.brand ?? '');
    setFormPackSize(p.packSize ?? '');
    setFormHsnSac(p.hsnSacCode ?? '');
    setFormCostRupees(p.costHidden ? '' : (p.costPricePaise / 100).toFixed(2));
    setFormMrpRupees(p.mrpPaise !== null && p.mrpPaise !== undefined ? (p.mrpPaise / 100).toFixed(2) : '');
    setFormSellingRupees((p.sellingPricePaise / 100).toFixed(2));
    setFormGstPercent(String((p.gstRateBps ?? 0) / 100));
    setFormTaxInclusive(p.taxInclusive ?? true);
    setFormStock(String(p.currentStock));
    setFormLowStockThreshold(String(p.lowStockThreshold));
    setFormUnit(p.unit);
    setFormAutoFilledNote(null);
    setFormError(null);
    setIsFormOpen(true);
    requestAnimationFrame(() => formNameInputRef.current?.focus());
  };

  const duplicateBarcodeProduct = useMemo(() => {
    if (editingProduct) return undefined;
    const trimmed = formBarcode.trim();
    if (!trimmed) return undefined;
    return products.find((p) => p.barcode === trimmed);
  }, [editingProduct, formBarcode, products]);

  const openImportModal = () => {
    setImportProductsResult(null);
    setIsImportOpen(true);
  };

  const lookupBarcodeReferenceForCode = async (rawCode: string, forceFill = false) => {
    const code = rawCode.trim();
    if (!code) {
      toast.error('Enter a barcode first');
      return;
    }
    setIsLookingUpRef(true);
    setFormAutoFilledNote(null);
    try {
      let ref = null;
      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          ref = await fetchBarcodeReference(code);
        } catch {
          ref = await findOfflineBarcodeReference(code, business.id);
        }
      } else {
        ref = await findOfflineBarcodeReference(code, business.id);
      }
      if (!ref) {
        throw new Error('Not found');
      }
      if (forceFill || !formName.trim()) setFormName(ref.name);
      if (ref.brand && (forceFill || !formBrand.trim())) setFormBrand(ref.brand);
      if (ref.packSize && (forceFill || !formPackSize.trim())) setFormPackSize(ref.packSize);
      if (ref.category && (forceFill || formCategory === 'General' || !formCategory.trim())) {
        setFormCategory(ref.category);
      }
      if (forceFill || !formSku.trim()) {
        setFormSku(suggestSku(ref.name, code));
      }
      setFormAutoFilledNote(`Auto-filled from barcode reference (${ref.source})`);
      toast.success('Found in barcode reference', ref.name);
      requestAnimationFrame(() => formCostInputRef.current?.focus());
    } catch {
      toast.error('Not in barcode reference', 'Enter the product details to add it to your inventory.');
      requestAnimationFrame(() => formNameInputRef.current?.focus());
    } finally {
      setIsLookingUpRef(false);
    }
  };

  const clearQuickAutoScanTimer = () => {
    if (quickAutoScanTimerRef.current) {
      clearTimeout(quickAutoScanTimerRef.current);
      quickAutoScanTimerRef.current = null;
    }
  };

  const handleToolbarBarcodeScan = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code || isQuickScanBusy) return;

    const existing = products.find((p) => p.barcode === code);
    if (existing) {
      playScanFeedback('success');
      const qty = Math.max(1, Number.parseInt(quickInvRestockQty, 10) || 1);
      if (oneScanRestock) {
        setIsQuickScanBusy(true);
        try {
          const res = await adjustStock(business.id, {
            productId: existing.id,
            quantityDelta: qty,
            type: 'STOCK_IN',
            notes: 'Quick scan restock',
          });
          toast.success(
            `Restocked ${existing.name}`,
            `+${qty} → ${res.product.currentStock} ${existing.unit}(s)`,
          );
          onRefresh();
          if (keepScannerFocused) focusQuickScanInput();
        } catch (err: unknown) {
          toast.error(
            'Restock failed',
            err instanceof Error ? err.message : 'Unable to adjust stock.',
          );
        } finally {
          setIsQuickScanBusy(false);
        }
      } else {
        setAdjustingProduct(existing);
        setAdjustType('STOCK_IN');
        setAdjustDelta(String(qty));
        setAdjustNotes('Quick scan stock in');
        setAdjustError(null);
      }
      return;
    }

    playScanFeedback('success');
    lastAutoLookedUpBarcodeRef.current = code;
    openAddModal(code);
    void lookupBarcodeReferenceForCode(code, true);
  };

  const handleQuickScanInputChange = (nextValue: string) => {
    setQuickInvScan(nextValue);
    clearQuickAutoScanTimer();

    const trimmed = nextValue.trim();
    if (!trimmed) {
      quickFastStreakRef.current = 0;
      quickLastKeyTimeRef.current = 0;
      return;
    }

    const now = Date.now();
    const delta = quickLastKeyTimeRef.current > 0 ? now - quickLastKeyTimeRef.current : 0;
    quickLastKeyTimeRef.current = now;

    if (delta > 0 && delta <= 120) {
      quickFastStreakRef.current += 1;
    } else if (nextValue.length >= 6 && delta === 0) {
      quickFastStreakRef.current = nextValue.length;
    } else {
      quickFastStreakRef.current = 1;
    }

    const exactMatch = products.find((p) => p.barcode === trimmed);
    if (exactMatch) {
      quickAutoScanTimerRef.current = setTimeout(() => {
        quickAutoScanTimerRef.current = null;
        quickFastStreakRef.current = 0;
        setQuickInvScan('');
        void handleToolbarBarcodeScan(trimmed);
      }, 100);
      return;
    }

    if (trimmed.length >= 6 && quickFastStreakRef.current >= 5) {
      quickAutoScanTimerRef.current = setTimeout(() => {
        quickAutoScanTimerRef.current = null;
        quickFastStreakRef.current = 0;
        setQuickInvScan('');
        void handleToolbarBarcodeScan(trimmed);
      }, 180);
    }
  };

  const handleQuickScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearQuickAutoScanTimer();
    quickFastStreakRef.current = 0;
    const code = quickInvScan.trim();
    if (!code) return;
    setQuickInvScan('');
    void handleToolbarBarcodeScan(code);
  };

  const clearBarcodeAutoLookupTimer = () => {
    if (barcodeAutoLookupTimerRef.current) {
      clearTimeout(barcodeAutoLookupTimerRef.current);
      barcodeAutoLookupTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!isFormOpen) {
      clearBarcodeAutoLookupTimer();
      barcodeFastStreakRef.current = 0;
      barcodeLastKeyTimeRef.current = 0;
      lastAutoLookedUpBarcodeRef.current = '';
    }
    return clearBarcodeAutoLookupTimer;
  }, [isFormOpen]);

  const handleBarcodeInputChange = (nextValue: string) => {
    setFormBarcode(nextValue);
    clearBarcodeAutoLookupTimer();

    const trimmed = nextValue.trim();
    if (!trimmed) {
      barcodeFastStreakRef.current = 0;
      barcodeLastKeyTimeRef.current = 0;
      lastAutoLookedUpBarcodeRef.current = '';
      return;
    }

    if (editingProduct) {
      return;
    }

    const now = Date.now();
    const delta = barcodeLastKeyTimeRef.current > 0 ? now - barcodeLastKeyTimeRef.current : 0;
    barcodeLastKeyTimeRef.current = now;

    if (delta > 0 && delta <= 120) {
      barcodeFastStreakRef.current += 1;
    } else if (nextValue.length >= 6 && delta === 0) {
      // Clipboard paste or single-chunk IME/Bluetooth HID commit
      barcodeFastStreakRef.current = nextValue.length;
    } else {
      barcodeFastStreakRef.current = 1;
    }

    if (trimmed.length >= 6 && barcodeFastStreakRef.current >= 5 && trimmed !== lastAutoLookedUpBarcodeRef.current) {
      barcodeAutoLookupTimerRef.current = setTimeout(() => {
        barcodeAutoLookupTimerRef.current = null;
        barcodeFastStreakRef.current = 0;
        lastAutoLookedUpBarcodeRef.current = trimmed;
        playScanFeedback('success');
        void lookupBarcodeReferenceForCode(trimmed);
      }, 200);
    }
  };

  const handleLookupBarcodeReference = () => {
    clearBarcodeAutoLookupTimer();
    void lookupBarcodeReferenceForCode(formBarcode);
  };

  const handleGenerateInternalBarcode = () => {
    clearBarcodeAutoLookupTimer();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = generateInternalBarcode(
        attempt === 0 && editingProduct ? editingProduct.id : undefined,
      );
      const alreadyUsed = products.some(
        (p) => p.id !== editingProduct?.id && p.barcode?.trim() === candidate,
      );
      if (!alreadyUsed) {
        setFormBarcode(candidate);
        setFormBarcodeKind('custom');
        return;
      }
    }
    toast.error(
      'Could not generate barcode',
      'Please try again to allocate an internal EAN-13.',
    );
  };

  const handleScannedBarcodeForForm = (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;
    clearBarcodeAutoLookupTimer();
    lastAutoLookedUpBarcodeRef.current = trimmed;
    playScanFeedback('success');
    setFormBarcode(trimmed);
    void lookupBarcodeReferenceForCode(trimmed);
  };

  useBarcodeScanner({
    onScan: handleScannedBarcodeForForm,
    enabled: isFormOpen && !isCameraOpen && !isImportOpen,
  });

  useBarcodeScanner({
    onScan: (code) => void handleToolbarBarcodeScan(code),
    enabled:
      !isFormOpen &&
      !isCameraOpen &&
      !isImportOpen &&
      !adjustingProduct &&
      !isCopyOpen,
  });

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingProduct) return;
    setAdjustError(null);

    const parsedValue = parseInt(adjustDelta, 10);

    let signedDelta: number;
    let apiType: InventoryTransactionType;
    let defaultNote: string;

    if (adjustType === 'SET_EXACT') {
      if (Number.isNaN(parsedValue) || parsedValue < 0) {
        setAdjustError('Enter a non-negative whole number for the physical stock count.');
        return;
      }
      signedDelta = parsedValue - adjustingProduct.currentStock;
      if (signedDelta === 0) {
        setAdjustError(`Stock is already ${adjustingProduct.currentStock} ${adjustingProduct.unit}.`);
        return;
      }
      apiType = 'ADJUSTMENT';
      defaultNote = `Stock count correction (${adjustingProduct.currentStock} → ${parsedValue})`;
    } else {
      if (Number.isNaN(parsedValue) || parsedValue <= 0) {
        setAdjustError('Enter a positive whole number for quantity.');
        return;
      }
      signedDelta = adjustType === 'STOCK_IN' ? parsedValue : -parsedValue;
      if (adjustingProduct.currentStock + signedDelta < 0) {
        setAdjustError(
          `Cannot remove ${parsedValue}; only ${adjustingProduct.currentStock} ${adjustingProduct.unit}(s) in stock.`,
        );
        return;
      }
      apiType = adjustType;
      defaultNote =
        adjustType === 'WASTAGE'
          ? 'Wastage / spoilage'
          : adjustType === 'DAMAGE'
            ? 'Damaged goods'
            : adjustType === 'STOCK_IN'
              ? 'Stock purchase / restock'
              : 'Stock adjustment';
    }

    let unitCostPaise: number | undefined;
    if (adjustType === 'STOCK_IN' && adjustUnitCostRupees.trim()) {
      const parsedCost = rupeesToPaiseExact(adjustUnitCostRupees);
      if (Number.isNaN(parsedCost) || parsedCost < 0) {
        setAdjustError('Enter a valid non-negative purchase unit cost in ₹.');
        return;
      }
      unitCostPaise = parsedCost;
    }

    setIsAdjusting(true);
    try {
      await adjustStock(business.id, {
        productId: adjustingProduct.id,
        quantityDelta: signedDelta,
        type: apiType,
        referenceId: adjustReferenceId.trim() || undefined,
        supplierName:
          adjustType === 'STOCK_IN' && adjustSupplierName.trim()
            ? adjustSupplierName.trim()
            : undefined,
        unitCostPaise,
        notes: adjustNotes.trim() || defaultNote,
      });
      setAdjustingProduct(null);
      setAdjustSupplierName('');
      setAdjustUnitCostRupees('');
      setAdjustReferenceId('');
      setAdjustNotes('');
      toast.success('Stock updated');
      onRefresh();
      void loadTransactions();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Adjustment failed';
      setAdjustError(msg);
      toast.error('Error adjusting stock', msg);
    } finally {
      setIsAdjusting(false);
    }
  };

  const saveProductCore = async (keepOpenForNext: boolean) => {
    setFormError(null);

    const costPaise = formCostRupees.trim()
      ? rupeesToPaiseExact(formCostRupees)
      : 0;
    const mrpPaise = formMrpRupees.trim()
      ? rupeesToPaiseExact(formMrpRupees)
      : undefined;
    const sellingPaise = formSellingRupees.trim()
      ? rupeesToPaiseExact(formSellingRupees)
      : mrpPaise ?? NaN;

    if (Number.isNaN(costPaise) || costPaise < 0) {
      setFormError('Enter a valid purchase/cost price in ₹.');
      return;
    }
    if (mrpPaise !== undefined && (Number.isNaN(mrpPaise) || mrpPaise < 0)) {
      setFormError('Enter a valid MRP in ₹.');
      return;
    }
    if (Number.isNaN(sellingPaise) || sellingPaise <= 0) {
      setFormError('Selling price (or MRP) must be greater than ₹0.');
      return;
    }

    const gstPct = Number.parseFloat(formGstPercent || '0');
    if (!Number.isFinite(gstPct) || gstPct < 0 || gstPct > 100) {
      setFormError('GST % must be between 0 and 100.');
      return;
    }

    const stock = Math.max(0, Number.parseInt(formStock, 10) || 0);
    const lowThreshold = Math.max(0, Number.parseInt(formLowStockThreshold, 10) || 0);
    const rawSku = formSku.trim() || suggestSku(formName, formBarcode);
    const skuValue = rawSku.replace(/\s+/g, '-').toUpperCase();
    if (!skuValue) {
      setFormError('SKU code is required.');
      return;
    }

    const typedBarcode = formBarcode.trim();
    const resolvedCreateBarcode =
      typedBarcode || (editingProduct ? '' : generateInternalBarcode());
    const createPayload = {
      name: formName.trim(),
      sku: skuValue,
      barcode: resolvedCreateBarcode || undefined,
      barcodeKind: resolvedCreateBarcode
        ? typedBarcode
          ? formBarcodeKind !== 'auto'
            ? formBarcodeKind
            : undefined
          : 'custom'
        : undefined,
      category: formCategory.trim(),
      brand: formBrand.trim() || undefined,
      packSize: formPackSize.trim() || undefined,
      hsnSacCode: formHsnSac.trim() || undefined,
      costPricePaise: costPaise,
      mrpPaise,
      sellingPricePaise: sellingPaise,
      gstRateBps: Math.round(gstPct * 100),
      taxInclusive: formTaxInclusive,
      currentStock: stock,
      lowStockThreshold: lowThreshold,
      unit: formUnit,
    };

    const finishSaved = () => {
      onRefresh();

      if (keepOpenForNext && !editingProduct) {
        setFormName('');
        setFormSku('');
        setFormBarcode('');
        setFormBarcodeKind('auto');
        setFormBrand('');
        setFormPackSize('');
        setFormHsnSac('');
        setFormCostRupees('');
        setFormMrpRupees('');
        setFormSellingRupees('');
        setFormStock('0');
        setFormAutoFilledNote(null);
        setFormError(null);
        lastAutoLookedUpBarcodeRef.current = '';
        barcodeFastStreakRef.current = 0;
        barcodeLastKeyTimeRef.current = 0;
        requestAnimationFrame(() => formBarcodeInputRef.current?.focus());
      } else {
        setIsFormOpen(false);
      }
    };

    const stampEditedReference = async () => {
      if (!formBarcode.trim()) return;
      await saveEditedBarcodeReferenceOffline(
        {
          barcode: formBarcode.trim(),
          name: formName.trim(),
          brand: formBrand.trim() || undefined,
          packSize: formPackSize.trim() || undefined,
          category: formCategory.trim() || 'General',
        },
        business.id,
      );
    };

    setIsSavingProduct(true);
    try {
      if (editingProduct) {
        await updateProduct(editingProduct.id, {
          name: formName.trim(),
          sku: skuValue,
          barcode: formBarcode.trim(),
          barcodeKind: formBarcode.trim() && formBarcodeKind !== 'auto' ? formBarcodeKind : undefined,
          category: formCategory.trim(),
          brand: formBrand.trim(),
          packSize: formPackSize.trim(),
          hsnSacCode: formHsnSac.trim(),
          ...(editingProduct.costHidden ? {} : { costPricePaise: costPaise }),
          mrpPaise,
          sellingPricePaise: sellingPaise,
          gstRateBps: Math.round(gstPct * 100),
          taxInclusive: formTaxInclusive,
          lowStockThreshold: lowThreshold,
          unit: formUnit,
        }, business.id);
        await stampEditedReference();
        toast.success(`Updated "${formName.trim()}"`);
        finishSaved();
      } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineCreateProduct({
          businessId: business.id,
          payload: createPayload,
        });
        toast.success(
          `Added "${formName.trim()}" offline`,
          'Queued for sync when back online.',
        );
        finishSaved();
      } else {
        await createProduct(business.id, createPayload);
        await stampEditedReference();
        toast.success(`Added "${formName.trim()}"`);
        finishSaved();
      }
    } catch (err: unknown) {
      if (!editingProduct && isNetworkSyncError(err)) {
        try {
          await enqueueOfflineCreateProduct({
            businessId: business.id,
            payload: createPayload,
          });
          toast.success(
            `Added "${formName.trim()}" offline`,
            'Connection lost — queued for sync.',
          );
          finishSaved();
          return;
        } catch (queueErr: unknown) {
          const queueMsg =
            queueErr instanceof Error
              ? queueErr.message
              : 'Offline storage unavailable.';
          setFormError(queueMsg);
          toast.error('Could not save product offline', queueMsg);
          return;
        }
      }
      const msg = err instanceof Error ? err.message : 'Failed to save product';
      setFormError(msg);
      toast.error('Could not save product', msg);
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveProductCore(false);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([PRODUCTS_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nexestate-products-template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileRead = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (text: string) => void,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setter(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleBulkImportProducts = async () => {
    if (!productsCsvText.trim()) {
      toast.error('No CSV data', 'Upload a CSV file or paste CSV rows first.');
      return;
    }
    setIsImportingProducts(true);
    setImportProductsResult(null);
    try {
      const result = await bulkImportProducts(business.id, {
        csvText: productsCsvText,
        mode: importMode,
        stockMode,
      });
      setImportProductsResult(result);
      toast.success(
        'Bulk import finished',
        `Created ${result.createdCount}, updated ${result.updatedCount}, skipped ${result.skippedCount}`,
      );
      if (result.createdCount > 0 || result.updatedCount > 0) {
        onRefresh();
      }
    } catch (err: unknown) {
      toast.error(
        'Bulk import failed',
        err instanceof Error ? err.message : 'Unable to process CSV.',
      );
    } finally {
      setIsImportingProducts(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Fast Scan-to-Add / Restock Bar (always ready, even for first product) */}
      <Card padding="sm" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <Barcode className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>Scan a barcode to add a product or restock</span>
          </div>
          <button
            type="button"
            onClick={() => setIsScannerAdvancedOpen((v) => !v)}
            aria-expanded={isScannerAdvancedOpen}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-zinc-800 bg-zinc-950 text-[11px] font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span>Scanner settings</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${isScannerAdvancedOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {isScannerAdvancedOpen && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2">
            <label
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer select-none transition-colors ${
                oneScanRestock
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
              title="When enabled, scanning an existing barcoded product immediately adds Qty to its stock"
            >
              <input
                type="checkbox"
                checked={oneScanRestock}
                onChange={(e) => setOneScanRestock(e.target.checked)}
                className="h-3 w-3 accent-amber-500 rounded"
              />
              <span>1-scan restock</span>
            </label>
            <button
              type="button"
              onClick={() => {
                setKeepScannerFocused((v) => {
                  const next = !v;
                  if (next) focusQuickScanInput();
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                keepScannerFocused
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {keepScannerFocused ? (
                <Lock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              ) : (
                <Unlock className="w-3 h-3 text-zinc-500" aria-hidden="true" />
              )}
              <span>{keepScannerFocused ? 'Auto-focus on' : 'Free focus'}</span>
            </button>
            <Badge variant="success">F2 Focus</Badge>
          </div>
        )}

        <form onSubmit={handleQuickScanSubmit} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <Input
            ref={quickScanInputRef}
            type="text"
            aria-label="Scan barcode to add or restock product"
            placeholder="Scan barcode here (new opens Add Product + auto-lookup; existing restocks)..."
            value={quickInvScan}
            onChange={(e) => handleQuickScanInputChange(e.target.value)}
            className="font-mono text-xs min-h-10 flex-1 min-w-[200px]"
          />
          <div className="flex items-center gap-1 shrink-0" title="Stock-in quantity when scanning existing items">
            <span className="text-[11px] font-medium text-zinc-400">Qty</span>
            <Input
              type="number"
              min={1}
              aria-label="Quick restock quantity"
              value={quickInvRestockQty}
              onChange={(e) => setQuickInvRestockQty(e.target.value)}
              className="w-16 text-center font-mono text-xs min-h-10 px-2 tabular-nums"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm" loading={isQuickScanBusy} className="shrink-0">
            <span>Go</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setCameraTarget('toolbar');
              setIsCameraOpen(true);
            }}
            className="shrink-0"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Scan</span>
          </Button>
        </form>
      </Card>

      {products.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No products in inventory yet"
          description={`Scan a barcode above, add products individually, or bulk import a CSV for ${business.name}.`}
          primaryAction={
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button variant="primary" size="md" onClick={() => openAddModal()}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add product</span>
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => openImportModal()}
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>Bulk import CSV</span>
              </Button>
            </div>
          }
        />
      ) : (
        <>
          {/* Controls & Low-Stock Summary */}
          <Card padding="sm" className="space-y-3">
            <div className="space-y-3">
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search
                      className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      aria-label="Search inventory products"
                      placeholder="Search name, SKU, barcode, brand, HSN..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-9 min-h-10 text-xs"
                    />
                  </div>

                  <Select
                    aria-label="Filter by category"
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="sm:w-44 min-h-10 text-xs"
                  >
                    <option value="All">All categories</option>
                    {categories
                      .filter((c) => c !== 'All')
                      .map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                  </Select>

                  <label className="inline-flex items-center gap-2 min-h-10 px-3 rounded-xl border border-zinc-800 bg-zinc-950/70 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyLowStock}
                      onChange={(e) => setOnlyLowStock(e.target.checked)}
                      className="accent-emerald-500 rounded"
                    />
                    <span>Low stock only</span>
                  </label>
              </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
                  {lowStockCount > 0 && (
                    <Badge variant="warning">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      <span className="tabular-nums">{lowStockCount} low stock</span>
                    </Badge>
                  )}
                  <Button variant="primary" size="sm" onClick={() => openAddModal()}>
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Add product</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const selected = products.filter((p) => selectedIds.has(p.id));
                      openLabelsModal(selected.length > 0 ? selected : filtered);
                    }}
                    title="Print A4 or 50x25mm thermal barcode shelf labels"
                  >
                    <Printer className="w-4 h-4" aria-hidden="true" />
                    <span>Print Labels</span>
                  </Button>
                  <button
                    type="button"
                    onClick={() => setIsInventoryAdvancedOpen((v) => !v)}
                    aria-expanded={isInventoryAdvancedOpen}
                    className="inline-flex items-center gap-1.5 min-h-9 px-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 hover:bg-zinc-900 text-[11px] font-medium text-zinc-300 transition-colors cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                    <span>Advanced</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${isInventoryAdvancedOpen ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              {isInventoryAdvancedOpen && (
                <div className="pt-2.5 border-t border-zinc-800/80 flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openImportModal()}
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>Import CSV</span>
                  </Button>
                </div>
              )}
            </div>

            <p className="text-[11px] leading-relaxed text-zinc-500">
              Purchase = your cost · Selling = customer price · GST = tax %. MRP = maximum
              retail price printed on the pack.
            </p>

            {selectedIds.size > 0 && (
              <div className="pt-2.5 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-zinc-300 font-medium tabular-nums">
                  {selectedIds.size} {selectedIds.size === 1 ? 'product' : 'products'} selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedIds(new Set())}
                  >
                    Clear selection
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      openLabelsModal(products.filter((p) => selectedIds.has(p.id)))
                    }
                  >
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Print Shelf Labels</span>
                  </Button>
                  {otherBusinesses.length > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openCopyModal(Array.from(selectedIds))}
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy to another business</span>
                    </Button>
                  )}
                </div>
              </div>
            )}
          </Card>

          {filtered.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No matching products"
              description="No products match your search or low-stock filter."
              primaryAction={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearchTerm('');
                    setSelectedCategory('All');
                    setOnlyLowStock(false);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <Card padding="none" className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-900/80 text-zinc-400 border-b border-zinc-800 font-medium">
                      <tr>
                        <th scope="col" className="py-3 pl-4 pr-2 w-8">
                          <input
                            type="checkbox"
                            aria-label="Select all visible products"
                            checked={
                              filtered.length > 0 &&
                              filtered.every((p) => selectedIds.has(p.id))
                            }
                            onChange={() =>
                              handleToggleSelectAllFiltered(filtered.map((p) => p.id))
                            }
                            className="h-4 w-4 accent-emerald-500 rounded cursor-pointer"
                          />
                        </th>
                        <th scope="col" className="py-3 px-4">Product</th>
                        <th scope="col" className="py-3 px-4">SKU / Barcode</th>
                        <th scope="col" className="py-3 px-4">Category / HSN</th>
                        <th scope="col" className="py-3 px-4 text-right">
                          <span className="inline-flex items-center justify-end gap-1">
                            Purchase
                            <InfoHint
                              label="About Purchase"
                              text="Purchase = your cost — what you paid your supplier for one unit."
                            />
                          </span>
                        </th>
                        <th scope="col" className="py-3 px-4 text-right">
                          <span className="inline-flex items-center justify-end gap-1">
                            MRP
                            <InfoHint
                              label="About MRP"
                              text="MRP = Maximum Retail Price printed on the pack — the highest price you may charge a customer."
                            />
                          </span>
                        </th>
                        <th scope="col" className="py-3 px-4 text-right">
                          <span className="inline-flex items-center justify-end gap-1">
                            Selling
                            <InfoHint
                              label="About Selling price"
                              text="Selling = the customer price you actually charge at the counter."
                            />
                          </span>
                        </th>
                        <th scope="col" className="py-3 px-4 text-right">
                          <span className="inline-flex items-center justify-end gap-1">
                            GST
                            <InfoHint
                              label="About GST"
                              text="GST = tax percentage on this product. 'incl' means tax is already in the price; 'excl' means it is added at billing."
                            />
                          </span>
                        </th>
                        <th scope="col" className="py-3 px-4 text-right">Stock</th>
                        <th scope="col" className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                      {filtered.map((p) => {
                        const isLow = p.currentStock <= p.lowStockThreshold;
                        const gstPct = (p.gstRateBps ?? 0) / 100;
                        const isSelected = selectedIds.has(p.id);
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/50 transition-colors">
                            <td className="py-3 pl-4 pr-2">
                              <input
                                type="checkbox"
                                aria-label={`Select ${p.name}`}
                                checked={isSelected}
                                disabled={isPendingSyncProduct(p)}
                                title={
                                  isPendingSyncProduct(p)
                                    ? 'Pending offline sync'
                                    : undefined
                                }
                                onChange={() => toggleProductSelection(p.id)}
                                className="h-4 w-4 accent-emerald-500 rounded cursor-pointer disabled:opacity-40"
                              />
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-zinc-100 flex flex-wrap items-center gap-1.5">
                                <span>{p.name}</span>
                                {isPendingSyncProduct(p) && (
                                  <Badge variant="warning">Pending sync</Badge>
                                )}
                              </div>
                              <div className="text-zinc-400">
                                {[p.brand, p.packSize, `Unit: ${p.unit}`]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <div>{p.sku}</div>
                              <div className="text-zinc-400">
                                {p.barcode ? `EAN: ${p.barcode}` : 'No barcode'}
                              </div>
                            </td>
                            <td className="py-3 px-4 space-y-1">
                              <div>
                                <Badge variant="neutral">{p.category}</Badge>
                              </div>
                              {p.hsnSacCode && (
                                <div className="font-mono text-[11px] text-zinc-400">
                                  HSN: {p.hsnSacCode}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-400">
                              {p.costHidden ? 'Hidden' : formatPaise(p.costPricePaise)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-400">
                              {p.mrpPaise !== null && p.mrpPaise !== undefined
                                ? formatPaise(p.mrpPaise)
                                : '—'}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-zinc-100">
                              {formatPaise(p.sellingPricePaise)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                              {gstPct > 0 ? (
                                <span>
                                  {gstPct}% {p.taxInclusive === false ? 'excl' : 'incl'}
                                </span>
                              ) : (
                                <span className="text-zinc-500">0%</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <Badge variant={isLow ? 'danger' : 'success'}>
                                <span className="tabular-nums">
                                  {p.currentStock} {p.unit}
                                </span>
                              </Badge>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openLabelsModal([p])}
                                  title="Print barcode shelf label"
                                >
                                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Labels</span>
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openEditModal(p)}
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Edit</span>
                                </Button>
                                {otherBusinesses.length > 0 && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => openCopyModal([p.id])}
                                    title="Copy product to another business"
                                  >
                                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Copy</span>
                                  </Button>
                                )}
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => openAdjustModal(p)}
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Adjust</span>
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Mobile Cards */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {filtered.map((p) => {
                  const isLow = p.currentStock <= p.lowStockThreshold;
                  const gstPct = (p.gstRateBps ?? 0) / 100;
                  const isSelected = selectedIds.has(p.id);
                  return (
                    <Card key={p.id} padding="sm" className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            aria-label={`Select ${p.name}`}
                            checked={isSelected}
                            disabled={isPendingSyncProduct(p)}
                            title={
                              isPendingSyncProduct(p)
                                ? 'Pending offline sync'
                                : undefined
                            }
                            onChange={() => toggleProductSelection(p.id)}
                            className="mt-1 h-4 w-4 accent-emerald-500 rounded shrink-0 disabled:opacity-40"
                          />
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-zinc-100 truncate">
                              {p.name}
                            </h3>
                            <p className="text-xs font-mono text-zinc-400 mt-0.5">
                              {p.sku}
                              {p.barcode ? ` · ${p.barcode}` : ''}
                            </p>
                            {(p.brand || p.packSize || p.hsnSacCode) && (
                              <p className="text-[11px] text-zinc-400 mt-0.5">
                                {[p.brand, p.packSize, p.hsnSacCode ? `HSN ${p.hsnSacCode}` : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </div>
                        </div>
                        <Badge variant={isLow ? 'danger' : 'success'}>
                          <span className="tabular-nums">
                            {p.currentStock} {p.unit}
                          </span>
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/70 text-xs">
                        <div className="flex flex-wrap items-center gap-2.5 tabular-nums font-mono">
                          <span className="text-zinc-400">
                            Cost {p.costHidden ? 'Hidden' : formatPaise(p.costPricePaise)}
                          </span>
                          {p.mrpPaise !== null && p.mrpPaise !== undefined && (
                            <span className="text-zinc-400">
                              MRP {formatPaise(p.mrpPaise)}
                            </span>
                          )}
                          <span className="font-semibold text-zinc-100">
                            Sell {formatPaise(p.sellingPricePaise)}
                          </span>
                          {gstPct > 0 && <span className="text-zinc-400">GST {gstPct}%</span>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openLabelsModal([p])}
                          >
                            Labels
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(p)}
                          >
                            Edit
                          </Button>
                          {otherBusinesses.length > 0 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openCopyModal([p.id])}
                            >
                              Copy
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openAdjustModal(p)}
                          >
                            Adjust
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      {/* Traceable Stock Movements, Purchases & Wastage Log */}
      <Card padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Stock movements, purchases &amp; wastage log
            </h3>
            <p className="text-xs text-zinc-400">
              Audit trail of purchases, POS/recipe deductions, wastage, damage, and manual stock counts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select
              aria-label="Filter stock movements"
              value={txFilterType}
              onChange={(e) =>
                setTxFilterType(e.target.value as 'ALL' | InventoryTransactionType)
              }
              className="text-xs min-h-8"
            >
              <option value="ALL">All movements</option>
              <option value="STOCK_IN">Purchases / Stock in</option>
              <option value="STOCK_OUT">Sales / Recipe deductions</option>
              <option value="WASTAGE">Wastage / Spoilage</option>
              <option value="DAMAGE">Damage</option>
              <option value="ADJUSTMENT">Manual adjustments</option>
            </Select>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadTransactions()}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {txLoading ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : transactions.length === 0 ? (
          <div className="py-6 text-center text-xs text-zinc-400 border border-dashed border-zinc-800 rounded-xl">
            No stock movements recorded for this filter yet.
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/40 max-h-72 overflow-y-auto text-xs">
            {transactions.map((tx) => {
              const badgeVariant =
                tx.type === 'STOCK_IN'
                  ? 'success'
                  : tx.type === 'WASTAGE' || tx.type === 'DAMAGE'
                    ? 'danger'
                    : 'neutral';
              const signed = tx.quantity > 0 ? `+${tx.quantity}` : `${tx.quantity}`;
              return (
                <div
                  key={tx.id}
                  className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-zinc-100 truncate">
                        {tx.productName || 'Product'}
                      </span>
                      <Badge variant={badgeVariant}>{tx.type}</Badge>
                      {tx.supplierName && (
                        <span className="text-[11px] text-zinc-400">
                          Supplier: {tx.supplierName}
                        </span>
                      )}
                      {tx.referenceId && (
                        <span className="font-mono text-[11px] text-zinc-400">
                          Ref: {tx.referenceId}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {tx.notes || 'Stock movement'}
                      {!tx.costHidden &&
                      tx.unitCostPaise !== null &&
                      tx.unitCostPaise !== undefined
                        ? ` · Unit cost ${formatPaise(tx.unitCostPaise)}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                    <span
                      className={`font-semibold ${
                        tx.quantity > 0 ? 'text-emerald-400' : 'text-rose-300'
                      }`}
                    >
                      {signed} {tx.unit ?? ''}
                    </span>
                    <span className="text-zinc-400">
                      Bal: {tx.balanceAfter} {tx.unit ?? ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(adjustingProduct)}
        onClose={() => setAdjustingProduct(null)}
        title="Adjust stock"
        description={
          adjustingProduct
            ? `${adjustingProduct.name} · Current stock: ${adjustingProduct.currentStock} ${adjustingProduct.unit}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setAdjustingProduct(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="adjust-stock-form"
              variant="primary"
              size="md"
              loading={isAdjusting}
            >
              Update stock
            </Button>
          </>
        }
      >
        <form id="adjust-stock-form" onSubmit={handleAdjustSubmit} className="space-y-4">
          {adjustError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{adjustError}</span>
            </div>
          )}

          <Field label="Movement Type" required>
            <Select
              value={adjustType}
              onChange={(e) => {
                const nextType = e.target.value as
                  | 'SET_EXACT'
                  | 'STOCK_IN'
                  | 'STOCK_OUT'
                  | 'DAMAGE'
                  | 'WASTAGE';
                setAdjustType(nextType);
                if (nextType === 'SET_EXACT' && adjustingProduct) {
                  setAdjustDelta(String(adjustingProduct.currentStock));
                } else if (adjustType === 'SET_EXACT') {
                  setAdjustDelta('10');
                }
                if (adjustError) setAdjustError(null);
              }}
            >
              <option value="SET_EXACT">Set exact physical stock (fix typo / audit)</option>
              <option value="STOCK_IN">Stock in (restock / purchase)</option>
              <option value="STOCK_OUT">Stock out (transfer / removal)</option>
              <option value="WASTAGE">Wastage / spoilage / kitchen shrink</option>
              <option value="DAMAGE">Damaged or expired goods</option>
            </Select>
          </Field>

          {adjustType === 'STOCK_IN' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Supplier Name (optional)">
                <Input
                  type="text"
                  placeholder="e.g. Coorg Roasters"
                  value={adjustSupplierName}
                  onChange={(e) => setAdjustSupplierName(e.target.value)}
                />
              </Field>
              <Field label="Purchase Unit Cost (₹, optional)">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  className="font-mono tabular-nums"
                  value={adjustUnitCostRupees}
                  onChange={(e) => setAdjustUnitCostRupees(e.target.value)}
                />
              </Field>
            </div>
          )}

          {adjustType !== 'SET_EXACT' && (
            <Field label="Invoice / Batch Reference (optional)">
              <Input
                type="text"
                placeholder={
                  adjustType === 'STOCK_IN'
                    ? 'e.g. INV-2026-041'
                    : 'e.g. Morning spill / Batch #4'
                }
                value={adjustReferenceId}
                onChange={(e) => setAdjustReferenceId(e.target.value)}
              />
            </Field>
          )}

          <Field
            label={adjustType === 'SET_EXACT' ? 'Actual Physical Stock Count' : 'Quantity'}
            required
          >
            <Input
              type="number"
              min={adjustType === 'SET_EXACT' ? '0' : '1'}
              required
              autoFocus
              className="font-mono tabular-nums"
              value={adjustDelta}
              onChange={(e) => {
                setAdjustDelta(e.target.value);
                if (adjustError) setAdjustError(null);
              }}
            />
          </Field>

          {adjustType === 'SET_EXACT' && adjustingProduct && (() => {
            const target = parseInt(adjustDelta, 10);
            if (Number.isNaN(target) || target < 0) return null;
            const diff = target - adjustingProduct.currentStock;
            return (
              <div className="p-2.5 rounded-xl border border-zinc-800 bg-zinc-950 text-xs flex items-center justify-between font-mono tabular-nums">
                <span className="text-zinc-400">
                  {adjustingProduct.currentStock} → {target} {adjustingProduct.unit}
                </span>
                <span
                  className={
                    diff > 0
                      ? 'text-emerald-400 font-semibold'
                      : diff < 0
                        ? 'text-amber-400 font-semibold'
                        : 'text-zinc-500'
                  }
                >
                  {diff > 0 ? `+${diff}` : diff}
                </span>
              </div>
            );
          })()}

          <Field label="Reason / notes">
            <Input
              type="text"
              placeholder={
                adjustType === 'SET_EXACT'
                  ? 'e.g. Opening stock typo correction'
                  : 'e.g. New delivery from distributor'
              }
              value={adjustNotes}
              onChange={(e) => setAdjustNotes(e.target.value)}
            />
          </Field>
        </form>
      </Modal>

      {/* Add / Edit Product Modal */}
      <Modal
        open={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={
          editingProduct
            ? `Edit ${editingProduct.name}`
            : `Add product to ${business.name}`
        }
        size="lg"
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <Button variant="secondary" size="md" onClick={() => setIsFormOpen(false)}>
              Cancel
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              {!editingProduct && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  loading={isSavingProduct}
                  onClick={() => void saveProductCore(true)}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Save &amp; add next</span>
                </Button>
              )}
              <Button
                type="submit"
                form="product-upsert-form"
                variant="primary"
                size="md"
                loading={isSavingProduct}
              >
                {editingProduct ? 'Save changes' : 'Save product'}
              </Button>
            </div>
          </div>
        }
      >
        <form id="product-upsert-form" onSubmit={handleSaveProduct} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {formAutoFilledNote && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{formAutoFilledNote}</span>
            </div>
          )}

          {duplicateBarcodeProduct && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>
                Barcode already exists in inventory:{' '}
                <strong className="font-semibold text-amber-100">
                  {duplicateBarcodeProduct.name}
                </strong>{' '}
                ({duplicateBarcodeProduct.currentStock} {duplicateBarcodeProduct.unit} in stock)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => openEditModal(duplicateBarcodeProduct)}
                >
                  Edit item
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setIsFormOpen(false);
                    setAdjustingProduct(duplicateBarcodeProduct);
                    setAdjustType('STOCK_IN');
                    setAdjustDelta('10');
                    setAdjustNotes('Quick scan stock in');
                    setAdjustError(null);
                  }}
                >
                  Restock
                </Button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-6">
              <Field label="Barcode (EAN / UPC)">
                <div className="flex gap-2">
                  <Input
                    ref={formBarcodeInputRef}
                    placeholder="Scan or type e.g. 8901063012999"
                    className="font-mono"
                    value={formBarcode}
                    onChange={(e) => handleBarcodeInputChange(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleGenerateInternalBarcode}
                    title="Generate internal 200... EAN-13 barcode"
                    className="shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Generate</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={isLookingUpRef}
                    onClick={handleLookupBarcodeReference}
                    className="shrink-0"
                  >
                    <Barcode className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Lookup</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setCameraTarget('form');
                      setIsCameraOpen(true);
                    }}
                    title="Scan barcode with camera"
                    className="shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Barcode type">
                <Select
                  value={formBarcodeKind}
                  disabled={!formBarcode.trim()}
                  onChange={(e) =>
                    setFormBarcodeKind(e.target.value as 'auto' | BarcodeKind)
                  }
                >
                  <option value="auto">Auto-detect</option>
                  <option value="gtin">Real GTIN (shared catalog)</option>
                  <option value="custom">Custom (private)</option>
                </Select>
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="SKU Code (auto if blank)" required={Boolean(editingProduct)}>
                <Input
                  required={Boolean(editingProduct)}
                  placeholder="Auto-generated if blank"
                  className="font-mono"
                  value={formSku}
                  onChange={(e) => setFormSku(e.target.value)}
                />
              </Field>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <Field label="Product Name" required>
                <Input
                  ref={formNameInputRef}
                  required
                  placeholder="e.g. Britannia Bourbon 150g"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Brand">
                <Input
                  placeholder="e.g. Britannia"
                  value={formBrand}
                  onChange={(e) => setFormBrand(e.target.value)}
                />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Pack Size">
                <Input
                  placeholder="e.g. 150g"
                  value={formPackSize}
                  onChange={(e) => setFormPackSize(e.target.value)}
                />
              </Field>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Category" required>
              <Input
                required
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
              />
            </Field>
            <Field label="Unit" required>
              <Select value={formUnit} onChange={(e) => setFormUnit(e.target.value)}>
                <option value="packet">packet</option>
                <option value="piece">piece</option>
                <option value="plate">plate</option>
                <option value="pack">pack</option>
                <option value="can">can</option>
                <option value="bottle">bottle</option>
                <option value="kg">kg</option>
                <option value="litre">litre</option>
              </Select>
            </Field>
            <Field label="HSN / SAC Code">
              <Input
                placeholder="e.g. 19053100"
                className="font-mono"
                value={formHsnSac}
                onChange={(e) => setFormHsnSac(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Field
              label="Purchase / Cost (₹)"
              required={!editingProduct?.costHidden}
            >
              {editingProduct?.costHidden ? (
                <div className="h-10 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 flex items-center text-xs text-zinc-400">
                  Hidden by workspace policy
                </div>
              ) : (
                <Input
                  ref={formCostInputRef}
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="22.00"
                  className="font-mono tabular-nums"
                  value={formCostRupees}
                  onChange={(e) => setFormCostRupees(e.target.value)}
                />
              )}
            </Field>
            <Field label="MRP (₹)">
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="30.00"
                className="font-mono tabular-nums"
                value={formMrpRupees}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormMrpRupees(val);
                  if (!formSellingRupees || formSellingRupees === formMrpRupees) {
                    setFormSellingRupees(val);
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
                placeholder="30.00"
                className="font-mono tabular-nums font-semibold"
                value={formSellingRupees}
                onChange={(e) => setFormSellingRupees(e.target.value)}
              />
            </Field>
            <Field label="GST %">
              <Select
                value={
                  GST_SLAB_OPTIONS.some((o) => o.value === formGstPercent)
                    ? formGstPercent
                    : 'custom'
                }
                onChange={(e) => {
                  if (e.target.value !== 'custom') setFormGstPercent(e.target.value);
                }}
              >
                {GST_SLAB_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            {!editingProduct && (
              <Field label="Opening Stock">
                <Input
                  type="number"
                  min="0"
                  className="font-mono tabular-nums"
                  value={formStock}
                  onChange={(e) => setFormStock(e.target.value)}
                />
              </Field>
            )}
            <Field label="Low Stock Alert">
              <Input
                type="number"
                min="0"
                className="font-mono tabular-nums"
                value={formLowStockThreshold}
                onChange={(e) => setFormLowStockThreshold(e.target.value)}
              />
            </Field>
            <label className="inline-flex items-center gap-2 pt-5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={formTaxInclusive}
                onChange={(e) => setFormTaxInclusive(e.target.checked)}
                className="h-4 w-4 accent-emerald-500 rounded"
              />
              <span>Price is GST-inclusive (standard MRP retail)</span>
            </label>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        title="Bulk CSV Import"
        description={`Import catalog products for ${business.name}.`}
        size="lg"
        footer={
          <div className="w-full flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => setIsImportOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              loading={isImportingProducts}
              disabled={!productsCsvText.trim()}
              onClick={handleBulkImportProducts}
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>Import {productsCsvPreview.totalRows || ''} products</span>
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs">
            <div className="text-zinc-300">
              Columns: <span className="font-mono text-zinc-400">name, sku, barcode, barcode_kind, category, unit, brand, pack_size, cost_price_rupees, mrp_rupees, selling_price_rupees, gst_percent, tax_inclusive, hsn_sac_code, current_stock, low_stock_threshold</span>
            </div>
            <Button variant="secondary" size="sm" onClick={handleDownloadTemplate}>
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download template</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Upload CSV / TSV file">
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                onChange={(e) => handleFileRead(e, setProductsCsvText)}
                className="block w-full text-xs text-zinc-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-zinc-700 file:bg-zinc-900 file:text-zinc-200 file:cursor-pointer"
              />
            </Field>
            <Field label="Duplicate SKU mode">
              <Select
                value={importMode}
                onChange={(e) =>
                  setImportMode(e.target.value as 'upsert' | 'skip_existing')
                }
              >
                <option value="upsert">Create new &amp; update existing</option>
                <option value="skip_existing">Create new only (skip existing)</option>
              </Select>
            </Field>
            <Field label="Existing SKU stock">
              <Select
                value={stockMode}
                onChange={(e) => setStockMode(e.target.value as 'set' | 'add')}
              >
                <option value="set">Replace stock with CSV value</option>
                <option value="add">Add CSV quantity to stock</option>
              </Select>
            </Field>
          </div>

          <Field label="Or paste CSV content">
            <Textarea
              rows={5}
              placeholder={PRODUCTS_CSV_TEMPLATE.trim()}
              className="font-mono text-[11px]"
              value={productsCsvText}
              onChange={(e) => setProductsCsvText(e.target.value)}
            />
          </Field>

          {productsCsvPreview.totalRows > 0 && (
            <div className="space-y-2">
              <div className="text-xs text-zinc-400">
                Previewing first {productsCsvPreview.rows.length} of{' '}
                <span className="font-semibold text-zinc-200 tabular-nums">
                  {productsCsvPreview.totalRows}
                </span>{' '}
                row(s). Missing names/brands/categories with a known barcode will auto-fill from{' '}
                <span className="font-mono text-zinc-300">barcode_reference</span>.
              </div>
              <div className="overflow-x-auto rounded-xl border border-zinc-800">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                    <tr>
                      {productsCsvPreview.headers.slice(0, 8).map((h) => (
                        <th key={h} className="py-2 px-2.5 font-mono">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-zinc-200">
                    {productsCsvPreview.rows.map((r, idx) => (
                      <tr key={idx}>
                        {productsCsvPreview.headers.slice(0, 8).map((h) => (
                          <td key={h} className="py-1.5 px-2.5 font-mono truncate max-w-[140px]">
                            {r[h] || '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {importProductsResult && (
            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-medium text-zinc-100">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Processed {importProductsResult.totalRows} row(s):</span>
                <Badge variant="success">{importProductsResult.createdCount} created</Badge>
                <Badge variant="accent">{importProductsResult.updatedCount} updated</Badge>
                <Badge variant="neutral">{importProductsResult.skippedCount} skipped</Badge>
                {importProductsResult.failedCount > 0 && (
                  <Badge variant="danger">{importProductsResult.failedCount} failed</Badge>
                )}
              </div>
              {importProductsResult.errors.length > 0 && (
                <div className="max-h-32 overflow-y-auto space-y-1 text-rose-300 font-mono text-[11px] pt-1">
                  {importProductsResult.errors.map((err, i) => (
                    <div key={i}>
                      Row {err.rowNumber}
                      {err.sku ? ` [${err.sku}]` : ''}: {err.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      <CameraBarcodeModal
        open={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onDetected={(code) => {
          if (cameraTarget === 'toolbar') {
            setIsCameraOpen(false);
            void handleToolbarBarcodeScan(code);
          } else {
            handleScannedBarcodeForForm(code);
          }
        }}
        mode="single"
        title="Scan product barcode"
        description="Capture a barcode to auto-fill product details or restock inventory."
      />

      {/* Copy Products to Another Business Modal */}
      <Modal
        open={isCopyOpen}
        onClose={() => setIsCopyOpen(false)}
        title="Copy products to another business"
        description={`Copy ${copyProductIds.length} selected ${copyProductIds.length === 1 ? 'product' : 'products'} from ${business.name} with the same SKU, barcode, pricing, and GST setup.`}
        size="md"
        footer={
          <div className="w-full flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => setIsCopyOpen(false)}>
              Close
            </Button>
            <Button
              type="submit"
              form="copy-products-form"
              variant="primary"
              loading={isCopying}
              disabled={!copyTargetBusinessId || copyProductIds.length === 0}
            >
              <Copy className="w-4 h-4" aria-hidden="true" />
              <span>Copy {copyProductIds.length} {copyProductIds.length === 1 ? 'product' : 'products'}</span>
            </Button>
          </div>
        }
      >
        <form id="copy-products-form" onSubmit={handleCopySubmit} className="space-y-4">
          <Field label="Destination business" required>
            <Select
              value={copyTargetBusinessId}
              onChange={(e) => setCopyTargetBusinessId(e.target.value)}
            >
              {otherBusinesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.spaceName ? ` (${b.spaceName})` : ''}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="If SKU or barcode already exists in destination">
            <Select
              value={copyOnConflict}
              onChange={(e) => setCopyOnConflict(e.target.value as 'skip' | 'update')}
            >
              <option value="skip">Skip existing (keep destination prices &amp; stock)</option>
              <option value="update">Update existing SKU details &amp; prices (keep stock)</option>
            </Select>
          </Field>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-800 bg-zinc-950/70 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={copyStock}
              onChange={(e) => setCopyStock(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-500 rounded"
            />
            <div>
              <div className="font-medium text-zinc-200">
                Also copy current stock quantities
              </div>
              <div className="text-zinc-400 mt-0.5">
                Leave unchecked to start destination stock at 0 (recommended so stock is not double-counted across stores).
              </div>
            </div>
          </label>

          {copyResult && (
            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-medium text-zinc-100">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Result for {copyResult.targetBusinessName}:</span>
                <Badge variant="success">{copyResult.copiedCount} copied</Badge>
                <Badge variant="accent">{copyResult.updatedCount} updated</Badge>
                <Badge variant="neutral">{copyResult.skippedCount} skipped</Badge>
                {copyResult.failedCount > 0 && (
                  <Badge variant="danger">{copyResult.failedCount} failed</Badge>
                )}
              </div>
              {copyResult.errors.length > 0 && (
                <div className="max-h-28 overflow-y-auto space-y-1 text-rose-300 font-mono text-[11px]">
                  {copyResult.errors.map((err, i) => (
                    <div key={i}>
                      {err.sku ? `[${err.sku}] ` : ''}
                      {err.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>
      </Modal>

      <BarcodeLabelModal
        open={Boolean(labelModalProducts)}
        business={business}
        products={labelModalProducts ?? []}
        onClose={() => setLabelModalProducts(null)}
      />
    </div>
  );
}
