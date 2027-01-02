'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  Circle,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  DashboardSummary,
  DemoMode,
  DemoStatus,
  DormitorySummary,
  LodgeSummary,
} from '@/types';
import { resetDemoWorkspace, seedDemoWorkspace } from '@/lib/api';
import type { UserProfile } from '@/lib/user-api';
import {
  canViewBusinessesNav,
  hasModuleAccess,
  isModuleEnabled,
  isOwnerProfile,
} from '@/lib/workspace-access';
import { getPmsUrl, getPosUrl } from '@/lib/cross-app';
import { Badge, Button, Card, IconButton, useToast } from '@/components/ui';

interface GettingStartedStep {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  href: string;
  ctaLabel: string;
}

const WHATS_NEW_ITEMS = [
  {
    title: 'Sample portfolio & POS catalog',
    detail: 'Seed a realistic sample property + barcode POS catalog in one click and reset anytime.',
  },
  {
    title: 'Anytime workspace data export',
    detail: 'Download a full JSON + CSV archive of your workspace from Settings.',
  },
  {
    title: 'In-app support & temporary view-as consent',
    detail: 'Submit support tickets from Help with optional ticket-scoped admin access.',
  },
] as const;

export interface GettingStartedCardProps {
  summary: DashboardSummary;
  firstPropertyId?: string;
  organizationId?: string | null;
  profile?: UserProfile | null;
  lodgeSummary?: LodgeSummary | null;
  dormSummary?: DormitorySummary | null;
  demoStatus?: DemoStatus | null;
  onDemoChanged?: () => void | Promise<void>;
}

