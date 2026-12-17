'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  History,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import {
  downloadAuditLogsCsv,
  fetchAuditLogs,
  updateAuditRetention,
} from '@nexestate/api-client';
import { useAuth } from '@nexestate/auth';
import {
  AUDIT_CATEGORIES,
  AUDIT_RETENTION_PRESET_DAYS,
  type AuditCategory,
  type AuditLogEntry,
  type AuditRetentionSummary,
} from '@nexestate/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Pagination,
  Select,
  Skeleton,
  useToast,
} from '@nexestate/ui';

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  auth: 'Auth & 2FA',
  quota: 'Quotas',
  admin: 'Platform Admin',
  export: 'Exports',
  support: 'Support',
  impersonation: 'Impersonation',
  member: 'Team & Invites',
  onboarding: 'Onboarding',
  import: 'Bulk Import',
  tenancy: 'Leases & Rent',
  pos: 'POS & Inventory',
  billing: 'Billing',
  document: 'Document Vault',
  notification: 'Notifications',
  organization: 'Organization',
  system: 'System',
};

const RETENTION_PRESETS: readonly number[] = AUDIT_RETENTION_PRESET_DAYS;

/**
 * Defense-in-depth masking for display: server redaction is key-name based,
 * so string values under innocuous keys can still carry emails/IPs. Mask
 * those patterns before rendering metadata. Actor email/IP columns above
 * the fold are shown in full deliberately — they are core audit fields
 * visible only to the workspace owner.
 */
export function scrubAuditMetadataForDisplay(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(
        /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
        (match) => {
          const at = match.indexOf('@');
          return `${match.slice(0, 1)}***${match.slice(at)}`;
        },
      )
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (match) =>
        match.replace(/\.\d+$/, '.0'),
      );
  }
  if (Array.isArray(value)) return value.map(scrubAuditMetadataForDisplay);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, scrubAuditMetadataForDisplay(v)]),
    );
  }
  return value;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function formatKolkataTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function badgeVariantForCategory(
  category: string,
): 'neutral' | 'accent' | 'success' | 'warning' | 'danger' {
  if (category === 'impersonation' || category === 'quota') return 'warning';
  if (category === 'auth' || category === 'admin') return 'accent';
  if (category === 'tenancy' || category === 'pos' || category === 'document') {
    return 'success';
  }
  return 'neutral';
}

