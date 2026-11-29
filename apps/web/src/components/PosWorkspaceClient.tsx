'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Briefcase,
  Plus,
  ShoppingBag,
  Store,
  Utensils,
} from 'lucide-react';
import type { Business, FinanceAccount, OtcItem, Product, Space } from '@/types';
import {
  fetchBusinesses,
  fetchFinanceAccounts,
  fetchOtcItems,
  fetchProducts,
  fetchSpaces,
} from '@/lib/api';
import { PosToolbar, type PosWorkspaceTab } from '@/components/PosToolbar';
import { PosView } from '@/components/PosView';
import { PosOrdersView } from '@/components/PosOrdersView';
import { InventoryView } from '@/components/InventoryView';
import { ExpensesView } from '@/components/ExpensesView';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LinkButton,
  Skeleton,
} from '@/components/ui';

const POS_BUSINESS_STORAGE_KEY = 'nexestate:pos:businessId';

function parseTabParam(raw: string | null): PosWorkspaceTab {
  if (raw === 'orders' || raw === 'inventory' || raw === 'expenses') {
    return raw;
  }
  return 'pos';
}

interface PosWorkspaceClientProps {
  routeBusinessId?: string;
}

export function PosWorkspaceClient({ routeBusinessId }: PosWorkspaceClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = parseTabParam(searchParams.get('tab'));

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [otcItems, setOtcItems] = useState<OtcItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    setIsLoading(true);
    setApiError(null);
    try {
      const [bizList, spaceList, accList] = await Promise.all([
        fetchBusinesses(),
        fetchSpaces().catch(() => [] as Space[]),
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
        const tabQuery = activeTab !== 'pos' ? `?tab=${activeTab}` : '';
        router.replace(`/pos/${encodeURIComponent(targetId)}${tabQuery}`);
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
  }, [routeBusinessId, activeTab, router]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const currentBusiness = useMemo(() => {
    if (!routeBusinessId) return undefined;
    return businesses.find((b) => b.id === routeBusinessId);
  }, [businesses, routeBusinessId]);

  const loadProducts = useCallback(async (bId: string) => {
    if (!bId) return;
    try {
      const prods = await fetchProducts(bId);
      setProducts(prods);
    } catch (err: unknown) {
      console.error('Error loading products:', err);
    }
  }, []);

  const loadOtcItems = useCallback(async (bId: string) => {
    if (!bId) return;
    try {
      const items = await fetchOtcItems(bId);
      setOtcItems(items);
    } catch (err: unknown) {
      console.error('Error loading OTC items:', err);
    }
  }, []);

  useEffect(() => {
    if (!currentBusiness) {
      setProducts([]);
      setOtcItems([]);
      return;
    }

    if (typeof window !== 'undefined') {
      window.localStorage.setItem(POS_BUSINESS_STORAGE_KEY, currentBusiness.id);
    }

    let active = true;
    Promise.all([
      fetchProducts(currentBusiness.id),
      fetchOtcItems(currentBusiness.id).catch(() => [] as OtcItem[]),
    ])
      .then(([prods, items]) => {
        if (!active) return;
        setProducts(prods);
        setOtcItems(items);
      })
      .catch((err) => {
        console.error('Error loading products:', err);
      });

    return () => {
      active = false;
    };
  }, [currentBusiness]);

  const handleSelectBusiness = (nextId: string) => {
    if (!nextId || nextId === routeBusinessId) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(POS_BUSINESS_STORAGE_KEY, nextId);
    }
    const tabQuery = activeTab !== 'pos' ? `?tab=${activeTab}` : '';
    router.push(`/pos/${encodeURIComponent(nextId)}${tabQuery}`);
  };

  const handleSelectTab = (nextTab: PosWorkspaceTab) => {
    const basePath = routeBusinessId
      ? `/pos/${encodeURIComponent(routeBusinessId)}`
      : '/pos';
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
  const BusinessIcon =
    currentBusiness?.businessType === 'food_beverage'
      ? Utensils
      : currentBusiness?.businessType === 'retail_fmcg'
        ? ShoppingBag
        : Store;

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
        />
      )}

      <main
        id="main-content"
        className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 flex-1 space-y-6"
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
          <div className="space-y-6">
            <Card
              padding="sm"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                  <BusinessIcon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base sm:text-lg font-semibold text-zinc-100 truncate">
                      {currentBusiness.name}
                    </h1>
                    {(assignedSpace?.identifier || currentBusiness.spaceName) && (
                      <Badge variant="neutral" className="font-mono">
                        {assignedSpace?.identifier || currentBusiness.spaceName}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {propertyName
                      ? `${propertyName} · Daily billing, inventory & cash drawer`
                      : 'Daily billing, inventory & cash drawer'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Badge variant="neutral" className="tabular-nums">
                  {products.length} {products.length === 1 ? 'product' : 'products'}
                </Badge>
                <Badge
                  variant={currentBusiness.status === 'active' ? 'success' : 'neutral'}
                >
                  {currentBusiness.status === 'active' ? 'Active' : 'Inactive'}
                </Badge>
              </div>
            </Card>

            {activeTab === 'pos' && (
              <PosView
                key={currentBusiness.id}
                business={currentBusiness}
                products={products}
                otcItems={otcItems}
                financeAccounts={financeAccounts}
                propertyName={propertyName}
                onProductUpdated={() => {
                  void loadProducts(currentBusiness.id);
                  fetchFinanceAccounts()
                    .then(setFinanceAccounts)
                    .catch(() => {});
                }}
                onOtcItemsUpdated={() => {
                  void loadOtcItems(currentBusiness.id);
                }}
                onOpenInventory={() => handleSelectTab('inventory')}
              />
            )}

            {activeTab === 'orders' && (
              <PosOrdersView
                key={currentBusiness.id}
                business={currentBusiness}
                propertyName={propertyName}
                onOrderVoided={() => {
                  void loadProducts(currentBusiness.id);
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
                onRefresh={() => loadProducts(currentBusiness.id)}
              />
            )}

            {activeTab === 'expenses' && (
              <ExpensesView key={currentBusiness.id} business={currentBusiness} />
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
                <LinkButton href="/pos" variant="primary" size="md">
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                  <span>Open POS workspace</span>
                </LinkButton>
              }
              secondaryAction={
                <LinkButton href="/businesses" variant="secondary" size="md">
                  <Briefcase className="w-4 h-4" aria-hidden="true" />
                  <span>View businesses</span>
                </LinkButton>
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
                Billing starts with a registered business.
              </p>
            </div>
            <EmptyState
              icon={Briefcase}
              title="No businesses registered yet"
              description="Register a business first to use POS billing, track product inventory, and reconcile daily cash."
              primaryAction={
                <LinkButton href="/businesses?new=1" variant="primary" size="md">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Register a business</span>
                </LinkButton>
              }
            />
          </div>
        )}
      </main>
    </div>
  );
}
