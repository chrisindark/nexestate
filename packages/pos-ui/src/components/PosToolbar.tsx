'use client';

import React from 'react';
import {
  Building2,
  ClipboardList,
  Cloud,
  CloudOff,
  ExternalLink,
  KeyRound,
  Lock,
  Package,
  Pencil,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Store,
  UserCheck,
  Users,
  Vault,
  Wallet,
} from 'lucide-react';
import type { Business, PosCashier, PosShift } from '@nexestate/types';
import { formatPaise } from '@nexestate/api-client';
import { Badge, Button, LinkButton, Select, TabBar, type TabItem } from '@nexestate/ui';

const WORKSPACE_TABS: readonly TabItem<PosWorkspaceTab>[] = [
  {
    id: 'pos',
    label: (
      <>
        <span className="sm:hidden">Billing</span>
        <span className="hidden sm:inline">POS &amp; Billing</span>
      </>
    ),
    icon: ShoppingBag,
  },
  {
    id: 'orders',
    label: (
      <>
        <span className="sm:hidden">Orders</span>
        <span className="hidden sm:inline">Bills &amp; Orders</span>
      </>
    ),
    icon: ClipboardList,
  },
  { id: 'inventory', label: 'Inventory', icon: Package },
  {
    id: 'expenses',
    label: (
      <>
        <span className="sm:hidden">Expenses</span>
        <span className="hidden sm:inline">Expenses &amp; Day-End</span>
      </>
    ),
    icon: Receipt,
  },
];

export type PosWorkspaceTab = 'pos' | 'orders' | 'inventory' | 'expenses';

export interface PosToolbarProps {
  businesses: Business[];
  selectedBusinessId: string;
  onSelectBusiness: (id: string) => void;
  activeTab: PosWorkspaceTab;
  onSelectTab: (tab: PosWorkspaceTab) => void;
  propertyName?: string | null;
  productCount?: number;
  checkoutHref?: string;
  onEditShop?: () => void;
  activeCashier?: PosCashier | null;
  requireCashierPin?: boolean;
  hasConfiguredCashiers?: boolean;
  onOpenCashierPin?: () => void;
  onLockCashier?: () => void;
  onManageCashiers?: () => void;
  onOpenCustomers?: () => void;
  activeShift?: PosShift | null;
  onOpenShift?: () => void;
  isOnline?: boolean;
  offlinePendingCount?: number;
  offlineConflictCount?: number;
  onOpenOfflineSync?: () => void;
}

