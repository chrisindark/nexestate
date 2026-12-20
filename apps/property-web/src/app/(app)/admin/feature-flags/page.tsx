'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Flag, RefreshCw, Trash2 } from 'lucide-react';
import {
  deleteAdminFeatureFlagOverride,
  fetchAdminFeatureFlags,
  setAdminFeatureFlagOverride,
  updateAdminFeatureFlag,
} from '@/lib/api';
import type { FeatureFlagAdminView } from '@/types';
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui';

export default function AdminFeatureFlagsPage() {
  const toast = useToast();
  const [flags, setFlags] = useState<FeatureFlagAdminView[]>([]);
  const [loading, setLoading] = useState(true);
  const [overrideOrg, setOverrideOrg] = useState<Record<string, string>>({});
  const [overrideReason, setOverrideReason] = useState<Record<string, string>>({});

  const loadFlags = useCallback(async () => {
    setLoading(true);
    try {
      setFlags(await fetchAdminFeatureFlags());
    } catch (err) {
      toast.error(
        'Could not load feature flags',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadFlags();
  }, [loadFlags]);

  const handlePatch = async (
    key: string,
    patch: {
      defaultEnabled?: boolean;
      killSwitch?: boolean;
      rolloutPercent?: number;
    },
  ) => {
    try {
      await updateAdminFeatureFlag(key, patch);
      toast.success(`Updated '${key}'`);
      await loadFlags();
    } catch (err) {
      toast.error(
        'Could not update flag',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleAddOverride = async (key: string, enabled: boolean) => {
    const orgId = overrideOrg[key]?.trim();
    if (!orgId) {
      toast.error('Enter an organization ID.');
      return;
    }
    try {
      await setAdminFeatureFlagOverride(key, orgId, {
        enabled,
        reason: overrideReason[key]?.trim() || null,
      });
      setOverrideOrg((prev) => ({ ...prev, [key]: '' }));
      setOverrideReason((prev) => ({ ...prev, [key]: '' }));
      toast.success(`Override saved for ${orgId}`);
      await loadFlags();
    } catch (err) {
      toast.error(
        'Could not set override',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <PageHeader
        title="Feature Flags & Rollouts"
        description="Manage global kill switches, staged percentage rollouts, and per-organization overrides."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Feature flags' },
        ]}
        actions={
          <Button variant="secondary" size="sm" onClick={() => void loadFlags()}>
            <RefreshCw className="w-4 h-4 mr-1.5" aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          {flags.map((flag) => (
            <Card key={flag.key} padding="lg" className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Flag className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-zinc-100">
                      {flag.name}
                    </h2>
                    <code className="text-xs text-zinc-400 bg-zinc-900 px-1.5 py-0.5 rounded">
                      {flag.key}
                    </code>
                    {flag.killSwitch && <Badge variant="danger">Kill switch ON</Badge>}
                  </div>
                  {flag.description && (
                    <p className="text-xs text-zinc-400">{flag.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant={flag.defaultEnabled ? 'secondary' : 'primary'}
                    onClick={() =>
                      void handlePatch(flag.key, {
                        defaultEnabled: !flag.defaultEnabled,
                      })
                    }
                  >
                    Default: {flag.defaultEnabled ? 'ON' : 'OFF'}
                  </Button>
                  <Button
                    size="sm"
                    variant={flag.killSwitch ? 'danger' : 'secondary'}
                    onClick={() =>
                      void handlePatch(flag.key, {
                        killSwitch: !flag.killSwitch,
                      })
                    }
                  >
                    {flag.killSwitch ? 'Release kill switch' : 'Kill switch'}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
                <span>Rollout: {flag.rolloutPercent}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  aria-label={`Rollout percent for ${flag.key}`}
                  value={flag.rolloutPercent}
                  onChange={(e) =>
                    void handlePatch(flag.key, {
                      rolloutPercent: Number(e.target.value),
                    })
                  }
                  className="w-48"
                />
              </div>

              <div className="border-t border-zinc-800/80 pt-3 space-y-2">
                <p className="text-xs font-medium text-zinc-400">
                  Per-organization overrides
                </p>
                {flag.overrides.length > 0 && (
                  <div className="space-y-1.5">
                    {flag.overrides.map((ov) => (
                      <div
                        key={ov.organizationId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-zinc-950/50 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <code className="text-zinc-200">{ov.organizationId}</code>
                          <Badge variant={ov.enabled ? 'success' : 'danger'}>
                            {ov.enabled ? 'forced ON' : 'forced OFF'}
                          </Badge>
                          {ov.reason && (
                            <span className="text-zinc-500">{ov.reason}</span>
                          )}
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`Remove override for ${ov.organizationId}`}
                          onClick={async () => {
                            await deleteAdminFeatureFlagOverride(
                              flag.key,
                              ov.organizationId,
                            );
                            await loadFlags();
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                  <Field label="Organization ID">
                    <Input
                      value={overrideOrg[flag.key] ?? ''}
                      onChange={(e) =>
                        setOverrideOrg((p) => ({
                          ...p,
                          [flag.key]: e.target.value,
                        }))
                      }
                      placeholder="org-..."
                    />
                  </Field>
                  <Field label="Reason">
                    <Input
                      value={overrideReason[flag.key] ?? ''}
                      onChange={(e) =>
                        setOverrideReason((p) => ({
                          ...p,
                          [flag.key]: e.target.value,
                        }))
                      }
                      placeholder="Beta cohort"
                    />
                  </Field>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleAddOverride(flag.key, true)}
                  >
                    Force ON
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleAddOverride(flag.key, false)}
                  >
                    Force OFF
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
