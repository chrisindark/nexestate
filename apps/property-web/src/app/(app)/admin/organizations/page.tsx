'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Search } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  fetchAdminOrganizations,
  updateAdminOrganizationQuota,
} from '@/lib/api';
import type { AdminOrganization, OrgPlan } from '@/types';
import {
  Badge,
  Card,
  Checkbox,
  Input,
  Pagination,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui';

const PLAN_OPTIONS: OrgPlan[] = ['free', 'starter', 'pro'];

function formatUsage(used: number, limit: number | null): string {
  return limit === null ? `${used} (unlimited)` : `${used}/${limit}`;
}

function OrganizationRow({
  org,
  busy,
  onPropertyPlanChange,
  onPosPlanChange,
  onExemptChange,
}: {
  org: AdminOrganization;
  busy: boolean;
  onPropertyPlanChange: (org: AdminOrganization, plan: OrgPlan) => void;
  onPosPlanChange: (org: AdminOrganization, plan: OrgPlan) => void;
  onExemptChange: (org: AdminOrganization, exempt: boolean) => void;
}) {
  const propertyPlan = org.propertyPlan ?? org.plan;
  const posPlan = org.posPlan ?? org.plan;

  return (
    <Card padding="lg" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="truncate font-medium text-zinc-100">{org.name}</span>
            <Badge variant="accent">Property: {propertyPlan}</Badge>
            <Badge variant="accent">POS: {posPlan}</Badge>
            {org.billingExempt && <Badge variant="success">Complimentary</Badge>}
          </div>
          <p className="mt-1 font-mono text-xs text-zinc-500">{org.id}</p>
        </div>
        <p className="text-xs text-zinc-500">
          Created {new Date(org.createdAt).toLocaleDateString('en-IN')}
          {' · '}
          {org.lastActiveAt
            ? `Last activity ${new Date(org.lastActiveAt).toLocaleDateString('en-IN')}`
            : 'No recorded activity yet'}
        </p>
      </div>

      <p className="text-sm text-zinc-400">
        {formatUsage(org.usage.properties, org.limits.properties)} properties ·{' '}
        {formatUsage(org.usage.spaces, org.limits.spaces)} spaces ·{' '}
        {formatUsage(org.usage.seats, org.limits.seats)} seats ·{' '}
        {formatUsage(org.usage.posOrdersPerMonth, org.limits.posOrdersPerMonth)}{' '}
        POS orders this month
      </p>

      <div className="flex flex-wrap items-end gap-4">
        <label className="text-xs font-medium text-zinc-400">
          Property plan
          <Select
            className="mt-1 block w-36"
            value={propertyPlan}
            disabled={busy || org.billingExempt}
            onChange={(event) =>
              onPropertyPlanChange(org, event.target.value as OrgPlan)
            }
            aria-label={`Property plan for ${org.name}`}
          >
            {PLAN_OPTIONS.map((plan) => (
              <option key={plan} value={plan}>
                {plan}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs font-medium text-zinc-400">
          POS plan
          <Select
            className="mt-1 block w-36"
            value={posPlan}
            disabled={busy || org.billingExempt}
            onChange={(event) =>
              onPosPlanChange(org, event.target.value as OrgPlan)
            }
            aria-label={`POS plan for ${org.name}`}
          >
            {PLAN_OPTIONS.map((plan) => (
              <option key={plan} value={plan}>
                {plan}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-2 pb-1 text-sm text-zinc-300">
          <Checkbox
            checked={org.billingExempt}
            disabled={busy}
            onChange={(event) => onExemptChange(org, event.target.checked)}
          />
          Billing exempt (unlimited)
        </label>
        {org.billingExempt && (
          <span className="pb-1 text-xs text-zinc-500">
            Plan tiers apply again once exempt is turned off.
          </span>
        )}
      </div>
    </Card>
  );
}

export default function AdminOrganizationsPage() {
  const { profile } = useAuth();
  const toast = useToast();
  const [items, setItems] = useState<AdminOrganization[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError(null);
      const result = await fetchAdminOrganizations({
        search: search || undefined,
        page,
        limit: pageSize,
      });
      setItems(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
      setPage(result.page);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not load organizations.',
      );
    } finally {
      setLoading(false);
    }
  }, [search, page, pageSize]);

  useEffect(() => {
    if (profile?.isPlatformAdmin) {
      void load();
    }
  }, [profile?.isPlatformAdmin, load]);

  const applyUpdate = async (
    org: AdminOrganization,
    data: {
      plan?: OrgPlan;
      propertyPlan?: OrgPlan;
      posPlan?: OrgPlan;
      billingExempt?: boolean;
    },
    successMessage: string,
  ) => {
    setBusyId(org.id);
    try {
      const updated = await updateAdminOrganizationQuota(org.id, data);
      setItems((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      toast.success(successMessage);
    } catch (err: unknown) {
      toast.error(
        'Could not update quota',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (profile && !profile.isPlatformAdmin) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <p className="text-sm text-zinc-400">Platform administrator access required.</p>
      </main>
    );
  }

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl space-y-5 px-4 py-8 sm:px-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
          Organizations & quotas
        </h1>
        <p className="text-sm text-zinc-400">
          Plan tiers and complimentary access for every workspace. Changes apply
          immediately to quota enforcement.
        </p>
      </header>

      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
          aria-hidden="true"
        />
        <Input
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder="Search by organization name or ID…"
          className="pl-9"
          aria-label="Search organizations"
        />
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200"
        >
          {error}
        </p>
      )}

      {loading ? (
        <div className="space-y-3" aria-label="Loading organizations">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : items.length === 0 ? (
        <Card padding="lg">
          <p className="text-sm text-zinc-400">
            {search
              ? 'No organizations match your search.'
              : 'No organizations yet.'}
          </p>
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            {items.map((org) => (
              <OrganizationRow
                key={org.id}
                org={org}
                busy={busyId === org.id}
                onPropertyPlanChange={(target, propertyPlan) =>
                  void applyUpdate(
                    target,
                    { propertyPlan },
                    `${target.name} property plan moved to ${propertyPlan}.`,
                  )
                }
                onPosPlanChange={(target, posPlan) =>
                  void applyUpdate(
                    target,
                    { posPlan },
                    `${target.name} POS plan moved to ${posPlan}.`,
                  )
                }
                onExemptChange={(target, exempt) =>
                  void applyUpdate(
                    target,
                    { billingExempt: exempt },
                    exempt
                      ? `${target.name} is now billing-exempt (unlimited).`
                      : `${target.name} is now subject to plan limits.`,
                  )
                }
              />
            ))}
          </div>
          <Pagination
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            pageSizeOptions={[25, 50, 100]}
            itemLabel="organizations"
          />
        </>
      )}

      <p>
        <Link
          href="/admin"
          className="text-sm text-emerald-400 hover:underline"
        >
          ← Admin dashboard
        </Link>
      </p>
    </main>
  );
}
