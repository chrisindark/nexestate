'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Briefcase,
  KeyRound,
  Lock,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import type {
  Business,
  FinanceAccount,
  OtcItem,
  PosCashier,
  PosCashierSettings,
  PosShift,
  PrintableReceipt,
  Product,
  Space,
} from '@nexestate/types';
import {
  fetchBusinesses,
  fetchFinanceAccounts,
  fetchOtcItems,
  fetchPosCashiers,
  fetchPosShifts,
  fetchProducts,
  fetchSpaces,
  clearPosCashierSession,
  getPosCashierSession,
  lockPosCashier,
} from '@nexestate/api-client';
import { useAuth } from '@nexestate/auth';
import { BusinessProfileModal } from './BusinessProfileModal';
import { CashierPinModal } from './CashierPinModal';
import { CashiersManageModal } from './CashiersManageModal';
import { CustomerCreditModal } from './CustomerCreditModal';
import { OfflineSyncModal } from './OfflineSyncModal';
import { PosShiftModal } from './PosShiftModal';
import { PrintableReceiptModal } from './PrintableReceiptModal';
import {
  cacheBusinessOtcItems,
  cacheBusinessProducts,
  flushOfflineQueue,
  listOfflineQueue,
  loadCachedBusinessOtcItems,
  loadCachedBusinessProducts,
  syncBarcodeReferenceCatalogToIdb,
} from '../lib/offline-pos';
import { PosToolbar, type PosWorkspaceTab } from './PosToolbar';
import { PosView } from './PosView';
import { PosOrdersView } from './PosOrdersView';
import { InventoryView } from './InventoryView';
import { ExpensesView } from './ExpensesView';
import {
  Button,
  EmptyState,
  LinkButton,
  Skeleton,
} from '@nexestate/ui';

const POS_BUSINESS_STORAGE_KEY = 'nexestate:pos:businessId';

function parseTabParam(raw: string | null): PosWorkspaceTab {
  if (raw === 'orders' || raw === 'inventory' || raw === 'expenses') {
    return raw;
  }
  return 'pos';
}

export interface PosWorkspaceClientProps {
  routeBusinessId?: string;
  basePath?: string;
  checkoutPath?: string;
  businessesHref?: string;
  helpHref?: string;
}