export function AuditLogSection() {
  const { profile } = useAuth();
  const toast = useToast();

  // Fail closed while the profile is loading/absent; the API enforces
  // ownership server-side regardless (defense in depth, no fetch flash).
  const canView = Boolean(
    profile && (profile.role === 'owner' || profile.isPrimaryOwner),
  );
  const loadGenerationRef = useRef(0);

  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [retention, setRetention] = useState<AuditRetentionSummary | null>(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  const [category, setCategory] = useState<AuditCategory | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [savingRetention, setSavingRetention] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadLogs = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    if (fromDate && toDate && fromDate > toDate) {
      setError('Start date must be on or before end date.');
      setLoading(false);
      return;
    }
    const generation = ++loadGenerationRef.current;
    setLoading(true);
    setError(null);
    setExpandedIds({});
    try {
      const res = await fetchAuditLogs({
        category: category || undefined,
        search: search || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        page,
        limit,
      });
      if (generation !== loadGenerationRef.current) return;
      setEntries(res.items);
      setRetention(res.retention);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setPage(res.page);
    } catch (err: unknown) {
      if (generation !== loadGenerationRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load workspace audit logs.',
      );
    } finally {
      if (generation === loadGenerationRef.current) {
        setLoading(false);
      }
    }
  }, [canView, category, search, fromDate, toDate, page, limit]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const retentionOptions = useMemo(() => {
    const maxDays = retention?.planMaxDays ?? 30;
    const set = new Set<number>();
    for (const d of RETENTION_PRESETS) {
      if (d <= maxDays) set.add(d);
    }
    set.add(maxDays);
    if (
      retention?.configuredDays !== null &&
      retention?.configuredDays !== undefined
    ) {
      // Always include the configured value so the controlled select has a
      // matching option even when an admin set it above the plan cap
      // (effective retention is clamped server-side; label explains).
      set.add(retention.configuredDays);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [retention]);

  const handleRetentionChange = async (rawValue: string) => {
    const nextDays = rawValue === 'default' ? null : Number(rawValue);
    setSavingRetention(true);
    try {
      const updated = await updateAuditRetention(nextDays);
      setRetention(updated);
      toast.success(
        nextDays === null
          ? `Audit retention reset to tier default (${updated.effectiveDays} days)`
          : `Audit retention updated to ${updated.effectiveDays} days`,
      );
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Could not update audit retention policy.',
      );
    } finally {
      setSavingRetention(false);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await downloadAuditLogsCsv({
        category: category || undefined,
        search: search || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      toast.success('Audit log CSV downloaded');
      void loadLogs();
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : 'Could not export audit logs.',
      );
    } finally {
      setExporting(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const hasFilters = Boolean(category || search || fromDate || toDate);

  if (!canView) {
    return null;
  }

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <History
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Activity &amp; audit log
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Immutable trail of security, team, tenancy, POS, vault, and
              admin actions. Retention is bounded per tier and global ceiling to
              protect database storage.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadLogs()}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={exporting}
            onClick={() => void handleExportCsv()}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {retention && (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-zinc-200">
                Retention: {retention.effectiveDays} days
              </span>
              <Badge variant="neutral">
                Plan cap: {retention.planMaxDays}d
              </Badge>
              <Badge variant="neutral">
                Global cap: {retention.globalMaxDays}d
              </Badge>
            </div>
            <p className="text-zinc-400">
              {retention.totalRows.toLocaleString('en-IN')} events stored (
              {formatBytes(retention.estimatedBytes)})
              {retention.oldestEntryAt
                ? ` · Oldest entry ${formatKolkataTimestamp(retention.oldestEntryAt)}`
                : ''}
            </p>
          </div>
          <label className="text-xs text-zinc-400 flex items-center gap-2">
            <span>Policy</span>
            <Select
              aria-label="Audit log retention policy"
              className="w-44"
              disabled={savingRetention}
              value={
                retention.configuredDays === null
                  ? 'default'
                  : String(retention.configuredDays)
              }
              onChange={(event) => void handleRetentionChange(event.target.value)}
            >
              <option value="default">
                Tier default ({retention.planDefaultDays}d)
              </option>
              {retentionOptions.map((days) => (
                <option key={days} value={String(days)}>
                  {days} days
                  {days > retention.planMaxDays
                    ? ` (above plan cap — effective ${retention.effectiveDays}d)`
                    : ''}
                </option>
              ))}
            </Select>
          </label>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search audit logs"
            placeholder="Search action, actor, resource..."
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            className="pl-8"
          />
        </div>
        <Select
          aria-label="Filter by category"
          value={category}
          onChange={(event) => {
            setCategory(event.target.value as AuditCategory | '');
            setPage(1);
          }}
        >
          <option value="">All categories</option>
          {AUDIT_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS[cat]}
            </option>
          ))}
        </Select>
        <Input
          type="date"
          aria-label="From date"
          value={fromDate}
          onChange={(event) => {
            setFromDate(event.target.value);
            setPage(1);
          }}
        />
        <Input
          type="date"
          aria-label="To date"
          value={toDate}
          onChange={(event) => {
            setToDate(event.target.value);
            setPage(1);
          }}
        />
      </div>

      {hasFilters && (
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span aria-live="polite">
            Showing {total.toLocaleString('en-IN')} matching event
            {total === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={() => {
              setCategory('');
              setSearchInput('');
              setSearch('');
              setFromDate('');
              setToDate('');
              setPage(1);
            }}
            className="text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      )}

      {loading && (
        <div className="space-y-2.5" role="status" aria-label="Loading audit logs">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void loadLogs()}
          >
            Retry
          </Button>
        </div>
      )}

      {!loading && !error && entries.length === 0 && (
        <EmptyState
          icon={ShieldAlert}
          title={hasFilters ? 'No matching audit events' : 'No audit events yet'}
          description={
            hasFilters
              ? 'Try widening the date range or clearing the category/search filters.'
              : 'Important security, billing, tenancy, POS, and document events will appear here automatically.'
          }
        />
      )}

      {!loading && !error && entries.length > 0 && (
        <div className="space-y-2">
          {entries.map((entry) => {
            const expanded = Boolean(expandedIds[entry.id]);
            const hasMeta = Object.keys(entry.metadata ?? {}).length > 0;
            const categoryLabel =
              CATEGORY_LABELS[entry.category as AuditCategory] ?? entry.category;
            return (
              <div
                key={entry.id}
                className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={badgeVariantForCategory(entry.category)}>
                        {categoryLabel}
                      </Badge>
                      <span className="font-mono text-xs font-medium text-zinc-100">
                        {entry.action}
                      </span>
                      {entry.impersonatorUserId && (
                        <Badge variant="warning">Support impersonation</Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                      <span>
                        Actor:{' '}
                        <span className="text-zinc-200">
                          {entry.actorEmail || entry.actorUserId || 'System'}
                        </span>
                      </span>
                      {entry.resourceType && (
                        <span className="font-mono text-[11px]">
                          {entry.resourceType}
                          {entry.resourceId ? `:${entry.resourceId}` : ''}
                        </span>
                      )}
                      {entry.ipAddress && (
                        <span className="font-mono text-[11px] text-zinc-500">
                          IP {entry.ipAddress}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-zinc-400">
                      {formatKolkataTimestamp(entry.createdAt)}
                    </span>
                    {hasMeta && (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={`audit-meta-${entry.id}`}
                        onClick={() => toggleExpand(entry.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-700 hover:text-white cursor-pointer"
                      >
                        <span>Details</span>
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${
                            expanded ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    )}
                  </div>
                </div>
                {expanded && hasMeta && (
                  <pre
                    id={`audit-meta-${entry.id}`}
                    className="overflow-x-auto rounded-lg border border-zinc-800/80 bg-zinc-950 p-2.5 text-[11px] text-zinc-300 font-mono"
                  >
                    {JSON.stringify(
                      scrubAuditMetadataForDisplay(entry.metadata),
                      null,
                      2,
                    )}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loading && !error && total > 0 && (
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={limit}
          onPageChange={setPage}
          onPageSizeChange={(next) => {
            setLimit(next);
            setPage(1);
          }}
        />
      )}
    </Card>
  );
}
