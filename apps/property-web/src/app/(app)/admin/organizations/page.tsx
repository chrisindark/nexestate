'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Building2, Search, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  fetchAdminOrganizations,
  purgeAdminOrganization,
  updateAdminOrganizationQuota,
} from '@/lib/api';
import type { AdminOrganization, OrgPlan } from '@/types';
import { AUDIT_RETENTION_PRESET_DAYS } from '@/types';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Modal,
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
  isCurrentWorkspace,
  busy,
  onPropertyPlanChange,
  onPosPlanChange,
  onExemptChange,
  onRetentionChange,
  onRequestPurge,
}: {
  org: AdminOrganization;
  isCurrentWorkspace: boolean;
  busy: boolean;
  onPropertyPlanChange: (org: AdminOrganization, plan: OrgPlan) => void;
  onPosPlanChange: (org: AdminOrganization, plan: OrgPlan) => void;
  onExemptChange: (org: AdminOrganization, exempt: boolean) => void;
  onRetentionChange: (org: AdminOrganization, days: number | null) => void;
  onRequestPurge: (org: AdminOrganization) => void;
}) {
  const propertyPlan = org.propertyPlan ?? org.plan;
  const posPlan = org.posPlan ?? org.plan;
  const retention = org.auditRetention;
  const planMaxRetentionDays =
    retention?.planMaxDays ?? retention?.globalMaxDays ?? 365;
  const retentionChoices = Array.from(
    new Set([
      ...AUDIT_RETENTION_PRESET_DAYS.filter((d) => d <= planMaxRetentionDays),
      ...(retention?.configuredDays ? [retention.configuredDays] : []),
    ]),
  ).sort((a, b) => a - b);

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
        {retention && (
          <>
            {' · '}Audit retention: {retention.effectiveDays}d (max{' '}
            {retention.planMaxDays}d)
          </>
        )}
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
        <label className="text-xs font-medium text-zinc-400">
          Audit retention
          <Select
            className="mt-1 block w-44"
            value={
              retention?.configuredDays === null ||
              retention?.configuredDays === undefined
                ? 'default'
                : String(retention.configuredDays)
            }
            disabled={busy}
            onChange={(event) =>
              onRetentionChange(
                org,
                event.target.value === 'default'
                  ? null
                  : Number(event.target.value),
              )
            }
            aria-label={`Audit retention for ${org.name}`}
          >
            <option value="default">
              Tier default ({retention?.planDefaultDays ?? 30}d)
            </option>
            {retentionChoices.map((days) => (
              <option key={days} value={String(days)}>
                {days} days
                {days > planMaxRetentionDays
                  ? ` (above plan cap — effective ${retention?.effectiveDays ?? planMaxRetentionDays}d)`
                  : ''}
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
        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={busy || isCurrentWorkspace}
            title={
              isCurrentWorkspace
                ? 'Switch to another workspace before purging this organization'
                : 'Permanently delete this workspace and all its data (2FA required)'
            }
            onClick={() => onRequestPurge(org)}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isCurrentWorkspace ? 'Active workspace' : 'Purge workspace'}</span>
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function AdminOrganizationsPage() {
  const { profile, organizationId } = useAuth();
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

  const [purgeTarget, setPurgeTarget] = useState<AdminOrganization | null>(null);
  const [confirmOrgId, setConfirmOrgId] = useState('');
  const [purgeReason, setPurgeReason] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [allowBillingExempt, setAllowBillingExempt] = useState(false);
  const [deleteOrphanAuthUsers, setDeleteOrphanAuthUsers] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgeError, setPurgeError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadGenerationRef = useRef(0);

  const load = useCallback(async () => {
    const generation = ++loadGenerationRef.current;
    setLoading(true);
    try {
      setError(null);
      const result = await fetchAdminOrganizations({
        search: search || undefined,
        page,
        limit: pageSize,
      });
      if (generation !== loadGenerationRef.current) return;
      setItems(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
      setPage(result.page);
    } catch (err: unknown) {
      if (generation !== loadGenerationRef.current) return;
      setError(
        err instanceof Error ? err.message : 'Could not load organizations.',
      );
    } finally {
      if (generation === loadGenerationRef.current) {
        setLoading(false);
      }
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
      auditRetentionDays?: number | null;
    },
    successMessage: string | ((updated: AdminOrganization) => string),
  ) => {
    setBusyId(org.id);
    try {
      const updated = await updateAdminOrganizationQuota(org.id, data);
      setItems((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      toast.success(
        typeof successMessage === 'function'
          ? successMessage(updated)
          : successMessage,
      );
    } catch (err: unknown) {
      toast.error(
        'Could not update quota',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const openPurgeModal = (org: AdminOrganization) => {
    setPurgeTarget(org);
    setConfirmOrgId('');
    setPurgeReason('');
    setTotpCode('');
    setRecoveryCode('');
    setUseRecoveryCode(false);
    setAllowBillingExempt(false);
    setDeleteOrphanAuthUsers(false);
    setPurgeError(null);
  };

  const handleConfirmPurge = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!purgeTarget) return;
    setPurgeError(null);
    setPurging(true);
    try {
      const result = await purgeAdminOrganization(purgeTarget.id, {
        confirmOrganizationId: confirmOrgId.trim(),
        reason: purgeReason.trim(),
        totpCode: useRecoveryCode ? undefined : totpCode.trim(),
        recoveryCode: useRecoveryCode ? recoveryCode.trim() : undefined,
        allowBillingExempt: purgeTarget.billingExempt ? allowBillingExempt : undefined,
        deleteOrphanAuthUsers,
      });
      setItems((prev) => prev.filter((item) => item.id !== purgeTarget.id));
      setTotal((prev) => Math.max(0, prev - 1));
      setPurgeTarget(null);
      toast.success(
        `Purged ${result.purgedOrganizationName}`,
        `Storage deleted: ${result.storageObjectsDeleted}/${result.storageObjectsAttempted} · Orphan Auth users deleted: ${result.authUsersDeleted}`,
      );
      if (result.storageWarnings.length > 0 || result.authUserWarnings.length > 0) {
        toast.info(
          'Cleanup completed with warnings',
          [...result.storageWarnings, ...result.authUserWarnings].slice(0, 2).join('; '),
        );
      }
    } catch (err: unknown) {
      setPurgeError(
        err instanceof Error ? err.message : 'Workspace purge failed.',
      );
    } finally {
      setPurging(false);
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
                isCurrentWorkspace={org.id === organizationId}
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
                onRetentionChange={(target, auditRetentionDays) =>
                  void applyUpdate(target, { auditRetentionDays }, (updated) =>
                    auditRetentionDays === null
                      ? `${updated.name} audit retention reset to tier default (${updated.auditRetention?.effectiveDays ?? '—'} days effective).`
                      : `${updated.name} audit retention set to ${updated.auditRetention?.effectiveDays ?? auditRetentionDays} days effective.`,
                  )
                }
                onRequestPurge={openPurgeModal}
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

      <Modal
        open={Boolean(purgeTarget)}
        onClose={() => {
          if (!purging) setPurgeTarget(null);
        }}
        title="Permanently purge workspace"
        size="md"
      >
        {purgeTarget && (
          <form onSubmit={(e) => void handleConfirmPurge(e)} className="space-y-4">
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold text-rose-100">
                  Irreversible deletion of {purgeTarget.name}
                </p>
                <p>
                  This deletes all properties, tenants, leases, rent receipts,
                  finance ledger entries, lodge/dormitory data, POS orders,
                  Document Vault files, and exports for{' '}
                  <span className="font-mono">{purgeTarget.id}</span>. Platform
                  audit history is preserved with organization ID cleared.
                </p>
              </div>
            </div>

            {purgeError && (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {purgeError}
              </p>
            )}

            <Field
              label={`Type "${purgeTarget.id}" to confirm`}
              required
            >
              <Input
                value={confirmOrgId}
                onChange={(e) => setConfirmOrgId(e.target.value)}
                placeholder={purgeTarget.id}
                autoComplete="off"
                required
              />
            </Field>

            <Field label="Termination / purge reason" required>
              <Input
                value={purgeReason}
                onChange={(e) => setPurgeReason(e.target.value)}
                placeholder="e.g. Test account cleanup or formal user deletion request"
                maxLength={500}
                required
              />
            </Field>

            <div className="space-y-2">
              {useRecoveryCode ? (
                <Field label="Backup recovery code (2FA step-up)" required>
                  <Input
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder="Enter one-time backup code"
                    autoComplete="off"
                    required
                  />
                </Field>
              ) : (
                <Field label="Fresh 6-digit authenticator code (2FA step-up)" required>
                  <Input
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    required
                  />
                </Field>
              )}
              <button
                type="button"
                onClick={() => setUseRecoveryCode((prev) => !prev)}
                className="text-xs text-emerald-400 hover:underline cursor-pointer"
              >
                {useRecoveryCode
                  ? 'Use 6-digit authenticator app code instead'
                  : 'Use a backup recovery code instead'}
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
              <label className="flex items-start gap-2 text-xs text-zinc-300">
                <Checkbox
                  checked={deleteOrphanAuthUsers}
                  onChange={(e) => setDeleteOrphanAuthUsers(e.target.checked)}
                />
                <span>
                  Also delete orphaned Supabase Auth users who have zero
                  remaining workspace memberships (platform admins are always
                  protected).
                </span>
              </label>

              {purgeTarget.billingExempt && (
                <label className="flex items-start gap-2 text-xs text-amber-200">
                  <Checkbox
                    checked={allowBillingExempt}
                    onChange={(e) => setAllowBillingExempt(e.target.checked)}
                  />
                  <span>
                    I confirm purging a billing-exempt (complimentary) workspace.
                  </span>
                </label>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={purging}
                onClick={() => setPurgeTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                size="sm"
                loading={purging}
                disabled={
                  confirmOrgId.trim() !== purgeTarget.id ||
                  !purgeReason.trim() ||
                  (purgeTarget.billingExempt && !allowBillingExempt) ||
                  (useRecoveryCode ? !recoveryCode.trim() : !totpCode.trim())
                }
              >
                Permanently purge workspace
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </main>
  );
}
