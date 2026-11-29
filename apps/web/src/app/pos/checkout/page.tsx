'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  Building2,
  Monitor,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type { Business, FinanceAccount, OtcItem, Product, Space } from '@/types';
import {
  fetchBusinesses,
  fetchFinanceAccounts,
  fetchOtcItems,
  fetchProducts,
  fetchSpaces,
} from '@/lib/api';
import { PosView } from '@/components/PosView';
import { UserMenu } from '@/components/UserMenu';
import {
  Badge,
  Button,
  EmptyState,
  LinkButton,
  Select,
  Skeleton,
} from '@/components/ui';

const CHECKOUT_BUSINESS_STORAGE_KEY = 'nexestate:pos:checkoutBusinessId';

function StandaloneCheckoutContent() {
  const searchParams = useSearchParams();
  const requestedBusinessId = searchParams.get('businessId') ?? '';

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string>('');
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
  }, [requestedBusinessId]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const loadBusinessCatalog = useCallback(async (bId: string) => {
    if (!bId) return;
    try {
      const [prods, items] = await Promise.all([
        fetchProducts(bId),
        fetchOtcItems(bId).catch(() => [] as OtcItem[]),
      ]);
      setProducts(prods);
      setOtcItems(items);
    } catch (err: unknown) {
      console.error('Error loading checkout catalog:', err);
    }
  }, []);

  useEffect(() => {
    if (!selectedBusinessId) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(CHECKOUT_BUSINESS_STORAGE_KEY, selectedBusinessId);
    }
    let active = true;
    Promise.all([
      fetchProducts(selectedBusinessId),
      fetchOtcItems(selectedBusinessId).catch(() => [] as OtcItem[]),
    ])
      .then(([prods, items]) => {
        if (!active) return;
        setProducts(prods);
        setOtcItems(items);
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
      {/* Focused Counter Header (no main app sidebar or bottom nav) */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-zinc-950/95 backdrop-blur-md print:hidden">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm font-bold shrink-0">
                N
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-zinc-100 leading-tight">
                  POS Checkout Counter
                </div>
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

                {(propertyName || spaceLabel) && (
                  <Badge variant="neutral" className="hidden md:inline-flex">
                    <Building2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    <span>{[propertyName, spaceLabel].filter(Boolean).join(' · ')}</span>
                  </Badge>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentBusiness && (
              <button
                type="button"
                onClick={() => void loadBusinessCatalog(currentBusiness.id)}
                title="Refresh products & saved OTC items"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 text-xs text-zinc-300 hover:text-zinc-100 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sync</span>
              </button>
            )}

            <Link
              href={
                currentBusiness
                  ? `/pos/${encodeURIComponent(currentBusiness.id)}`
                  : '/pos'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
              title="Back to full POS workspace (Orders, Inventory, Expenses)"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Back to POS workspace</span>
            </Link>

            <UserMenu />
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 lg:px-8 py-4 sm:py-6 flex-1 space-y-4"
      >
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-100 print:hidden">
          <Monitor className="w-4 h-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <p>
            Use this window on a second screen or for a single counter. Changes sync with
            the POS workspace.
          </p>
        </div>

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
          <PosView
            key={currentBusiness.id}
            business={currentBusiness}
            products={products}
            otcItems={otcItems}
            financeAccounts={financeAccounts}
            propertyName={propertyName}
            standaloneCheckout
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
        ) : (
          <EmptyState
            icon={Briefcase}
            title="No businesses registered yet"
            description="Register a business first in Nexestate to use the POS checkout counter."
            primaryAction={
              <LinkButton href="/businesses?new=1" variant="primary" size="md">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Register a business</span>
              </LinkButton>
            }
          />
        )}
      </main>
    </div>
  );
}

export default function StandaloneCheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 p-6">
          <Skeleton className="h-14 rounded-xl mb-6" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      }
    >
      <StandaloneCheckoutContent />
    </Suspense>
  );
}
