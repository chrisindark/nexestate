'use client';

import React from 'react';
import { Building2, ClipboardList, ExternalLink, Package, Receipt, ShoppingBag } from 'lucide-react';
import type { Business } from '@/types';
import { Badge, Select } from '@/components/ui';

export type PosWorkspaceTab = 'pos' | 'orders' | 'inventory' | 'expenses';

interface PosToolbarProps {
  businesses: Business[];
  selectedBusinessId: string;
  onSelectBusiness: (id: string) => void;
  activeTab: PosWorkspaceTab;
  onSelectTab: (tab: PosWorkspaceTab) => void;
  propertyName?: string | null;
}

export function PosToolbar({
  businesses,
  selectedBusinessId,
  onSelectBusiness,
  activeTab,
  onSelectTab,
  propertyName,
}: PosToolbarProps) {
  const currentBusiness = businesses.find((b) => b.id === selectedBusinessId);
  const spaceLabel =
    currentBusiness?.spaceName ||
    currentBusiness?.assignedSpaces?.[0]?.identifier ||
    null;

  return (
    <div
      role="region"
      aria-label="POS workspace controls"
      className="border-b border-zinc-800/80 bg-zinc-900/40 print:hidden"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 space-y-3">
        {/* Row 1: business selector, space badge, and checkout link */}
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
            <label
              htmlFor="pos-business-select"
              className="text-xs font-medium text-zinc-400 shrink-0"
            >
              Business:
            </label>
            <Select
              id="pos-business-select"
              value={selectedBusinessId}
              onChange={(e) => onSelectBusiness(e.target.value)}
              className="min-h-10 py-1.5 text-xs sm:w-72"
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.spaceName ? ` (${b.spaceName})` : ''}
                </option>
              ))}
            </Select>
          </div>

          {(propertyName || spaceLabel) && (
            <Badge variant="neutral" className="self-center">
              <Building2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              <span>
                {[propertyName, spaceLabel].filter(Boolean).join(' · ')}
              </span>
            </Badge>
          )}

          <a
            href={
              selectedBusinessId
                ? `/pos/checkout?businessId=${encodeURIComponent(selectedBusinessId)}`
                : '/pos/checkout'
            }
            target="_blank"
            rel="noopener noreferrer"
            title="Open distraction-free Checkout / Bill screen in a separate browser tab or window"
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 min-h-10 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Checkout Tab</span>
          </a>
        </div>

        {/* Row 2: workspace tabs */}
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="POS sections"
            className="flex items-center gap-1 bg-zinc-950/90 p-1 rounded-xl border border-zinc-800 overflow-x-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pos'}
              onClick={() => onSelectTab('pos')}
              className={`px-3 py-2 min-h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'pos'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>POS &amp; Billing</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'orders'}
              onClick={() => onSelectTab('orders')}
              className={`px-3 py-2 min-h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'orders'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Bills &amp; Orders</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'inventory'}
              onClick={() => onSelectTab('inventory')}
              className={`px-3 py-2 min-h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'inventory'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
              }`}
            >
              <Package className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Inventory</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'expenses'}
              onClick={() => onSelectTab('expenses')}
              className={`px-3 py-2 min-h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'expenses'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Expenses &amp; Day-End</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
