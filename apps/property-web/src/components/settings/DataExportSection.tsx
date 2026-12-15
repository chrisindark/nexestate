'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileArchive } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  fetchOrganizationExport,
  fetchOrganizationExports,
  requestOrganizationExport,
} from '@/lib/api';
import type { OrganizationExport } from '@/types';
import { Badge, Button, Card, Skeleton, useToast } from '@/components/ui';

function formatSize(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function DataExportSection() {
  const { profile } = useAuth();
  const toast = useToast();

  const canExport =
    profile?.role === 'owner' ||
    Boolean(profile?.isPrimaryOwner) ||
    Boolean(profile?.isPlatformAdmin);

  const [latest, setLatest] = useState<OrganizationExport | null>(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLatest = useCallback(async () => {
    if (!canExport) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await fetchOrganizationExports();
      if (list[0]) {
        const detail =
          list[0].status === 'succeeded'
            ? await fetchOrganizationExport(list[0].id)
            : list[0];
        setLatest(detail);
      } else {
        setLatest(null);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not load export history.',
      );
    } finally {
      setLoading(false);
    }
  }, [canExport]);

  useEffect(() => {
    void loadLatest();
  }, [loadLatest]);

  useEffect(() => {
    if (!latest || (latest.status !== 'pending' && latest.status !== 'running')) {
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const updated = await fetchOrganizationExport(latest.id);
        setLatest(updated);
      } catch {
        // ignore transient poll errors
      }
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [latest]);

  if (!canExport) {
    return null;
  }

  const handleRequestExport = async () => {
    setRequesting(true);
    setError(null);
    try {
      const result = await requestOrganizationExport();
      setLatest(result);
      if (result.status === 'succeeded') {
        toast.success('Workspace export is ready to download');
      } else if (result.status === 'failed') {
        toast.error(result.error || 'Export failed');
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Could not start data export.';
      setError(message);
      toast.error(message);
    } finally {
      setRequesting(false);
    }
  };

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <FileArchive
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Export my data
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Download a point-in-time snapshot of your workspace (JSON and CSV
              tables in a single .zip archive). Snapshot only — does not delete or
              modify any records.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={
            requesting ||
            latest?.status === 'pending' ||
            latest?.status === 'running'
          }
          onClick={handleRequestExport}
        >
          <FileArchive className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export workspace data</span>
        </Button>
      </div>

      {loading && <Skeleton className="h-16 w-full" />}

      {!loading && error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}

      {!loading && latest && (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-zinc-200">
                Latest snapshot
              </span>
              <Badge
                variant={
                  latest.status === 'succeeded'
                    ? 'success'
                    : latest.status === 'failed'
                      ? 'danger'
                      : 'warning'
                }
              >
                {latest.status === 'succeeded'
                  ? 'Ready'
                  : latest.status === 'failed'
                    ? 'Failed'
                    : 'Preparing'}
              </Badge>
            </div>
            {latest.status === 'succeeded' && latest.downloadUrl && (
              <a
                href={latest.downloadUrl}
                download={`nexestate-export-${latest.id.slice(0, 8)}.zip`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download .zip ({formatSize(latest.byteSize)})</span>
              </a>
            )}
          </div>

          {latest.status === 'failed' && latest.error && (
            <p className="text-xs text-rose-300">{latest.error}</p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-500">
            <span>#{latest.id.slice(0, 8)}</span>
            <span>
              {new Date(latest.createdAt).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </span>
            {latest.status === 'succeeded' && (
              <span>Download link expires in 1 hour</span>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