export function PosWorkspaceClient({
  routeBusinessId,
  basePath = '/pos',
  checkoutPath = '/pos/checkout',
  businessesHref = '/businesses',
  helpHref = '/help',
}: PosWorkspaceClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile } = useAuth();
  const newAction = searchParams.get('new');
  const activeTab: PosWorkspaceTab =
    newAction === 'product'
      ? 'inventory'
      : parseTabParam(searchParams.get('tab'));

  const normalizedBasePath =
    basePath === '/' ? '' : basePath.replace(/\/+$/, '');

  const buildBusinessRoute = useCallback(
    (businessId: string, tab: PosWorkspaceTab = 'pos') => {
      const prefix = normalizedBasePath
        ? `${normalizedBasePath}/${encodeURIComponent(businessId)}`
        : `/${encodeURIComponent(businessId)}`;
      return tab !== 'pos' ? `${prefix}?tab=${tab}` : prefix;
    },
    [normalizedBasePath],
  );

  const propertiesEnabled =
    !profile ||
    !Array.isArray(profile.enabledModules) ||
    profile.enabledModules.length === 0 ||
    profile.enabledModules.includes('properties');

  const canManageAnyBusiness = Boolean(
    !profile?.role ||
      profile.role === 'owner' ||
      profile.scopes?.some(
        (s) =>
          ['businesses', 'pos', 'lodge', 'dormitory', 'finance'].includes(s.module) &&
          s.scopeType === 'organization' &&
          s.accessLevel === 'manage',
      ),
  );

  const canManageSelectedBusiness = Boolean(
    canManageAnyBusiness ||
      (routeBusinessId &&
        profile?.scopes?.some(
          (s) =>
            ['businesses', 'pos', 'lodge', 'dormitory', 'finance'].includes(s.module) &&
            s.accessLevel === 'manage' &&
            s.scopeType === 'business' &&
            s.scopeId === routeBusinessId,
        )),
  );

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [otcItems, setOtcItems] = useState<OtcItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isShopModalOpen, setIsShopModalOpen] = useState<boolean>(false);
  const [shopModalBusiness, setShopModalBusiness] = useState<Business | null>(null);
  const [cashiers, setCashiers] = useState<PosCashier[]>([]);
  const [cashierSettings, setCashierSettings] = useState<PosCashierSettings | null>(null);
  const [activeCashier, setActiveCashier] = useState<PosCashier | null>(null);
  const [isCashierPinOpen, setIsCashierPinOpen] = useState<boolean>(false);
  const [isManageCashiersOpen, setIsManageCashiersOpen] = useState<boolean>(false);
  const [isCustomersOpen, setIsCustomersOpen] = useState<boolean>(false);
  // undefined = not loaded yet (or load failed); null = known no open shift.
  const [activeShift, setActiveShift] = useState<PosShift | null | undefined>(
    undefined,
  );
  const shiftLoadGenerationRef = useRef(0);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [offlinePendingCount, setOfflinePendingCount] = useState<number>(0);
  const [offlineConflictCount, setOfflineConflictCount] = useState<number>(0);
  const [isOfflineSyncOpen, setIsOfflineSyncOpen] = useState<boolean>(false);
  const [offlineReceiptPreview, setOfflineReceiptPreview] =
    useState<PrintableReceipt | null>(null);
  const catalogSyncedRef = useRef(false);

  const loadInitial = useCallback(async () => {
    setIsLoading(true);
    setApiError(null);
    try {
      const [bizList, spaceList, accList] = await Promise.all([
        fetchBusinesses(),
        propertiesEnabled
          ? fetchSpaces().catch(() => [] as Space[])
          : Promise.resolve([] as Space[]),
        fetchFinanceAccounts().catch(() => [] as FinanceAccount[]),
      ]);
      setBusinesses(bizList);
      setSpaces(spaceList);
      setFinanceAccounts(accList);

      if (!routeBusinessId && bizList.length > 0) {
        const savedId =
          typeof window !== 'undefined'
            ? window.localStorage.getItem(POS_BUSINESS_STORAGE_KEY) || ''
            : '';
        const targetId =
          savedId && bizList.some((b) => b.id === savedId)
            ? savedId
            : bizList[0].id;
        const targetRoute = buildBusinessRoute(targetId, activeTab);
        router.replace(
          newAction === 'product'
            ? `${targetRoute}${targetRoute.includes('?') ? '&' : '?'}new=product`
            : targetRoute,
        );
      }
    } catch (err: unknown) {
      setApiError(
        err instanceof Error
          ? err.message
          : 'Unable to load businesses for POS right now.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    routeBusinessId,
    activeTab,
    newAction,
    router,
    propertiesEnabled,
    buildBusinessRoute,
  ]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const currentBusiness = useMemo(() => {
    if (!routeBusinessId) return undefined;
    return businesses.find((b) => b.id === routeBusinessId);
  }, [businesses, routeBusinessId]);

  const productsGenerationRef = useRef(0);
  const otcGenerationRef = useRef(0);
  const offlineStatusGenerationRef = useRef(0);
  const currentBusinessIdRef = useRef<string>('');
  const lastCatalogBusinessRef = useRef<string>('');

  const loadProducts = useCallback(async (bId: string) => {
    if (!bId) return;
    const generation = ++productsGenerationRef.current;
    try {
      const prods = await fetchProducts(bId);
      const merged = await cacheBusinessProducts(bId, prods);
      if (generation !== productsGenerationRef.current) return;
      setProducts(merged);
    } catch {
      const cached = await loadCachedBusinessProducts(bId);
      if (generation !== productsGenerationRef.current) return;
      setProducts(cached);
    }
  }, []);

  const loadOtcItems = useCallback(async (bId: string) => {
    if (!bId) return;
    const generation = ++otcGenerationRef.current;
    try {
      const items = await fetchOtcItems(bId);
      await cacheBusinessOtcItems(bId, items);
      if (generation !== otcGenerationRef.current) return;
      setOtcItems(items);
    } catch {
      const cached = await loadCachedBusinessOtcItems(bId);
      if (generation !== otcGenerationRef.current) return;
      setOtcItems(cached);
    }
  }, []);

  const refreshOfflineStatus = useCallback(async (bId: string) => {
    if (!bId) {
      setOfflinePendingCount(0);
      setOfflineConflictCount(0);
      return;
    }
    const generation = ++offlineStatusGenerationRef.current;
    const q = await listOfflineQueue(bId);
    if (generation !== offlineStatusGenerationRef.current) return;
    if (currentBusinessIdRef.current && currentBusinessIdRef.current !== bId) {
      return;
    }
    const conflicts = q.filter((item) => item.status === 'conflict').length;
    setOfflineConflictCount(conflicts);
    setOfflinePendingCount(q.length - conflicts);
  }, []);

  const loadCashierContext = useCallback(async (bId: string) => {
    if (!bId) return;
    const saved = getPosCashierSession(bId);
    setActiveCashier(saved?.cashier ?? null);
    try {
      const res = await fetchPosCashiers(bId);
      setCashiers(res.cashiers);
      setCashierSettings(res.settings);
      if (saved?.cashier) {
        const fresh = res.cashiers.find(
          (c) => c.id === saved.cashier.id && c.isActive,
        );
        if (fresh) {
          setActiveCashier(fresh);
        } else {
          setActiveCashier(null);
          await lockPosCashier(bId);
        }
      }
    } catch {
      setCashiers([]);
      setCashierSettings(null);
    }
  }, []);

  const loadActiveShift = useCallback(async (bId: string) => {
    if (!bId) return;
    const generation = ++shiftLoadGenerationRef.current;
    try {
      const res = await fetchPosShifts(bId, { limit: 1 });
      if (generation !== shiftLoadGenerationRef.current) return;
      setActiveShift(res.activeShift);
    } catch {
      if (generation !== shiftLoadGenerationRef.current) return;
      // Unknown is not "no shift": leave state unset rather than showing a
      // different business's shift or a false Open Shift affordance.
      setActiveShift(undefined);
    }
  }, []);

  useEffect(() => {
    if (!currentBusiness) {
      currentBusinessIdRef.current = '';
      setProducts([]);
      setOtcItems([]);
      setCashiers([]);
      setCashierSettings(null);
      setActiveCashier(null);
      setActiveShift(undefined);
      return;
    }

    currentBusinessIdRef.current = currentBusiness.id;
    // Clear the previous business's catalog synchronously so its products
    // can never be scanned into the new business's bill while loading.
    if (lastCatalogBusinessRef.current !== currentBusiness.id) {
      lastCatalogBusinessRef.current = currentBusiness.id;
      setProducts([]);
      setOtcItems([]);
    }

    if (typeof window !== 'undefined') {
      window.localStorage.setItem(POS_BUSINESS_STORAGE_KEY, currentBusiness.id);
    }

    void loadCashierContext(currentBusiness.id);
    void loadActiveShift(currentBusiness.id);
    void refreshOfflineStatus(currentBusiness.id);

    // Flush any queue left over from a previous session on a
    // connectivity-restored cold start.
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void flushOfflineQueue(currentBusiness.id, {
        onQueueChanged: () =>
          void refreshOfflineStatus(currentBusiness.id),
      }).then(() => {
        if (currentBusinessIdRef.current !== currentBusiness.id) return;
        void loadProducts(currentBusiness.id);
        void loadActiveShift(currentBusiness.id);
      });
    }

    if (!catalogSyncedRef.current && (typeof navigator === 'undefined' || navigator.onLine)) {
      catalogSyncedRef.current = true;
      void syncBarcodeReferenceCatalogToIdb().catch(() => {
        catalogSyncedRef.current = false;
      });
    }

    let active = true;
    const businessId = currentBusiness.id;
    void (async () => {
      const [prodRes, otcRes] = await Promise.allSettled([
        fetchProducts(businessId),
        fetchOtcItems(businessId),
      ]);
      if (!active) return;
      if (prodRes.status === 'fulfilled') {
        const merged = await cacheBusinessProducts(businessId, prodRes.value);
        if (active) setProducts(merged);
      } else {
        const cached = await loadCachedBusinessProducts(businessId);
        if (active) setProducts(cached);
      }
      if (!active) return;
      if (otcRes.status === 'fulfilled') {
        await cacheBusinessOtcItems(businessId, otcRes.value);
        if (active) setOtcItems(otcRes.value);
      } else {
        const cached = await loadCachedBusinessOtcItems(businessId);
        if (active) setOtcItems(cached);
      }
    })();

    return () => {
      active = false;
    };
  }, [currentBusiness, loadCashierContext, loadActiveShift, loadProducts, refreshOfflineStatus]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
      if (currentBusiness) {
        const bId = currentBusiness.id;
        void flushOfflineQueue(bId, {
          onQueueChanged: () => void refreshOfflineStatus(bId),
        }).then(() => {
          if (currentBusinessIdRef.current !== bId) return;
          void loadProducts(bId);
          void loadActiveShift(bId);
          void refreshOfflineStatus(bId);
        });
        if (!catalogSyncedRef.current) {
          catalogSyncedRef.current = true;
          void syncBarcodeReferenceCatalogToIdb().catch(() => {
            catalogSyncedRef.current = false;
          });
        }
      }
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [currentBusiness, loadProducts, loadActiveShift, refreshOfflineStatus]);

  const handleSelectBusiness = (nextId: string) => {
    if (!nextId || nextId === routeBusinessId) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(POS_BUSINESS_STORAGE_KEY, nextId);
    }
    router.push(buildBusinessRoute(nextId, activeTab));
  };

  const handleSelectTab = (nextTab: PosWorkspaceTab) => {
    if (routeBusinessId) {
      router.replace(buildBusinessRoute(routeBusinessId, nextTab));
      return;
    }
    const tabQuery = nextTab !== 'pos' ? `?tab=${nextTab}` : '';
    router.replace(`${basePath}${tabQuery}`);
  };

  const assignedSpace = useMemo(() => {
    if (!currentBusiness) return undefined;
    return spaces.find(
      (s) =>
        s.assignedBusiness?.id === currentBusiness.id ||
        currentBusiness.assignedSpaces?.some((as) => as.id === s.id),
    );
  }, [currentBusiness, spaces]);

  const propertyName = assignedSpace?.propertyName ?? null;
  const isRedirecting = !isLoading && !routeBusinessId && businesses.length > 0;

  return (
    <div className="flex-1 flex flex-col">
      {currentBusiness && (
        <PosToolbar
          businesses={businesses}
          selectedBusinessId={currentBusiness.id}
          onSelectBusiness={handleSelectBusiness}
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          propertyName={propertyName}
          productCount={products.length}
          checkoutHref={`${checkoutPath}?businessId=${encodeURIComponent(currentBusiness.id)}`}
          activeCashier={activeCashier}
          requireCashierPin={cashierSettings?.requireCashierPin ?? false}
          hasConfiguredCashiers={cashiers.some((c) => c.isActive)}
          onOpenCashierPin={() => setIsCashierPinOpen(true)}
          onLockCashier={() => {
            void lockPosCashier(currentBusiness.id);
            setActiveCashier(null);
          }}
          onManageCashiers={
            canManageSelectedBusiness
              ? () => setIsManageCashiersOpen(true)
              : undefined
          }
          onOpenCustomers={() => setIsCustomersOpen(true)}
          activeShift={activeShift}
          onOpenShift={() => setIsShiftModalOpen(true)}
          isOnline={isOnline}
          offlinePendingCount={offlinePendingCount}
          offlineConflictCount={offlineConflictCount}
          onOpenOfflineSync={() => setIsOfflineSyncOpen(true)}
          onEditShop={
            canManageSelectedBusiness
              ? () => {
                  setShopModalBusiness(currentBusiness);
                  setIsShopModalOpen(true);
                }
              : undefined
          }
        />
      )}

      <main
        id="main-content"
        className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-4 flex-1 space-y-4"
      >
        {apiError && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-3 print:hidden"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>{apiError}</span>
            </div>
            <Button variant="secondary" size="sm" onClick={loadInitial}>
              Retry
            </Button>
          </div>
        )}

        {isLoading || isRedirecting ? (
          <div className="space-y-4">
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-96 rounded-2xl" />
          </div>
        ) : currentBusiness ? (
          <div className="space-y-4">
            <h1 className="sr-only">
              {currentBusiness.name} — POS workspace
            </h1>

            {cashierSettings?.requireCashierPin && !activeCashier && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>
                    Cashier PIN lock is active on <strong>{currentBusiness.name}</strong>. Unlock with your 4–8 digit staff PIN before billing, voiding bills, or adjusting stock.
                  </span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsCashierPinOpen(true)}
                  className="border-amber-500/40 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Unlock with PIN</span>
                </Button>
              </div>
            )}

            {activeTab === 'pos' && (
              <PosView
                key={currentBusiness.id}
                business={currentBusiness}
                products={products}
                otcItems={otcItems}
                financeAccounts={financeAccounts}
                propertyName={propertyName}
                activeCashier={activeCashier}
                cashierSettings={cashierSettings}
                cashiers={cashiers}
                onRequestCashierUnlock={() => setIsCashierPinOpen(true)}
                onCashierSessionExpired={() => {
                  clearPosCashierSession(currentBusiness.id);
                  setActiveCashier(null);
                }}
                onProductUpdated={() => {
                  void loadProducts(currentBusiness.id);
                  void loadActiveShift(currentBusiness.id);
                  fetchFinanceAccounts()
                    .then(setFinanceAccounts)
                    .catch(() => {});
                }}
                onOtcItemsUpdated={() => {
                  void loadOtcItems(currentBusiness.id);
                }}
                onOpenInventory={() => handleSelectTab('inventory')}
                onOfflineProductCreated={(localProduct) => {
                  setProducts((prev) => [
                    localProduct,
                    ...prev.filter((p) => p.id !== localProduct.id),
                  ]);
                }}
                onOfflineQueueChanged={() => {
                  void refreshOfflineStatus(currentBusiness.id);
                }}
              />
            )}

            {activeTab === 'orders' && (
              <PosOrdersView
                key={currentBusiness.id}
                business={currentBusiness}
                propertyName={propertyName}
                activeCashier={activeCashier}
                cashierSettings={cashierSettings}
                cashiers={cashiers}
                onRequestCashierUnlock={() => setIsCashierPinOpen(true)}
                onOrderVoided={() => {
                  void loadProducts(currentBusiness.id);
                  void loadActiveShift(currentBusiness.id);
                  fetchFinanceAccounts()
                    .then(setFinanceAccounts)
                    .catch(() => {});
                }}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryView
                key={currentBusiness.id}
                business={currentBusiness}
                businesses={businesses}
                products={products}
                initialOpenAdd={newAction === 'product'}
                onRefresh={() => loadProducts(currentBusiness.id)}
              />
            )}

            {activeTab === 'expenses' && (
              <ExpensesView
                key={currentBusiness.id}
                business={currentBusiness}
                helpHref={helpHref}
                activeShift={activeShift}
                onOpenShift={() => setIsShiftModalOpen(true)}
              />
            )}
          </div>
        ) : businesses.length > 0 && routeBusinessId ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100">
                POS workspace
              </h1>
              <p className="text-sm text-zinc-400">
                This business link is no longer available.
              </p>
            </div>
            <EmptyState
              icon={Briefcase}
              title="Business not found"
              description={`The business "${routeBusinessId}" may have been removed, renamed, or moved to another organization. Open the POS workspace to choose a current business.`}
              primaryAction={
                <LinkButton href={basePath} variant="primary" size="md">
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                  <span>Open POS workspace</span>
                </LinkButton>
              }
              secondaryAction={
                businessesHref ? (
                  <LinkButton href={businessesHref} variant="secondary" size="md">
                    <Briefcase className="w-4 h-4" aria-hidden="true" />
                    <span>View businesses</span>
                  </LinkButton>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100">
                POS workspace
              </h1>
              <p className="text-sm text-zinc-400">
                Billing starts with a registered business—no properties needed.
              </p>
            </div>
            <EmptyState
              icon={Briefcase}
              title="No businesses registered yet"
              description="Register a standalone shop with its tax details and address first to use POS billing, track product inventory, and reconcile daily cash."
              primaryAction={
                canManageAnyBusiness ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={() => {
                      setShopModalBusiness(null);
                      setIsShopModalOpen(true);
                    }}
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Register a shop</span>
                  </Button>
                ) : businessesHref ? (
                  <LinkButton href={`${businessesHref}?new=1`} variant="primary" size="md">
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Register a business</span>
                  </LinkButton>
                ) : undefined
              }
            />
          </div>
        )}
      </main>

      <BusinessProfileModal
        open={isShopModalOpen}
        business={shopModalBusiness}
        onClose={() => setIsShopModalOpen(false)}
        onSaved={async (saved) => {
          await loadInitial();
          if (!routeBusinessId || routeBusinessId !== saved.id) {
            router.replace(buildBusinessRoute(saved.id, activeTab));
          }
        }}
      />

      {currentBusiness && (
        <>
          <CashierPinModal
            open={isCashierPinOpen}
            businessId={currentBusiness.id}
            businessName={currentBusiness.name}
            cashiers={cashiers}
            activeCashier={activeCashier}
            required={cashierSettings?.requireCashierPin ?? false}
            onClose={() => setIsCashierPinOpen(false)}
            onUnlocked={(session) => {
              setActiveCashier(session.cashier);
              void loadCashierContext(currentBusiness.id);
            }}
          />

          <CashiersManageModal
            open={isManageCashiersOpen}
            businessId={currentBusiness.id}
            businessName={currentBusiness.name}
            onClose={() => setIsManageCashiersOpen(false)}
            onChanged={() => loadCashierContext(currentBusiness.id)}
          />

          <CustomerCreditModal
            open={isCustomersOpen}
            businessId={currentBusiness.id}
            businessName={currentBusiness.name}
            onClose={() => setIsCustomersOpen(false)}
          />

          <PosShiftModal
            open={isShiftModalOpen}
            businessId={currentBusiness.id}
            businessName={currentBusiness.name}
            onClose={() => setIsShiftModalOpen(false)}
            onShiftChanged={setActiveShift}
          />

          <OfflineSyncModal
            open={isOfflineSyncOpen}
            businessId={currentBusiness.id}
            businessName={currentBusiness.name}
            isOnline={isOnline}
            cachedProductCount={products.length}
            onClose={() => setIsOfflineSyncOpen(false)}
            onQueueSynced={() => {
              void loadProducts(currentBusiness.id);
              void loadActiveShift(currentBusiness.id);
              void refreshOfflineStatus(currentBusiness.id);
            }}
            onPreviewReceipt={setOfflineReceiptPreview}
          />

          <PrintableReceiptModal
            receipt={offlineReceiptPreview}
            businessId={currentBusiness.id}
            propertyName={propertyName}
            onClose={() => setOfflineReceiptPreview(null)}
          />
        </>
      )}
    </div>
  );
}
