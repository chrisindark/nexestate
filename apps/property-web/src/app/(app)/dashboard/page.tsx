'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { getPmsUrl, getPosUrl } from '@/lib/cross-app';
import { ExternalAppLink } from '@/components/ExternalAppLink';
import {
  AlertCircle,
  ArrowRight,
  Bed,
  BedDouble,
  Briefcase,
  Building2,
  CircleHelp,
  DoorOpen,
  ExternalLink,
  Landmark,
  Layers,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  Settings,
  ShoppingBag,
  Users as UsersIcon,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import type {
  Business,
  DashboardSection,
  DashboardSummary,
  DemoStatus,
  DormitorySummary,
  FinanceSummary,
  LodgeSummary,
  Property,
  RentSummary,
  Space,
} from '@/types';
import { fetchDashboardOverview, fetchDemoStatus, formatPaise } from '@/lib/api';
import { useAuth } from '@/context/auth-context';
import { canViewBusinessesNav, hasModuleAccess } from '@/lib/workspace-access';
import { GettingStartedCard } from '@/components/GettingStartedCard';
import { OnboardingWizard } from '@/components/OnboardingWizard';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InfoHint,
  LinkButton,
  Menu,
  MenuLink,
  PageHeader,
  Skeleton,
} from '@/components/ui';

const SPACE_TYPE_META: Record<string, { label: string; icon: LucideIcon }> = {
  commercial_retail: { label: 'Retail shop', icon: ShoppingBag },
  commercial_food: { label: 'Food & beverage', icon: Utensils },
  residential: { label: 'Residential unit', icon: Building2 },
  accommodation: { label: 'Accommodation', icon: BedDouble },
  lodge_room: { label: 'Lodge room', icon: BedDouble },
  dorm_bed: { label: 'Dormitory bed', icon: Bed },
  common_area: { label: 'Common area', icon: Landmark },
};

function getTimeGreeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardPage() {
  const {
    organizationId,
    user,
    profile,
    profileError,
    isLoading: isAuthLoading,
    isConfigured: isAuthConfigured,
  } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [rentSummary, setRentSummary] = useState<RentSummary | null>(null);
  const [financeSummary, setFinanceSummary] = useState<FinanceSummary | null>(null);
  const [lodgeSummary, setLodgeSummary] = useState<LodgeSummary | null>(null);
  const [dormSummary, setDormSummary] = useState<DormitorySummary | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [demoStatus, setDemoStatus] = useState<DemoStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [greeting, setGreeting] = useState('Welcome back');
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [showAllTypes, setShowAllTypes] = useState(false);
  const moreActionsRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setGreeting(getTimeGreeting(new Date().getHours()));
  }, []);

  const canReadProperties = hasModuleAccess(profile, 'properties', 'read');
  const canReadBusinesses = canViewBusinessesNav(profile);
  const canReadTenancy = hasModuleAccess(profile, 'tenancy', 'read');
  const canReadFinance = hasModuleAccess(profile, 'finance', 'read');
  const canReadLodge = hasModuleAccess(profile, 'lodge', 'read');
  const canReadDormitory = hasModuleAccess(profile, 'dormitory', 'read');
  const canReadPos = hasModuleAccess(profile, 'pos', 'read');

  const sections = useMemo<DashboardSection[]>(() => {
    const requested: DashboardSection[] = ['summary'];
    if (canReadProperties) requested.push('properties', 'spaces');
    if (canReadBusinesses) requested.push('businesses');
    if (canReadTenancy) requested.push('rent');
    if (canReadFinance) requested.push('finance');
    if (canReadLodge) requested.push('lodge');
    if (canReadDormitory) requested.push('dormitory');
    return requested;
  }, [
    canReadProperties,
    canReadBusinesses,
    canReadTenancy,
    canReadFinance,
    canReadLodge,
    canReadDormitory,
  ]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [overview, nextDemoStatus] = await Promise.all([
        fetchDashboardOverview(sections),
        fetchDemoStatus().catch(() => null),
      ]);
      setSummary(overview.summary ?? null);
      setProperties(overview.properties ?? []);
      setBusinesses(overview.businesses ?? []);
      setSpaces(overview.spaces ?? []);
      setRentSummary(overview.rent ?? null);
      setFinanceSummary(overview.finance ?? null);
      setLodgeSummary(overview.lodge ?? null);
      setDormSummary(overview.dormitory ?? null);
      setDemoStatus(nextDemoStatus);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load portfolio overview right now.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [sections]);

  const canLoadOverview =
    !isAuthLoading &&
    (!isAuthConfigured || !user || Boolean(profile) || profileError);

  useEffect(() => {
    if (!canLoadOverview) return;
    loadData();
  }, [canLoadOverview, loadData, profile?.organizationId]);

  const occupancyByProperty = useMemo(() => {
    const map = new Map<string, { occupied: number; total: number }>();
    for (const space of spaces) {
      if (!space.propertyId || space.status === 'inactive') continue;
      const entry = map.get(space.propertyId) ?? { occupied: 0, total: 0 };
      entry.total += 1;
      if (space.status === 'occupied') entry.occupied += 1;
      map.set(space.propertyId, entry);
    }
    return map;
  }, [spaces]);

  const orgName =
    profile?.organizationName?.trim() || 'My Property Portfolio';

  const totalSpaces = summary?.totalSpaces ?? 0;
  const occupiedCount = summary?.spacesByStatus.occupied ?? 0;
  const availableCount = summary?.spacesByStatus.available ?? 0;
  const maintenanceCount = summary?.spacesByStatus.maintenance ?? 0;

  const occupiedPct =
    totalSpaces > 0 ? Math.round((occupiedCount / totalSpaces) * 100) : 0;
  const availablePct =
    totalSpaces > 0 ? Math.round((availableCount / totalSpaces) * 100) : 0;
  const maintenancePct =
    totalSpaces > 0 ? Math.max(0, 100 - occupiedPct - availablePct) : 0;

  return (
    <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
      <PageHeader
        title={`${greeting}, ${orgName}`}
        description={
          canReadProperties
            ? 'Overview of your properties, space occupancy, and active businesses.'
            : 'Workspace overview and quick access to your active operations.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {hasModuleAccess(profile, 'properties', 'manage') && (
              <LinkButton href="/properties?new=1" variant="primary" size="sm">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add property</span>
              </LinkButton>
            )}
            {canReadPos && (
              <ExternalAppLink
                href={getPosUrl(
                  businesses.length === 1 ? `/pos/${encodeURIComponent(businesses[0].id)}` : '/pos',
                )}
                fallbackHref="/businesses"
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  hasModuleAccess(profile, 'properties', 'manage')
                    ? 'border border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500'
                }`}
              >
                <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                <span>Open POS</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
              </ExternalAppLink>
            )}
            {canReadLodge && !canReadPos && (
              <ExternalAppLink
                href={getPmsUrl('/lodge')}
                fallbackHref="/businesses"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
              >
                <BedDouble className="w-4 h-4" aria-hidden="true" />
                <span>Open Lodge</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
              </ExternalAppLink>
            )}
            {canReadDormitory && !canReadPos && !canReadLodge && (
              <ExternalAppLink
                href={getPmsUrl('/dormitory')}
                fallbackHref="/businesses"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
              >
                <Bed className="w-4 h-4" aria-hidden="true" />
                <span>Open Dormitory</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
              </ExternalAppLink>
            )}
            <>
              <button
                ref={moreActionsRef}
                type="button"
                onClick={() => setMoreActionsOpen((prev) => !prev)}
                aria-expanded={moreActionsOpen}
                aria-haspopup="dialog"
                aria-controls="dashboard-more-menu"
                aria-label="More dashboard actions"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 sm:min-h-9"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                <span>More</span>
              </button>
              <Menu
                open={moreActionsOpen}
                onClose={() => setMoreActionsOpen(false)}
                title="More actions"
                triggerRef={moreActionsRef}
                id="dashboard-more-menu"
                width={224}
              >
                {hasModuleAccess(profile, 'businesses', 'manage') && (
                  <MenuLink icon={Briefcase} label="Register business" href="/businesses?new=1" onClick={() => setMoreActionsOpen(false)} />
                )}
                {hasModuleAccess(profile, 'tenancy', 'read') && (
                  <MenuLink icon={UsersIcon} label="Tenants & leases" href="/tenants" onClick={() => setMoreActionsOpen(false)} />
                )}
                <MenuLink icon={Settings} label="Workspace & settings" href="/settings" onClick={() => setMoreActionsOpen(false)} />
                <MenuLink icon={CircleHelp} label="Help & glossary" href="/help" onClick={() => setMoreActionsOpen(false)} />
              </Menu>
            </>
          </div>
        }
      />

      <OnboardingWizard onCompleted={loadData} />

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={loadData}>
            Retry
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : summary &&
        canReadProperties &&
        summary.totalProperties === 0 &&
        businesses.length === 0 &&
        !canReadPos &&
        !canReadLodge &&
        !canReadDormitory ? (
        <div>
          <GettingStartedCard
            summary={summary}
            firstPropertyId={properties[0]?.id}
            organizationId={organizationId}
            profile={profile}
            lodgeSummary={lodgeSummary}
            dormSummary={dormSummary}
            demoStatus={demoStatus}
            onDemoChanged={loadData}
          />
          <EmptyState
            icon={Building2}
            title="Your workspace is ready"
            description="Add your first property to model its buildings, floors, and rentable spaces, then assign businesses."
            primaryAction={
              <LinkButton href="/properties?new=1" variant="primary" size="lg">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add your first property</span>
              </LinkButton>
            }
          />
        </div>
      ) : summary ? (
        <div className="space-y-6">
          <GettingStartedCard
            summary={summary}
            firstPropertyId={properties[0]?.id}
            organizationId={organizationId}
            profile={profile}
            lodgeSummary={lodgeSummary}
            dormSummary={dormSummary}
            demoStatus={demoStatus}
            onDemoChanged={loadData}
          />

          {/* Key Metric Cards */}
          {(canReadProperties || canReadBusinesses) && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
              {canReadProperties && (
                <>
                  <Link href="/properties" className="block group">
                    <Card padding="sm" className="h-full hover:border-zinc-700 transition-colors">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-xs font-medium">Properties</span>
                        <Building2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      </div>
                      <div className="mt-2 text-2xl sm:text-3xl font-bold text-zinc-100 tabular-nums group-hover:text-emerald-400 transition-colors">
                        {summary.totalProperties}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">Active properties</p>
                    </Card>
                  </Link>

                  <Link href="/properties" className="block group">
                    <Card padding="sm" className="h-full hover:border-zinc-700 transition-colors">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-xs font-medium">Buildings</span>
                        <Layers className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      </div>
                      <div className="mt-2 text-2xl sm:text-3xl font-bold text-zinc-100 tabular-nums group-hover:text-emerald-400 transition-colors">
                        {summary.totalBuildings}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">e.g. blocks or wings</p>
                    </Card>
                  </Link>

                  <Link href="/properties" className="block group">
                    <Card padding="sm" className="h-full hover:border-zinc-700 transition-colors">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-xs font-medium">Floors</span>
                        <LayoutGrid className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      </div>
                      <div className="mt-2 text-2xl sm:text-3xl font-bold text-zinc-100 tabular-nums group-hover:text-emerald-400 transition-colors">
                        {summary.totalFloors}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">Levels you have mapped</p>
                    </Card>
                  </Link>

                  <Link href="/properties" className="block group">
                    <Card padding="sm" className="h-full hover:border-zinc-700 transition-colors">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-xs font-medium">Spaces</span>
                        <DoorOpen className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      </div>
                      <div className="mt-2 text-2xl sm:text-3xl font-bold text-zinc-100 tabular-nums group-hover:text-emerald-400 transition-colors">
                        {summary.totalSpaces}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">Rooms, shops, and units</p>
                    </Card>
                  </Link>
                </>
              )}

              {canReadBusinesses && (
                <Link
                  href="/businesses"
                  className={`block group ${canReadProperties ? 'col-span-2 sm:col-span-1' : 'col-span-2 sm:col-span-1'}`}
                >
                  <Card padding="sm" className="h-full hover:border-zinc-700 transition-colors">
                    <div className="flex items-center justify-between text-zinc-400">
                      <span className="text-xs font-medium">Businesses</span>
                      <Briefcase className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    </div>
                    <div className="mt-2 text-2xl sm:text-3xl font-bold text-zinc-100 tabular-nums group-hover:text-emerald-400 transition-colors">
                      {summary.totalBusinesses}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">Active businesses</p>
                  </Card>
                </Link>
              )}
            </div>
          )}

          {/* Active Businesses & Quick POS Launch */}
          {canReadBusinesses && businesses.length > 0 && (!canReadProperties || canReadPos) && (
            <Card padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">
                    Your active businesses
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Jump directly into billing, inventory, or business settings.
                  </p>
                </div>
                <Link
                  href="/businesses"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Manage businesses</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {businesses.map((biz) => (
                  <div
                    key={biz.id}
                    className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-100 truncate">
                        {biz.name}
                      </div>
                      <div className="text-xs text-zinc-400 truncate">
                        {biz.spaceName ? biz.spaceName : 'Standalone business'}
                      </div>
                    </div>
                    {canReadPos && (
                      <ExternalAppLink
                        href={getPosUrl(`/pos/${encodeURIComponent(biz.id)}`)}
                        fallbackHref="/businesses"
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-800"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>POS</span>
                        <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
                      </ExternalAppLink>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Occupancy + Spaces by Type */}
          {canReadProperties && totalSpaces > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card padding="md" className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-zinc-100">
                  Space occupancy
                </h2>
                <span className="text-lg font-bold text-emerald-400 tabular-nums">
                  {occupiedPct}%
                </span>
              </div>

              {/* Stacked CSS Occupancy Bar */}
              <Link
                href="/properties"
                aria-label={`View properties: ${occupiedCount} occupied, ${availableCount} available, ${maintenanceCount} under maintenance`}
                className="block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <div
                  className="h-3 w-full rounded-full bg-zinc-800 overflow-hidden flex transition-opacity hover:opacity-80"
                  role="img"
                >
                  {occupiedPct > 0 && (
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${occupiedPct}%` }}
                    />
                  )}
                  {availablePct > 0 && (
                    <div
                      className="h-full bg-zinc-500"
                      style={{ width: `${availablePct}%` }}
                    />
                  )}
                  {maintenancePct > 0 && (
                    <div
                      className="h-full bg-amber-400"
                      style={{ width: `${maintenancePct}%` }}
                    />
                  )}
                </div>
              </Link>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span className="text-zinc-200 font-medium">Occupied</span>
                  </div>
                  <span className="font-semibold text-emerald-400 tabular-nums">
                    {occupiedCount}
                  </span>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-zinc-400" aria-hidden="true" />
                    <span className="text-zinc-200 font-medium">Available</span>
                  </div>
                  <span className="font-semibold text-zinc-200 tabular-nums">
                    {availableCount}
                  </span>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400" aria-hidden="true" />
                    <span className="text-zinc-200 font-medium">Maintenance</span>
                  </div>
                  <span className="font-semibold text-amber-300 tabular-nums">
                    {maintenanceCount}
                  </span>
                </div>
              </div>
            </Card>

            {/* Spaces Distribution Horizontal Bars */}
            <Card padding="md" className="lg:col-span-2 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-zinc-100">
                  Spaces by type
                </h2>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {totalSpaces} total spaces
                </span>
              </div>

              <div className="space-y-3.5">
                {Object.entries(summary.spacesByType)
                  .filter(([, count]) => showAllTypes || count > 0)
                  .map(([typeKey, count]) => {
                  const meta = SPACE_TYPE_META[typeKey] ?? {
                    label: typeKey,
                    icon: DoorOpen,
                  };
                  const Icon = meta.icon;
                  const pct =
                    totalSpaces > 0 ? Math.round((count / totalSpaces) * 100) : 0;

                  return (
                    <div key={typeKey} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 text-zinc-200 font-medium">
                          <Icon className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                          <span>{meta.label}</span>
                        </div>
                        <span className="text-zinc-300 font-semibold tabular-nums">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <progress
                        className="nx-progress w-full h-1.5"
                        value={count}
                        max={Math.max(totalSpaces, 1)}
                        aria-label={`${meta.label} spaces`}
                      />
                    </div>
                  );
                })}
                {Object.values(summary.spacesByType).some((count) => count === 0) && (
                  <button
                    type="button"
                    onClick={() => setShowAllTypes((prev) => !prev)}
                    className="text-xs font-semibold text-emerald-400 transition-colors hover:text-emerald-300"
                  >
                    {showAllTypes ? 'Hide empty types' : 'Show all types'}
                  </button>
                )}
              </div>
            </Card>
          </div>
          )}

          {/* Rent & Tenancy Live Summary (Phase 2) */}
          {rentSummary && (rentSummary.activeLeasesCount > 0 || rentSummary.totalTenantsCount > 0) && (
            <Card padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">
                    Tenancy &amp; rent overview
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Live database totals as of {rentSummary.asOfDate} ({rentSummary.timezone})
                  </p>
                </div>
                <Link
                  href="/rent"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Open rent &amp; arrears</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Active leases</div>
                  <div className="mt-1 text-lg font-bold text-zinc-100 tabular-nums">
                    {rentSummary.activeLeasesCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Outstanding rent</div>
                  <div className="mt-1 text-lg font-bold text-amber-300 tabular-nums">
                    {formatPaise(rentSummary.totalOutstandingPaise)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Overdue arrears</div>
                  <div className="mt-1 text-lg font-bold text-rose-300 tabular-nums">
                    {formatPaise(rentSummary.totalOverduePaise)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Collected this month</div>
                  <div className="mt-1 text-lg font-bold text-emerald-400 tabular-nums">
                    {formatPaise(rentSummary.collectedThisMonthPaise)}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Finance Cash-Flow Live Summary (Phase 3) */}
          {financeSummary && (
            <Card padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-base font-semibold text-zinc-100">
                      Cash flow &amp; accounts
                    </h2>
                    <InfoHint text="Includes posted shop bills, expenses, and rent receipts." />
                  </div>
                  <p className="text-xs text-zinc-400">
                    {financeSummary.fromDate} → {financeSummary.toDate} · Updated just now ·{' '}
                    {financeSummary.timezone}
                  </p>
                </div>
                <Link
                  href="/finance"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Open finance ledger</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Total income</div>
                  <div className="mt-1 text-lg font-bold text-emerald-400 tabular-nums">
                    {formatPaise(financeSummary.totalIncomePaise)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Total expenses</div>
                  <div className="mt-1 text-lg font-bold text-rose-300 tabular-nums">
                    {formatPaise(financeSummary.totalExpensePaise)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Net cash flow</div>
                  <div className="mt-1 text-lg font-bold text-zinc-100 tabular-nums">
                    {formatPaise(financeSummary.netCashFlowPaise)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Account balances</div>
                  <div className="mt-1 text-lg font-bold text-zinc-100 tabular-nums">
                    {formatPaise(financeSummary.totalAccountBalancePaise)}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Lodge & Guesthouse Live Summary (Phase 4) */}
          {lodgeSummary && (lodgeSummary.totalRooms > 0 || !canReadProperties) && (
            <Card padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">
                    Lodge &amp; guesthouse
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Live room occupancy and front desk as of {lodgeSummary.asOfDate} ({lodgeSummary.timezone})
                  </p>
                </div>
                <ExternalAppLink
                  href={getPmsUrl('/lodge')}
                  fallbackHref="/businesses"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Open lodge front desk</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </ExternalAppLink>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Rooms occupied</div>
                  <div className="mt-1 text-lg font-bold text-zinc-100 tabular-nums">
                    {lodgeSummary.occupiedRooms} / {lodgeSummary.sellableRooms} ({lodgeSummary.occupancyPercent}%)
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Arrivals / departures</div>
                  <div className="mt-1 text-lg font-bold text-zinc-100 tabular-nums">
                    {lodgeSummary.arrivalsTodayCount} in · {lodgeSummary.departuresTodayCount} out
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Folio due</div>
                  <div className="mt-1 text-lg font-bold text-amber-300 tabular-nums">
                    {formatPaise(lodgeSummary.totalOutstandingFolioPaise)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Collected this month</div>
                  <div className="mt-1 text-lg font-bold text-emerald-400 tabular-nums">
                    {formatPaise(lodgeSummary.collectedThisMonthPaise)}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Dormitory Live Summary (Phase 5) */}
          {dormSummary && (dormSummary.totalBeds > 0 || !canReadProperties) && (
            <Card padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">
                    Dormitory beds &amp; fees
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Live bed allocations and collections as of {dormSummary.asOfDate} ({dormSummary.timezone})
                  </p>
                </div>
                <ExternalAppLink
                  href={getPmsUrl('/dormitory')}
                  fallbackHref="/businesses"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Open dormitory</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </ExternalAppLink>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Beds occupied</div>
                  <div className="mt-1 text-lg font-bold text-zinc-100 tabular-nums">
                    {dormSummary.occupiedBeds} / {dormSummary.sellableBeds} ({dormSummary.occupancyPercent}%)
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Active residents</div>
                  <div className="mt-1 text-lg font-bold text-zinc-100 tabular-nums">
                    {dormSummary.activeResidentsCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Due fees</div>
                  <div className="mt-1 text-lg font-bold text-amber-300 tabular-nums">
                    {formatPaise(dormSummary.totalDueFeesPaise)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/70">
                  <div className="text-xs text-zinc-400">Collected this month</div>
                  <div className="mt-1 text-lg font-bold text-emerald-400 tabular-nums">
                    {formatPaise(dormSummary.collectedThisMonthPaise)}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Properties List */}
          {canReadProperties && properties.length > 0 && (
          <Card padding="md" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-100">
                Your properties
              </h2>
              <Link
                href="/properties"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
              >
                <span>View all</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {properties.map((p) => {
                const propSpaces = p.spaceCount ?? 0;
                const occ = occupancyByProperty.get(p.id)?.occupied ?? 0;
                const propOccPct =
                  propSpaces > 0 ? Math.round((occ / propSpaces) * 100) : 0;

                return (
                  <Link
                    key={p.id}
                    href={`/properties/${p.id}`}
                    className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-4 hover:border-emerald-500/40 transition-colors flex flex-col justify-between gap-4 group"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-zinc-100 group-hover:text-emerald-400 transition-colors truncate">
                          {p.name}
                        </h3>
                        <Badge
                          variant={p.status === 'active' ? 'success' : 'neutral'}
                        >
                          {p.status === 'active' ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <p className="text-xs text-zinc-400 line-clamp-1">
                        {p.addressLine1}, {p.city} ·{' '}
                        <span className="font-mono tabular-nums">{p.pincode}</span>
                      </p>
                    </div>

                    <div className="space-y-2 pt-3 border-t border-zinc-800/70 text-xs">
                      <div className="flex items-center justify-between text-zinc-400 tabular-nums">
                        <span>
                          {p.buildingCount ?? 0} buildings · {propSpaces} spaces
                        </span>
                        <span className="text-zinc-200 font-medium">
                          {occ} of {propSpaces} occupied ({propOccPct}%)
                        </span>
                      </div>
                      <progress
                        className="nx-progress w-full h-1.5"
                        value={occ}
                        max={Math.max(propSpaces, 1)}
                        aria-label={`${p.name} occupancy`}
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          </Card>
          )}
        </div>
      ) : null}
    </main>
  );
}