export function GettingStartedCard({
  summary,
  firstPropertyId,
  organizationId,
  profile,
  lodgeSummary,
  dormSummary,
  demoStatus,
  onDemoChanged,
}: GettingStartedCardProps) {
  const toast = useToast();
  const storageKey = `nexestate.getting-started.dismissed:${organizationId || 'default'}`;

  const [dismissed, setDismissed] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [collapsedOverride, setCollapsedOverride] = useState<boolean | null>(null);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [demoBusy, setDemoBusy] = useState<'seed' | 'reset' | null>(null);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(storageKey) === '1');
    } catch {
      setDismissed(false);
    } finally {
      setHydrated(true);
    }
  }, [storageKey]);

  const propertiesEnabled = isModuleEnabled(profile, 'properties');
  const posEnabled = isModuleEnabled(profile, 'pos');
  const lodgeEnabled = isModuleEnabled(profile, 'lodge');
  const dormEnabled = isModuleEnabled(profile, 'dormitory');
  const businessesEnabled = canViewBusinessesNav(profile);
  const tenancyEnabled = isModuleEnabled(profile, 'tenancy');
  const financeEnabled = isModuleEnabled(profile, 'finance');

  const checklist = demoStatus?.checklist;

  const steps: GettingStartedStep[] = useMemo(() => {
    if (!propertiesEnabled) {
      const standaloneSteps: GettingStartedStep[] = [];
      if (posEnabled || businessesEnabled) {
        standaloneSteps.push({
          id: 'business',
          title: 'Set up your business / shop',
          description: 'Review your active shop details or register a new counter.',
          completed: summary.totalBusinesses > 0 || Boolean(checklist?.hasBusiness),
          href: summary.totalBusinesses > 0 ? '/businesses' : '/businesses?new=1',
          ctaLabel: summary.totalBusinesses > 0 ? 'View businesses' : 'Add business',
        });
      }
      if (posEnabled) {
        const posHref = getPosUrl('/pos') ?? '/businesses';
        standaloneSteps.push(
          {
            id: 'pos-catalog',
            title: 'Add products or load sample POS catalog',
            description: 'Stock barcoded items or saved cafe/OTC menu items for billing.',
            completed: Boolean(checklist?.hasPosProduct),
            href: posHref,
            ctaLabel: 'Open POS',
          },
          {
            id: 'pos-checkout',
            title: 'Complete your first POS checkout',
            description: 'Scan or tap an item and issue your first GST receipt.',
            completed: Boolean(checklist?.hasPosCheckout),
            href: posHref,
            ctaLabel: 'Start billing',
          },
        );
      }
      if (lodgeEnabled) {
        standaloneSteps.push({
          id: 'lodge-rooms',
          title: 'Add your standalone lodge rooms',
          description: 'Create room numbers, categories, and nightly tariffs.',
          completed: (lodgeSummary?.totalRooms ?? 0) > 0,
          href: getPmsUrl('/lodge') ?? '/businesses',
          ctaLabel: 'Open Lodge',
        });
      }
      if (dormEnabled) {
        standaloneSteps.push({
          id: 'dorm-beds',
          title: 'Add your dormitory beds',
          description: 'Configure bed identifiers, gender policies, and monthly/daily fees.',
          completed: (dormSummary?.totalBeds ?? 0) > 0,
          href: getPmsUrl('/dormitory') ?? '/businesses',
          ctaLabel: 'Open Dormitory',
        });
      }
      return standaloneSteps;
    }

    const propertyBase = firstPropertyId ? `/properties/${firstPropertyId}` : '/properties?new=1';
    const propSteps: GettingStartedStep[] = [
      {
        id: 'property',
        title: 'Create your first property',
        description: 'Add a commercial complex, residential building, or estate address.',
        completed: summary.totalProperties > 0,
        href: '/properties?new=1',
        ctaLabel: 'Add property',
      },
      {
        id: 'building',
        title: 'Add a building',
        description: 'Define the wing, block, or tower inside your property.',
        completed: summary.totalBuildings > 0,
        href: firstPropertyId ? `${propertyBase}?new=building` : '/properties?new=1',
        ctaLabel: 'Add building',
      },
      {
        id: 'floor',
        title: 'Add a floor',
        description: 'Organize levels such as Ground Floor, First Floor, or Basement.',
        completed: summary.totalFloors > 0,
        href: firstPropertyId ? `${propertyBase}?new=floor` : '/properties?new=1',
        ctaLabel: 'Add floor',
      },
      {
        id: 'space',
        title: 'Add spaces',
        description: 'Create individual shops, rooms, or units on a floor.',
        completed: summary.totalSpaces > 0,
        href: firstPropertyId ? `${propertyBase}?new=space` : '/properties?new=1',
        ctaLabel: 'Add space',
      },
    ];

    if (businessesEnabled && hasModuleAccess(profile, 'businesses', 'manage')) {
      propSteps.push(
        {
          id: 'business',
          title: 'Register a business',
          description: 'Set up a shop, eatery, lodge, or tenant operation.',
          completed: summary.totalBusinesses > 0,
          href: '/businesses?new=1',
          ctaLabel: 'Register business',
        },
        {
          id: 'assign',
          title: 'Assign a space to a business',
          description: 'Link a physical space to a business to track occupancy.',
          completed: summary.spacesByStatus.occupied > 0,
          href: summary.totalBusinesses > 0 ? '/businesses' : '/businesses?new=1',
          ctaLabel: 'Assign space',
        },
      );
    }

    if (tenancyEnabled) {
      propSteps.push({
        id: 'rent-payment',
        title: 'Add a tenant & record your first rent collection',
        description: 'Create an active lease and post a rent receipt to Finance.',
        completed: Boolean(checklist?.hasRentPayment),
        href: checklist?.hasTenantOrLease ? '/rent' : '/tenants',
        ctaLabel: checklist?.hasTenantOrLease ? 'Record rent' : 'Add tenant',
      });
    }

    if (posEnabled) {
      propSteps.push({
        id: 'pos-sale',
        title: 'Stock a POS item & complete a sale',
        description: 'Try barcode billing or the saved cafe/OTC counter.',
        completed: Boolean(checklist?.hasPosCheckout),
        href: getPosUrl('/pos') ?? '/businesses',
        ctaLabel: 'Open POS',
      });
    }

    return propSteps;
  }, [
    summary,
    firstPropertyId,
    propertiesEnabled,
    posEnabled,
    lodgeEnabled,
    dormEnabled,
    businessesEnabled,
    tenancyEnabled,
    lodgeSummary?.totalRooms,
    dormSummary?.totalBeds,
    checklist,
    profile,
  ]);

  if (!hydrated || dismissed || steps.length === 0 || (profile && !isOwnerProfile(profile))) {
    return null;
  }

  const completedCount = steps.filter((s) => s.completed).length;
  const totalCount = steps.length;
  const isAllComplete = completedCount === totalCount;
  const nextStepId = steps.find((s) => !s.completed)?.id;
  const isCollapsed = collapsedOverride ?? isAllComplete;

  const defaultDemoMode: DemoMode =
    propertiesEnabled && posEnabled
      ? 'full'
      : !propertiesEnabled && posEnabled
        ? 'pos'
        : 'property';

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage failures
    }
  };

  const handleSeedDemo = async () => {
    setDemoBusy('seed');
    try {
      const res = await seedDemoWorkspace(defaultDemoMode);
      toast.success(
        res.seededNow ? 'Sample workspace loaded' : 'Sample workspace already loaded',
        'Try POS billing, rent collection, or reset sample data anytime.',
      );
      if (onDemoChanged) {
        await onDemoChanged();
      }
    } catch (err: unknown) {
      toast.error(
        'Could not load sample data',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setDemoBusy(null);
    }
  };

  const handleResetDemo = async () => {
    setDemoBusy('reset');
    try {
      const res = await resetDemoWorkspace();
      toast.success(
        'Sample data removed',
        res.residualCount > 0
          ? `${res.residualCount} sample record(s) with live data remain and stay tracked — reset again after removing that data.`
          : res.archivedCount > 0
            ? `Removed ${res.removedCount} sample record(s) and archived ${res.archivedCount} with live transactions.`
            : 'Your workspace is ready for your own records.',
      );
      if (onDemoChanged) {
        await onDemoChanged();
      }
    } catch (err: unknown) {
      toast.error(
        'Could not reset sample data',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setDemoBusy(null);
    }
  };

  const demoBanner = (
    <div className="px-5 py-3 sm:px-6 bg-zinc-950/70 border-b border-zinc-800/70 flex flex-wrap items-center justify-between gap-2.5">
      {demoStatus?.demoSeeded ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
            <Badge variant="accent">Demo active</Badge>
            <span>
              Exploring sample {demoStatus.demoMode ?? 'full'} data. Reset anytime in one click.
            </span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={demoBusy === 'reset'}
            disabled={demoBusy !== null}
            onClick={() => void handleResetDemo()}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset sample data</span>
          </Button>
        </>
      ) : (
        <>
          <div className="text-xs text-zinc-300">
            Want to explore first?{' '}
            <span className="text-zinc-400">
              {!propertiesEnabled && posEnabled
                ? 'Load a sample shop with tax-ready products and a recipe cafe item.'
                : 'Load a sample property, tenant lease, and POS catalog (resettable anytime).'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/import"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900/70 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-emerald-500/50 hover:text-white transition-colors"
            >
              <span>Import CSV / Excel</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={demoBusy === 'seed'}
              disabled={demoBusy !== null}
              onClick={() => void handleSeedDemo()}
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {!propertiesEnabled && posEnabled
                  ? 'Load sample POS catalog'
                  : 'Load sample portfolio'}
              </span>
            </Button>
          </div>
        </>
      )}
    </div>
  );

  const whatsNewPanel = showWhatsNew ? (
    <div className="px-5 py-3 sm:px-6 bg-emerald-500/[0.04] border-b border-zinc-800/70 space-y-2">
      <div className="text-xs font-semibold text-emerald-300">What&apos;s new in Nexestate</div>
      <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {WHATS_NEW_ITEMS.map((item) => (
          <li
            key={item.title}
            className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-2.5 text-xs"
          >
            <div className="font-medium text-zinc-100">{item.title}</div>
            <div className="mt-0.5 text-zinc-400">{item.detail}</div>
          </li>
        ))}
      </ul>
    </div>
  ) : null;

  if (isAllComplete) {
    const suggestions = [
      posEnabled && {
        label: 'Open POS billing',
        href: getPosUrl('/pos') ?? '/businesses',
        description: 'Scan items or tap saved cafe/OTC quick picks.',
      },
      lodgeEnabled && {
        label: 'Open lodge front desk',
        href: getPmsUrl('/lodge') ?? '/businesses',
        description: 'Run reservations, check-ins, and guest folios in the PMS app.',
      },
      dormEnabled && {
        label: 'Open dormitory desks',
        href: getPmsUrl('/dormitory') ?? '/businesses',
        description: 'Manage beds, resident allocations, and fees in the PMS app.',
      },
      tenancyEnabled && {
        label: 'Manage tenants & rent',
        href: '/rent',
        description: 'Track rent bills, receipts, and arrears automatically.',
      },
      financeEnabled && {
        label: 'Review your cash flow',
        href: '/finance',
        description: 'See income, expenses, and account balances.',
      },
      {
        label: 'Learn the basics',
        href: '/help',
        description: 'Glossary, support tickets, and a short guided tour.',
      },
    ].filter((item): item is { label: string; href: string; description: string } => Boolean(item));

    return (
      <Card padding="none" className="mb-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <h2 className="text-sm sm:text-base font-semibold text-zinc-100">
                You&apos;re all set — what next?
              </h2>
              <p className="text-xs text-zinc-400">
                Your workspace setup checklist is complete.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowWhatsNew((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              <Bell className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>What&apos;s new</span>
            </button>
            <IconButton aria-label="Dismiss suggestions" onClick={handleDismiss}>
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>
        </div>
        {whatsNewPanel}
        {demoStatus?.demoSeeded && demoBanner}
        <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 sm:p-4">
          {suggestions.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-3 transition-colors hover:border-emerald-500/30 hover:bg-emerald-500/[0.04]"
            >
              <span className="min-w-0 space-y-0.5">
                <span className="block text-sm font-medium text-zinc-100">{item.label}</span>
                <span className="block text-xs text-zinc-400">{item.description}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </Card>
    );
  }

  return (
    <Card padding="none" className="mb-6 overflow-hidden">
      <div className="px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-zinc-100">
                Get started with your workspace
              </h2>
              <Badge variant={isAllComplete ? 'success' : 'accent'}>
                <span className="tabular-nums">
                  {completedCount} / {totalCount}
                </span>
                <span>{isAllComplete ? 'complete' : 'completed'}</span>
              </Badge>
            </div>
            <p className="text-xs text-zinc-400 text-pretty">
              Follow these steps to go from zero to your first live rent collection or POS sale.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-auto">
          <button
            type="button"
            onClick={() => setShowWhatsNew((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800 mr-1"
          >
            <Bell className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>What&apos;s new</span>
          </button>
          <IconButton
            aria-label={isCollapsed ? 'Expand setup checklist' : 'Collapse setup checklist'}
            aria-expanded={!isCollapsed}
            onClick={() => setCollapsedOverride(!isCollapsed)}
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${isCollapsed ? '' : 'rotate-180'}`}
              aria-hidden="true"
            />
          </IconButton>
          <IconButton
            aria-label="Dismiss setup checklist"
            onClick={handleDismiss}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {whatsNewPanel}
      {demoBanner}

      {/* Progress bar */}
      <div className="px-5 py-3 sm:px-6 bg-zinc-950/50 border-b border-zinc-800/60 flex items-center gap-3">
        <progress
          className="nx-progress w-full h-2 flex-1"
          value={completedCount}
          max={totalCount}
          aria-label="Workspace setup progress"
        />
        <span className="text-xs font-medium text-zinc-300 tabular-nums shrink-0">
          {Math.round((completedCount / totalCount) * 100)}%
        </span>
      </div>

      {!isCollapsed && (
        <ol className="divide-y divide-zinc-800/70">
          {steps.map((step, index) => {
            const isNext = step.id === nextStepId;
            return (
              <li
                key={step.id}
                className={`px-5 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                  isNext ? 'bg-emerald-500/[0.04]' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {step.completed ? (
                    <CheckCircle2
                      className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        isNext ? 'text-emerald-400' : 'text-zinc-500'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-medium ${
                          step.completed
                            ? 'text-zinc-400 line-through'
                            : 'text-zinc-100'
                        }`}
                      >
                        {index + 1}. {step.title}
                      </span>
                      {isNext && <Badge variant="accent">Next step</Badge>}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {step.description}
                    </p>
                  </div>
                </div>

                {!step.completed && (
                  <Link
                    href={step.href}
                    className={`inline-flex items-center justify-center gap-1.5 min-h-9 px-3 py-1.5 rounded-[10px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-center ${
                      isNext
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200'
                    }`}
                  >
                    <span>{step.ctaLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
