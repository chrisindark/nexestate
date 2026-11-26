'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Business, Product } from '../types';
import { fetchBusinesses, fetchProducts } from '../lib/api';
import { Navbar } from '../components/Navbar';
import { PosView } from '../components/PosView';
import { InventoryView } from '../components/InventoryView';
import { ExpensesView } from '../components/ExpensesView';

export default function Home() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string>('');
  const [products, setProducts] = useState<Product[]>([]);
  const [activeTab, setActiveTab] = useState<'pos' | 'inventory' | 'expenses'>('pos');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  // Initial load of businesses
  const loadProducts = useCallback(async (bId: string) => {
    if (!bId) return;
    try {
      const prods = await fetchProducts(bId);
      setProducts(prods);
    } catch (err: unknown) {
      console.error('Error loading products:', err);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchBusinesses()
      .then((bizList) => {
        if (!active) return;
        setBusinesses(bizList);
        setSelectedBusinessId((prev) => prev || (bizList[0] ? bizList[0].id : ''));
        setIsLoading(false);
      })
      .catch((err) => {
        console.warn('API connection failed, using fallback seed state:', err);
        if (!active) return;
        const fallbackBiz: Business[] = [
          {
            id: 'biz-snack',
            organizationId: 'org-default',
            name: 'Sri Krishna Snacks & FMCG',
            businessType: 'retail_fmcg',
            contactName: 'Ramesh Kumar',
            contactPhone: '+91 98450 11223',
            spaceId: 'space-01',
            spaceName: 'Shop G-01',
            status: 'active',
          },
          {
            id: 'biz-biryani',
            organizationId: 'org-default',
            name: 'Royal Biryani Point',
            businessType: 'food_beverage',
            contactName: 'Syed Imran',
            contactPhone: '+91 97410 33445',
            spaceId: 'space-02',
            spaceName: 'Shop G-02',
            status: 'active',
          },
        ];
        setBusinesses(fallbackBiz);
        setSelectedBusinessId((prev) => prev || fallbackBiz[0].id);
        setApiError('API offline or booting — operating with local data cache');
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedBusinessId) return;
    let active = true;
    fetchProducts(selectedBusinessId)
      .then((prods) => {
        if (!active) return;
        setProducts(prods);
      })
      .catch((err) => {
        console.error('Error loading products:', err);
      });

    return () => {
      active = false;
    };
  }, [selectedBusinessId]);

  const currentBusiness = businesses.find((b) => b.id === selectedBusinessId) || businesses[0];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col justify-between selection:bg-indigo-500 selection:text-white">
      {/* Top Navbar */}
      {businesses.length > 0 && (
        <Navbar
          businesses={businesses}
          selectedBusinessId={selectedBusinessId}
          onSelectBusiness={setSelectedBusinessId}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
        />
      )}

      {/* API Notice / Connection Badge (if applicable) */}
      {apiError && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-6 py-1.5 text-center text-xs text-amber-300 print:hidden">
          {apiError} (Ensure NestJS API is running on port 4000)
        </div>
      )}

      {/* Main Container */}
      <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex-1">
        {currentBusiness ? (
          <div>
            {/* Business Info Header Banner */}
            <div className="mb-6 p-4 rounded-xl border border-zinc-800/80 bg-zinc-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-md ${
                    currentBusiness.businessType === 'retail_fmcg'
                      ? 'bg-amber-600 shadow-amber-600/20'
                      : 'bg-rose-600 shadow-rose-600/20'
                  }`}
                >
                  {currentBusiness.businessType === 'retail_fmcg' ? '🛍️' : '🍲'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-white">{currentBusiness.name}</h2>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 font-mono">
                      {currentBusiness.spaceName}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    {currentBusiness.businessType === 'retail_fmcg'
                      ? 'Packaged Snacks, Branded Goods & Barcode Scanning POS'
                      : 'Biryani Meals, Kitchen Combos & Quick Cash Checkout'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-400 font-medium">
                  {products.length} Products Cataloged
                </span>
                <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 font-medium border border-emerald-500/20">
                  Rented Tenant
                </span>
              </div>
            </div>

            {/* Views based on Active Tab */}
            {activeTab === 'pos' && (
              <PosView
                business={currentBusiness}
                products={products}
                onProductUpdated={() => loadProducts(currentBusiness.id)}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryView
                business={currentBusiness}
                products={products}
                onRefresh={() => loadProducts(currentBusiness.id)}
              />
            )}

            {activeTab === 'expenses' && <ExpensesView business={currentBusiness} />}
          </div>
        ) : (
          <div className="py-24 text-center text-zinc-400">
            {isLoading ? 'Loading Nexestate shop data...' : 'No shops available'}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-800 px-6 py-4 text-center text-xs text-zinc-500 print:hidden">
        Nexestate • Phase 1 Shop Operations • India (INR ₹, Asia/Kolkata)
      </footer>
    </div>
  );
}
