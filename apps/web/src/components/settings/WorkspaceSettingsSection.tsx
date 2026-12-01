'use client';

import React, { useEffect, useState } from 'react';
import { Layers, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { updateOrganizationModules } from '@/lib/api';
import {
  isOwnerProfile,
  MODULE_CATALOG,
  ONBOARDING_PRESETS,
  ROLE_LABELS,
} from '@/lib/workspace-access';
import type { AppModuleKey, OnboardingPreset } from '@/types';
import { Badge, Button, Card, Checkbox, Field, Input, useToast } from '@/components/ui';

export function WorkspaceSettingsSection() {
  const toast = useToast();
  const { profile, refreshProfile } = useAuth();
  const canEdit = isOwnerProfile(profile);

  const [workspaceName, setWorkspaceName] = useState(profile?.organizationName ?? '');
  const [selectedModules, setSelectedModules] = useState<AppModuleKey[]>(
    profile?.enabledModules ?? [],
  );
  const [selectedPreset, setSelectedPreset] = useState<OnboardingPreset | null>(
    profile?.onboardingPreset ?? null,
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setWorkspaceName(profile.organizationName || '');
    setSelectedModules(profile.enabledModules ?? []);
    setSelectedPreset(profile.onboardingPreset ?? null);
  }, [profile]);

  if (!profile) return null;

  const toggleModule = (mod: AppModuleKey, checked: boolean) => {
    setSelectedModules((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(mod);
        if (mod === 'tenancy') next.add('properties');
      } else {
        next.delete(mod);
        if (mod === 'properties') next.delete('tenancy');
      }
      return Array.from(next);
    });
    setSelectedPreset(null);
  };

  const applyPreset = (preset: OnboardingPreset, mods: AppModuleKey[]) => {
    setSelectedPreset(preset);
    setSelectedModules([...mods]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedModules.length === 0) {
      toast.error('Select at least one module', 'Your workspace must keep at least one active module.');
      return;
    }
    setSaving(true);
    try {
      await updateOrganizationModules({
        name: workspaceName.trim() || undefined,
        enabledModules: selectedModules,
        onboardingPreset: selectedPreset ?? undefined,
        onboardingCompleted: true,
      });
      await refreshProfile();
      toast.success('Workspace updated', 'Active modules and workspace settings saved.');
    } catch (err: unknown) {
      toast.error(
        'Could not update workspace',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const roleBadgeText = profile.role
    ? profile.role === 'owner' && profile.isPrimaryOwner
      ? 'Primary Owner'
      : ROLE_LABELS[profile.role] ?? profile.role
    : 'Owner';

  return (
    <Card padding="lg" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Layers className="w-4 h-4 text-emerald-400 mt-1 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Workspace &amp; Modules</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Choose which software modules appear in this workspace.
            </p>
          </div>
        </div>
        <Badge variant="accent">{roleBadgeText}</Badge>
      </div>

      {!canEdit ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(profile.enabledModules ?? []).map((modKey) => {
              const meta = MODULE_CATALOG.find((m) => m.key === modKey);
              return (
                <Badge key={modKey} variant="success">
                  {meta?.label ?? modKey}
                </Badge>
              );
            })}
          </div>
          <p className="text-xs text-zinc-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
            <span>Only workspace owners can turn modules on or off.</span>
          </p>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          <Field label="Workspace name">
            <Input
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="My Business or Property Portfolio"
              maxLength={255}
            />
          </Field>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-300">Quick presets</span>
            <div className="flex flex-wrap gap-2">
              {ONBOARDING_PRESETS.map((item) => (
                <Button
                  key={item.preset}
                  type="button"
                  size="sm"
                  variant={selectedPreset === item.preset ? 'primary' : 'secondary'}
                  onClick={() => applyPreset(item.preset, item.modules)}
                >
                  {item.title}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-300">
              Enabled modules ({selectedModules.length})
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {MODULE_CATALOG.map((mod) => (
                <div
                  key={mod.key}
                  className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3"
                >
                  <Checkbox
                    checked={selectedModules.includes(mod.key)}
                    onChange={(e) => toggleModule(mod.key, e.target.checked)}
                    label={mod.label}
                    description={mod.description}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" size="md" loading={saving}>
              Save modules
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
