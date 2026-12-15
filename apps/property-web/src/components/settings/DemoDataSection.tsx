'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  fetchDemoStatus,
  resetDemoWorkspace,
  seedDemoWorkspace,
} from '@/lib/api';
import { isModuleEnabled, isOwnerProfile } from '@/lib/workspace-access';
import type { DemoMode, DemoStatus } from '@/types';
import { Badge, Button, Card, Skeleton, useToast } from '@/components/ui';

export function DemoDataSection() {
  const { profile } = useAuth();
  const toast = useToast();

  const isOwner = Boolean(profile && isOwnerProfile(profile));
  const propertiesEnabled = isModuleEnabled(profile, 'properties');
  const posEnabled = isModuleEnabled(profile, 'pos');

  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'seed' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setStatus(await fetchDemoStatus());
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not load sample workspace status.',
      );
    } finally {
      setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  if (!isOwner) {
    return null;
  }

  const defaultMode: DemoMode =
    propertiesEnabled && posEnabled
      ? 'full'
      : !propertiesEnabled && posEnabled
        ? 'pos'
        : 'property';

  const handleSeed = async (mode: DemoMode = defaultMode) => {
    setBusyAction('seed');
    setError(null);
    try {
      const next = await seedDemoWorkspace(mode);
      setStatus(next);
      toast.success(
        next.seededNow ? 'Sample data loaded' : 'Sample data already active',
        'Explore the seeded records across your workspace or reset anytime.',
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Could not load sample data.';
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleReset = async () => {
    setBusyAction('reset');
    setError(null);
    try {
      const next = await resetDemoWorkspace();
      setStatus(next);
      toast.success(
        'Sample data reset',
        next.residualCount > 0
          ? `Removed ${next.removedCount} sample record(s), archived ${next.archivedCount}; ${next.residualCount} with live data remain tracked — reset again after removing that data.`
          : next.archivedCount > 0
            ? `Removed ${next.removedCount} sample records and archived ${next.archivedCount} with live transactions.`
            : 'Your workspace is back to a clean slate.',
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Could not reset sample data.';
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-zinc-100">
                Sample workspace data
              </h2>
              {status?.demoSeeded && <Badge variant="accent">Demo active</Badge>}
            </div>
            <p className="text-xs text-zinc-400">
              Load a realistic Indian sample portfolio and POS catalog to test
              billing, rent, and occupancy, or reset it cleanly anytime.
            </p>
          </div>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-14 w-full" />
      ) : (
        <div className="space-y-3">
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </p>
          )}

          {status?.demoSeeded ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 text-xs text-zinc-300">
                <p className="font-medium text-zinc-100">
                  Sample {status.demoMode ?? 'full'} dataset loaded
                </p>
                <p className="text-zinc-400">
                  {status.counts.properties} property · {status.counts.spaces} spaces ·{' '}
                  {status.counts.products} POS items · {status.counts.otcItems} cafe menu ·{' '}
                  {status.counts.leases} lease
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={busyAction === 'reset'}
                disabled={busyAction !== null}
                onClick={() => void handleReset()}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset sample data</span>
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={busyAction === 'seed'}
                disabled={busyAction !== null}
                onClick={() => void handleSeed(defaultMode)}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {!propertiesEnabled && posEnabled
                    ? 'Load sample POS catalog'
                    : 'Load sample portfolio'}
                </span>
              </Button>
              {propertiesEnabled && posEnabled && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  loading={busyAction === 'seed'}
                  disabled={busyAction !== null}
                  onClick={() => void handleSeed('pos')}
                >
                  Load POS catalog only
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
