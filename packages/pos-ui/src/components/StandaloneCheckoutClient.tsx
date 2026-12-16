'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  Building2,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
  UserCheck,
  Vault,
} from 'lucide-react';
import type {
  Business,
  FinanceAccount,
  OtcItem,
  PosCashier,
  PosCashierSettings,
  PosShift,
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
  formatPaise,
} from '@nexestate/api-client';
import { hasBusinessManageAccess, useAuth } from '@nexestate/auth';
import {
  Badge,
  Button,
  EmptyState,
  LinkButton,
  Select,
  Skeleton,
} from '@nexestate/ui';
import { BusinessProfileModal } from './BusinessProfileModal';
import { CashierPinModal } from './CashierPinModal';
import { PosShiftModal } from './PosShiftModal';
import { PosView } from './PosView';

const CHECKOUT_BUSINESS_STORAGE_KEY = 'nexestate:pos:checkoutBusinessId';

export interface StandaloneCheckoutClientProps {
  title?: string;
  getWorkspaceHref?: (businessId?: string) => string;
  workspaceBackLabel?: string;
  businessesHref?: string;
  headerRightSlot?: React.ReactNode;
}

export function StandaloneCheckoutClient({
  title = 'POS Checkout Counter',
  getWorkspaceHref = (id) => (id ? `/pos/${encodeURIComponent(id)}` : '/pos'),
  workspaceBackLabel = 'Back to POS workspace',
  businessesHref,
  headerRightSlot,
}: StandaloneCheckoutClientProps) {
  const searchParams = useSearchParams();
  const { profile } = useAuth();
  const requestedBusinessId = searchParams.get('businessId') ?? '';

  const propertiesEnabled =
    !profile ||
    !Array.isArray(profile.enabledModules) ||
    profile.enabledModules.length === 0 ||
    profile.enabledModules.includes('properties');

  const canManageBusiness = hasBusinessManageAccess(profile);

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string>('');
  const [products, setProducts] = useState<Product[]>([]);
  const [otcItems, setOtcItems] = useState<OtcItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isCreateShopOpen, setIsCreateShopOpen] = useState<boolean>(false);
  const [cashiers, setCashiers] = useState<PosCashier[]>([]);
  const [cashierSettings, setCashierSettings] = useState<PosCashierSettings | null>(null);
  const [activeCashier, setActiveCashier] = useState<PosCashier | null>(null);
  const [isCashierPinOpen, setIsCashierPinOpen] = useState<boolean>(false);
  const [activeShift, setActiveShift] = useState<PosShift | null>(null);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState<boolean>(false);

  const loadInitial = useCallback(async () => {
    setIsLoading(true);
    setApiError(null);
    try {
      const [bizList, spaceList, accList] = await Promise.all([
        fetchBusinesses(),
        propertiesEnabled ? fetchSpaces().catch(() => [] as Space[]) : Promise.resolve([] as Space[]),
        fetchFinanceAccounts().catch(() => [] as FinanceAccount[]),
      ]);
      setBusinesses(bizList);
      setSpaces(spaceList);
      setFinanceAccounts(accList);

      const savedId =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(CHECKOUT_BUSINESS_STORAGE_KEY) || ''
          : '';

      setSelectedBusinessId((prev) => {
        if (prev && bizList.some((b) => b.id === prev)) return prev;
        if (requestedBusinessId && bizList.some((b) => b.id === requestedBusinessId)) {
          return requestedBusinessId;
        }
        if (savedId && bizList.some((b) => b.id === savedId)) return savedId;
        return bizList[0]?.id || '';
      });
    } catch (err: unknown) {
      setApiError(
        err instanceof Error
          ? err.message
          : 'Unable to load POS checkout right now.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [requestedBusinessId, propertiesEnabled]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const catalogGenerationRef = useRef(0);

  const loadBusinessCatalog = useCallback(async (bId: string, bypassCache = false) => {
    if (!bId) return;
    const generation = ++catalogGenerationRef.current;
    try {
      const [prods, items, cashierRes, shiftRes] = await Promise.all([
        fetchProducts(bId, undefined, { bypassCache }),
        fetchOtcItems(bId, { bypassCache }).catch(() => [] as OtcItem[]),
        fetchPosCashiers(bId).catch(() => null),
        fetchPosShifts(bId, { limit: 1 }).catch(() => null),
      ]);
      if (generation !== catalogGenerationRef.current) return;
      setProducts(prods);
      setOtcItems(items);
      if (cashierRes) {
        setCashiers(cashierRes.cashiers);
        setCashierSettings(cashierRes.settings);
      }
      if (shiftRes) {
        setActiveShift(shiftRes.activeShift);
      } else {
        // Failed loads must not leave another business's shift on screen.
        setActiveShift(null);
      }
    } catch (err: unknown) {
      console.error('Error loading checkout catalog:', err);
    }
  }, []);

  useEffect(() => {
    if (!selectedBusinessId) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(CHECKOUT_BUSINESS_STORAGE_KEY, selectedBusinessId);
    }
    const saved = getPosCashierSession(selectedBusinessId);
    setActiveCashier(saved?.cashier ?? null);

    let active = true;
    Promise.all([
      fetchProducts(selectedBusinessId),
      fetchOtcItems(selectedBusinessId).catch(() => [] as OtcItem[]),
      fetchPosCashiers(selectedBusinessId).catch(() => null),
      fetchPosShifts(selectedBusinessId, { limit: 1 }).catch(() => null),
    ])
      .then(([prods, items, cashierRes, shiftRes]) => {
        if (!active) return;
        setProducts(prods);
        setOtcItems(items);
        setActiveShift(shiftRes?.activeShift ?? null);
        if (cashierRes) {
          setCashiers(cashierRes.cashiers);
          setCashierSettings(cashierRes.settings);
          if (saved?.cashier) {
            const matched = cashierRes.cashiers.find(
              (c) => c.id === saved.cashier.id && c.isActive,
            );
            setActiveCashier(matched ?? null);
            if (!matched) {
              clearPosCashierSession(selectedBusinessId);
            }
          }
        } else {
          setCashiers([]);
          setCashierSettings(null);
        }
      })
      .catch((err) => {
        console.error('Error loading checkout catalog:', err);
      });

    return () => {
      active = false;
    };
  }, [selectedBusinessId]);

  const handleSelectBusiness = (nextId: string) => {
    setSelectedBusinessId(nextId);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(CHECKOUT_BUSINESS_STORAGE_KEY, nextId);
      const url = new URL(window.location.href);
      url.searchParams.set('businessId', nextId);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const currentBusiness =
    businesses.find((b) => b.id === selectedBusinessId) || businesses[0];

  const assignedSpace = useMemo(() => {
    if (!currentBusiness) return undefined;
    return spaces.find(
      (s) =>
        s.assignedBusiness?.id === currentBusiness.id ||
        currentBusiness.assignedSpaces?.some((as) => as.id === s.id),
    );
  }, [currentBusiness, spaces]);

  const propertyName = assignedSpace?.propertyName ?? null;
  const spaceLabel =
    assignedSpace?.identifier ||
    currentBusiness?.spaceName ||
    currentBusiness?.assignedSpaces?.[0]?.identifier ||
    null;

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-zinc-950/95 backdrop-blur-md print:hidden">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm font-bold shrink-0">
                N
              </div>
              <div className="text-sm font-bold tracking-tight text-zinc-100 leading-tight">
                {title}
              </div>
            </div>

            {businesses.length > 0 && (
              <div className="flex items-center gap-2 min-w-0 sm:ml-2">
                <Select
                  aria-label="Select business for checkout"
                  value={selectedBusinessId}
                  onChange={(e) => handleSelectBusiness(e.target.value)}
                  className="min-h-9 py-1 text-xs sm:w-64"
                >
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {b.spaceName ? ` (${b.spaceName})` : ''}
                    </option>
                  ))}
                </Select>

                {propertyName || spaceLabel ? (
                  <Badge variant="neutral" className="hidden md:inline-flex">
                    <Building2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    <span>{[propertyName, spaceLabel].filter(Boolean).join(' · ')}</span>
                  </Badge>
                ) : currentBusiness ? (
                  <Badge variant="neutral" className="hidden md:inline-flex">
                    <Store className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    <span>
                      {currentBusiness.gstin
                        ? `GSTIN ${currentBusiness.gstin}`
                        : currentBusiness.stateName || 'Standalone shop'}
                    </span>
                  </Badge>
                ) : null}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentBusiness &&
              (activeCashier ? (
                <div className="inline-flex items-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setIsCashierPinOpen(true)}
                    title="Switch active cashier PIN"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/15 transition-colors cursor-pointer"
                  >
                    {activeCashier.role === 'manager' ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <UserCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    )}
                    <span>{activeCashier.displayName}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void lockPosCashier(currentBusiness.id);
                      setActiveCashier(null);
                    }}
                    aria-label="Lock cashier session"
                    title="Lock cashier till"
                    className="px-2 py-1.5 border-l border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-100 transition-colors cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : cashierSettings?.requireCashierPin ||
                cashiers.some((c) => c.isActive) ? (
                <button
                  type="button"
                  onClick={() => setIsCashierPinOpen(true)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    cashierSettings?.requireCashierPin
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                      : 'border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {cashierSettings?.requireCashierPin
                      ? 'PIN Required'
                      : 'Cashier PIN'}
                  </span>
                </button>
              ) : null)}

            {currentBusiness && (
              <button
                type="button"
                onClick={() => setIsShiftModalOpen(true)}
                title={
                  activeShift
                    ? `Active shift ${activeShift.shiftNumber} · Expected cash ${formatPaise(activeShift.expectedCashPaise)}`
                    : 'Open shift or kick cash drawer'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  activeShift
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                    : 'border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100'
                }`}
              >
                <Vault className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {activeShift
                    ? `Shift · ${formatPaise(activeShift.expectedCashPaise)}`
                    : 'Shift'}
                </span>
              </button>
            )}

            {currentBusiness && (
              <button
                type="button"
                onClick={() => void loadBusinessCatalog(currentBusiness.id, true)}
                title="Refresh products & saved OTC items"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 text-xs text-zinc-300 hover:text-zinc-100 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sync</span>
              </button>
            )}

            <Link
              href={getWorkspaceHref(currentBusiness?.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
              title="Back to full POS workspace (Orders, Inventory, Expenses)"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{workspaceBackLabel}</span>
            </Link>

            {headerRightSlot}
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 lg:px-8 py-3 sm:py-4 flex-1 space-y-3"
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

        {isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-24 rounded-2xl" />
            <Skeleton className="h-96 rounded-2xl" />
          </div>
        ) : currentBusiness ? (
          <div className="space-y-3">
            {cashierSettings?.requireCashierPin && !activeCashier && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>
                    Cashier PIN lock is active on <strong>{currentBusiness.name}</strong>. Unlock with your 4–8 digit staff PIN before taking bills.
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
            <PosView
              key={currentBusiness.id}
              business={currentBusiness}
              products={products}
              otcItems={otcItems}
              financeAccounts={financeAccounts}
              propertyName={propertyName}
              standaloneCheckout
              activeCashier={activeCashier}
              cashierSettings={cashierSettings}
              cashiers={cashiers}
              onRequestCashierUnlock={() => setIsCashierPinOpen(true)}
              onCashierSessionExpired={() => {
                clearPosCashierSession(currentBusiness.id);
                setActiveCashier(null);
              }}
              onProductUpdated={() => {
                void loadBusinessCatalog(currentBusiness.id);
                fetchFinanceAccounts()
                  .then(setFinanceAccounts)
                  .catch(() => {});
              }}
              onOtcItemsUpdated={() => {
                void loadBusinessCatalog(currentBusiness.id);
              }}
            />
          </div>
        ) : (
          <EmptyState
            icon={Briefcase}
            title="No businesses registered yet"
            description="Register a standalone shop with its GSTIN and address—no property setup required."
            primaryAction={
              canManageBusiness ? (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => setIsCreateShopOpen(true)}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Register a shop</span>
                </Button>
              ) : businessesHref ? (
                <LinkButton href={businessesHref} variant="primary" size="md">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Register a business</span>
                </LinkButton>
              ) : undefined
            }
          />
        )}
      </main>

      <BusinessProfileModal
        open={isCreateShopOpen}
        business={null}
        onClose={() => setIsCreateShopOpen(false)}
        onSaved={async (saved) => {
          setSelectedBusinessId(saved.id);
          await loadInitial();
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
              void loadBusinessCatalog(currentBusiness.id);
            }}
          />

          <PosShiftModal
            open={isShiftModalOpen}
            businessId={currentBusiness.id}
            businessName={currentBusiness.name}
            onClose={() => setIsShiftModalOpen(false)}
            onShiftChanged={setActiveShift}
          />
        </>
      )}
    </div>
  );
}
