'use client';

import React from 'react';
import { Business } from '../types';

interface NavbarProps {
  businesses: Business[];
  selectedBusinessId: string;
  onSelectBusiness: (id: string) => void;
  activeTab: 'pos' | 'inventory' | 'expenses';
  onSelectTab: (tab: 'pos' | 'inventory' | 'expenses') => void;
}

export function Navbar({
  businesses,
  selectedBusinessId,
  onSelectBusiness,
  activeTab,
  onSelectTab,
}: NavbarProps) {
  const currentBusiness = businesses.find((b) => b.id === selectedBusinessId);

  return (
    <header className="border-b border-zinc-800 bg-zinc-900/70 backdrop-blur sticky top-0 z-40 print:hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        {/* Left: Brand & Shop Selector */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-black text-white text-base shadow-md shadow-indigo-600/30">
              N
            </div>
            <div>
              <div className="font-bold text-sm text-white tracking-tight leading-none">
                Nexestate
              </div>
              <div className="text-[10px] text-zinc-400">Shop Operations System</div>
            </div>
          </div>

          <div className="h-6 w-px bg-zinc-800 hidden sm:block" />

          {/* Shop Switcher */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400 hidden sm:inline">Active Shop:</span>
            <select
              value={selectedBusinessId}
              onChange={(e) => onSelectBusiness(e.target.value)}
              className="bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 py-1.5 text-xs text-white font-medium focus:outline-none focus:border-indigo-500 shadow-sm cursor-pointer"
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.spaceName || 'Shop Space'}) — {b.businessType === 'retail_fmcg' ? 'Retail FMCG' : 'Food & Beverage'}
                </option>
              ))}
            </select>
          </div>

          {currentBusiness && (
            <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
              Property: Krishna Commercial Complex
            </span>
          )}
        </div>

        {/* Right: Tab Navigation */}
        <nav className="flex items-center gap-1.5 bg-zinc-950/80 p-1 rounded-xl border border-zinc-800">
          <button
            onClick={() => onSelectTab('pos')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'pos'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
            }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
            </svg>
            POS / Billing
          </button>

          <button
            onClick={() => onSelectTab('inventory')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'inventory'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
            }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
            </svg>
            Inventory &amp; Stock
          </button>

          <button
            onClick={() => onSelectTab('expenses')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'expenses'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
            }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Expenses &amp; Day-End
          </button>
        </nav>
      </div>
    </header>
  );
}
