'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, LifeBuoy, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { fetchAdminFunnel, fetchAdminOverview } from '@/lib/api';
import type { AdminFunnelResponse, AdminOverview } from '@/types';
import { Badge, Card, Skeleton } from '@/components/ui';

const ADMIN_SECTIONS = [
  {
    href: '/admin/accounts',
    icon: ShieldCheck,
    title: 'Account approvals',
    description:
      'Vouch for new owners, suspend access, and start audited view-as (impersonation) sessions for support.',
  },
  {
    href: '/admin/organizations',
    icon: Building2,
    title: 'Organizations & quotas',
    description:
      'Manage every workspace plan tier (free / starter / pro), complimentary billing-exempt access, and current usage.',
  },
  {
    href: '/admin/support',
    icon: LifeBuoy,
    title: 'Support tickets',
    description:
      'Read tickets from every workspace (also delivered by email) and track them from open to resolved.',
  },
] as const;

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card padding="lg">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-zinc-100">{value}</p>
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </Card>
  );
}

function AdoptionBar({
  label,
  orgs,
  total,
}: {
  label: string;
  orgs: number;
  total: number;
}) {
  const pct = total > 0 ? Math.round((orgs / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-zinc-300">{label}</span>
        <span className="text-sm text-zinc-400">
          {orgs} <span className="text-zinc-600">/ {total} orgs</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div
          className="h-full rounded-full bg-emerald-500"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function AdminDashboardPage() {
  const { profile } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [funnel, setFunnel] = useState<AdminFunnelResponse | null>(null);
  const [overviewError, setOverviewError] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      setOverviewError(false);
      const [ov, fn] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminFunnel({ limit: 15 }).catch(() => null),
      ]);
      setOverview(ov);
      setFunnel(fn);
    } catch {
      setOverviewError(true);
    }
  }, []);

  useEffect(() => {
    if (profile?.isPlatformAdmin) {
      void loadOverview();
    }
  }, [profile?.isPlatformAdmin, loadOverview]);

  if (profile && !profile.isPlatformAdmin) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <p className="text-sm text-zinc-400">Platform administrator access required.</p>
      </main>
    );
  }

  const risk = overview?.quotaRisk;
  const riskDetails = risk
    ? [
        `${risk.byResource.properties} at property limit`,
        `${risk.byResource.spaces} at space limit`,
        `${risk.byResource.seats} at seat limit`,
        `${risk.byResource.posOrdersPerMonth} at monthly POS limit`,
      ].filter((entry, index) => {
        const counts = [
          risk.byResource.properties,
          risk.byResource.spaces,
          risk.byResource.seats,
          risk.byResource.posOrdersPerMonth,
        ];
        return counts[index] > 0;
      })
    : [];

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl space-y-5 px-4 py-8 sm:px-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100">Admin dashboard</h1>
        <p className="text-sm text-zinc-400">
          Platform controls for Nexestate. Visible only to platform administrators.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {ADMIN_SECTIONS.map((section) => {
          const Icon = section.icon;
          return (
            <Link
              key={section.href}
              href={section.href}
              className="group rounded-xl border border-zinc-800 bg-zinc-900/40 p-5 transition-colors hover:border-emerald-500/40 hover:bg-zinc-900/70"
            >
              <div className="flex items-center gap-2.5">
                <Icon className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-zinc-100 group-hover:text-emerald-300">
                  {section.title}
                </h2>
              </div>
              <p className="mt-2 text-sm leading-6 text-zinc-400">{section.description}</p>
            </Link>
          );
        })}
      </div>

      <h2 className="pt-2 text-lg font-semibold text-zinc-100">Platform overview</h2>

      {overviewError && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
          Overview could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => void loadOverview()}>
            Retry
          </button>
        </p>
      )}

      {!overview && !overviewError && (
        <div className="grid gap-4 sm:grid-cols-3" aria-label="Loading overview">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}

      {overview && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Organizations"
              value={String(overview.organizations.total)}
              hint={`+${overview.organizations.createdLast30Days} in last 30 days · ${overview.organizations.billingExempt} complimentary`}
            />
            <StatCard
              label="Active seats"
              value={String(overview.platformTotals.activeSeats)}
              hint="Team members across all workspaces"
            />
            <StatCard
              label="POS orders this month"
              value={String(overview.platformTotals.posOrdersThisMonth)}
              hint="Completed checkouts, all workspaces"
            />
            <StatCard
              label="Properties"
              value={String(overview.platformTotals.properties)}
              hint={`${overview.platformTotals.spaces} spaces`}
            />
            <StatCard
              label="Database size"
              value={formatBytes(overview.platformTotals.databaseSizeBytes)}
              hint="Total project database"
            />
            <StatCard
              label="Pending approvals"
              value={String(overview.accounts.pending)}
              hint="Waiting for a vouch decision"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card padding="lg" className="space-y-4">
              <h3 className="text-base font-semibold text-zinc-100">Module adoption</h3>
              <AdoptionBar
                label="Rentals (tenants)"
                orgs={overview.moduleAdoption.rentals}
                total={overview.organizations.total}
              />
              <AdoptionBar
                label="Lodge (reservations)"
                orgs={overview.moduleAdoption.lodge}
                total={overview.organizations.total}
              />
              <AdoptionBar
                label="Dormitory (allocations)"
                orgs={overview.moduleAdoption.dormitory}
                total={overview.organizations.total}
              />
              <AdoptionBar
                label="POS (orders)"
                orgs={overview.moduleAdoption.pos}
                total={overview.organizations.total}
              />
            </Card>

            <div className="space-y-4">
              <Card padding="lg" className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-zinc-100">Signup funnel</h3>
                  <Link
                    href="/admin/accounts"
                    className="text-xs text-emerald-400 hover:underline"
                  >
                    Manage approvals
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="warning">{overview.accounts.pending} pending</Badge>
                  <Badge variant="success">{overview.accounts.approved} approved</Badge>
                  <Badge variant="neutral">{overview.accounts.revoked} revoked</Badge>
                </div>
                <p className="text-xs text-zinc-500">
                  Trial conversion and MRR arrive with billing (P1.1). Plan mix today:{' '}
                  {overview.organizations.byPlan.free} free ·{' '}
                  {overview.organizations.byPlan.starter} starter ·{' '}
                  {overview.organizations.byPlan.pro} pro.
                </p>
              </Card>

              <Card padding="lg" className="space-y-3">
                <h3 className="text-base font-semibold text-zinc-100">Activation funnel</h3>
                <div className="space-y-2 text-xs">
                  {[
                    ['Signup approved', overview.activationFunnel.signupApproved],
                    ['Onboarding completed', overview.activationFunnel.onboardingCompleted],
                    ['Demo seeded', overview.activationFunnel.demoSeeded],
                    ['First property / business', overview.activationFunnel.firstPropertyOrBusiness],
                    ['First lease / POS item', overview.activationFunnel.firstCatalogOrLease],
                    ['First rent / POS sale', overview.activationFunnel.firstRentOrSale],
                  ].map(([label, count]) => (
                    <div
                      key={String(label)}
                      className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 py-1.5"
                    >
                      <span className="text-zinc-300">{label}</span>
                      <span className="font-semibold tabular-nums text-emerald-400">
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
                {funnel && funnel.organizations.items.length > 0 && (
                  <details className="pt-1 text-xs text-zinc-400">
                    <summary className="cursor-pointer text-emerald-400 hover:underline">
                      Recent workspaces ({funnel.organizations.items.length})
                    </summary>
                    <ul className="mt-2 space-y-1.5">
                      {funnel.organizations.items.slice(0, 8).map((org) => (
                        <li
                          key={org.organizationId}
                          className="flex items-center justify-between gap-2 rounded-md border border-zinc-800/60 px-2.5 py-1.5"
                        >
                          <span className="truncate text-zinc-200">
                            {org.organizationName}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                            {Object.keys(org.milestones).length} milestones
                            {org.demoSeededAt ? ' · demo' : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </Card>

              <Card padding="lg" className="space-y-3">
                <h3 className="text-base font-semibold text-zinc-100">Quota risk</h3>
                {risk && risk.organizationsAtLimit === 0 ? (
                  <p className="text-sm text-zinc-400">
                    No organizations are at their plan limits.
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-zinc-300">
                      <span className="font-medium text-red-300">
                        {risk?.organizationsAtLimit ?? 0}
                      </span>{' '}
                      organization{(risk?.organizationsAtLimit ?? 0) === 1 ? '' : 's'} at a
                      plan limit
                    </p>
                    <p className="text-xs text-zinc-500">{riskDetails.join(' · ')}</p>
                    <Link
                      href="/admin/organizations"
                      className="inline-block text-xs text-emerald-400 hover:underline"
                    >
                      Review organizations
                    </Link>
                  </>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