export function PosToolbar({
  businesses,
  selectedBusinessId,
  onSelectBusiness,
  activeTab,
  onSelectTab,
  propertyName,
  productCount,
  checkoutHref,
  onEditShop,
  activeCashier,
  requireCashierPin = false,
  hasConfiguredCashiers = false,
  onOpenCashierPin,
  onLockCashier,
  onManageCashiers,
  onOpenCustomers,
  activeShift,
  onOpenShift,
  isOnline = true,
  offlinePendingCount = 0,
  offlineConflictCount = 0,
  onOpenOfflineSync,
}: PosToolbarProps) {
  const currentBusiness = businesses.find((b) => b.id === selectedBusinessId);
  const spaceLabel =
    currentBusiness?.spaceName ||
    currentBusiness?.assignedSpaces?.[0]?.identifier ||
    null;
  const resolvedCheckoutHref =
    checkoutHref ??
    (selectedBusinessId
      ? `/pos/checkout?businessId=${encodeURIComponent(selectedBusinessId)}`
      : '/pos/checkout');

  return (
    <div
      role="region"
      aria-label="POS workspace controls"
      className="border-b border-zinc-800/80 bg-zinc-900/40 print:hidden"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 space-y-2.5">
        {/* Row 1: business selector and space/status badges */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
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
                className="min-h-10 py-1.5 text-xs sm:w-64"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.spaceName ? ` (${b.spaceName})` : ''}
                  </option>
                ))}
              </Select>
            </div>

            {propertyName || spaceLabel ? (
              <Badge variant="neutral" className="self-center">
                <Building2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>
                  {[propertyName, spaceLabel].filter(Boolean).join(' · ')}
                </span>
              </Badge>
            ) : (
              <Badge variant="neutral" className="self-center">
                <Store className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>
                  {currentBusiness?.gstin
                    ? `Tax ID ${currentBusiness.gstin}`
                    : currentBusiness?.stateName || 'Standalone shop'}
                </span>
              </Badge>
            )}

            {productCount !== undefined && (
              <Badge variant="neutral" className="tabular-nums">
                {productCount} {productCount === 1 ? 'product' : 'products'}
              </Badge>
            )}

            {currentBusiness && currentBusiness.status !== 'active' && (
              <Badge variant="neutral">Inactive</Badge>
            )}
          </div>

        </div>

        {/* Row 2: scrollable action strip */}
        <div className="-mx-4 sm:-mx-6 lg:-mx-8 overflow-x-auto overscroll-x-contain px-4 sm:px-6 lg:px-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex w-max items-center gap-2 [&>*]:shrink-0 [&>*]:whitespace-nowrap">
            {onOpenCashierPin &&
              (activeCashier ? (
                <div className="inline-flex items-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={onOpenCashierPin}
                    title="Switch active cashier PIN"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/15 transition-colors cursor-pointer"
                  >
                    {activeCashier.role === 'manager' ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <UserCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    )}
                    <span className="max-w-36 truncate sm:max-w-none">{activeCashier.displayName}</span>
                    {activeCashier.role === 'manager' && (
                      <span className="text-[10px] uppercase tracking-wide text-emerald-300/90">
                        · Mgr
                      </span>
                    )}
                  </button>
                  {onLockCashier && (
                    <button
                      type="button"
                      onClick={onLockCashier}
                      aria-label="Lock cashier session"
                      title="Lock cashier till"
                      className="px-2 py-1.5 border-l border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-100 transition-colors cursor-pointer"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : requireCashierPin || hasConfiguredCashiers ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onOpenCashierPin}
                  className={
                    requireCashierPin
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                      : undefined
                  }
                  title="Verify 4–8 digit staff PIN to stamp bills with cashier identity"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{requireCashierPin ? 'PIN Required' : 'Cashier PIN'}</span>
                </Button>
              ) : null)}

            {onOpenOfflineSync && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onOpenOfflineSync}
                className={
                  offlineConflictCount > 0
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                    : !isOnline || offlinePendingCount > 0
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                      : undefined
                }
                title="View IndexedDB offline catalog cache & queued sync bills"
              >
                {isOnline ? (
                  <Cloud className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                )}
                <span>
                  {offlineConflictCount > 0
                    ? `${offlineConflictCount} Conflict${offlineConflictCount === 1 ? '' : 's'}`
                    : offlinePendingCount > 0
                      ? `Sync (${offlinePendingCount})`
                      : isOnline
                        ? 'Offline Ready'
                        : 'Offline'}
                </span>
              </Button>
            )}

            {onOpenShift && activeShift !== undefined && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onOpenShift}
                className={
                  activeShift
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                    : undefined
                }
                title={
                  activeShift
                    ? `Active shift ${activeShift.shiftNumber} · Expected cash ${formatPaise(activeShift.expectedCashPaise)}`
                    : 'Open a counter shift or review shift reconciliations'
                }
              >
                <Vault className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {activeShift
                    ? `Shift Open · ${formatPaise(activeShift.expectedCashPaise)}`
                    : 'Open Shift'}
                </span>
              </Button>
            )}

            {onOpenCustomers && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onOpenCustomers}
                title="Customer credit dues, advance deposits & lump-sum settlements"
              >
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Customers &amp; Credit</span>
              </Button>
            )}

            {selectedBusinessId && (
              <>
                <LinkButton
                  href={`/pos/${selectedBusinessId}/kitchen`}
                  variant="secondary"
                  size="sm"
                  title="Kitchen Display System (KDS) & KOT queue"
                >
                  KDS
                </LinkButton>
                <LinkButton
                  href={`/pos/${selectedBusinessId}/ops`}
                  variant="secondary"
                  size="sm"
                  title="Suppliers, batch receivings, cycle counts & invariant audits"
                >
                  Ops
                </LinkButton>
              </>
            )}

            {onManageCashiers && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onManageCashiers}
                title="Manage cashier PIN profiles and terminal override policy"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Staff &amp; PINs</span>
              </Button>
            )}

            {onEditShop && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onEditShop}
                title="Update shop name, tax ID, state, and address for tax invoices"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shop &amp; GST</span>
              </Button>
            )}

            <LinkButton
              variant="secondary"
              size="sm"
              href={resolvedCheckoutHref}
              target="_blank"
              rel="noopener noreferrer"
              title="Open distraction-free Checkout / Bill screen in a separate browser tab or window"
              className="gap-1.5 whitespace-nowrap border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Checkout Tab</span>
            </LinkButton>
          </div>
        </div>

        {/* Row 3: workspace tabs */}
        <TabBar
          tabs={WORKSPACE_TABS}
          value={activeTab}
          onChange={onSelectTab}
          label="POS sections"
        />
      </div>
    </div>
  );
}
