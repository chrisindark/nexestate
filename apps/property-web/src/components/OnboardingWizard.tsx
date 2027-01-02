'use client';

import React, { useState } from 'react';
import {
  Bed,
  BedDouble,
  Building2,
  Check,
  Hotel,
  Layers,
  ShoppingBag,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { completeOnboarding, updateOrganizationModules } from '@/lib/api';
import { getPmsUrl } from '@/lib/cross-app';
import { ExternalAppLink } from '@/components/ExternalAppLink';
import {
  isOwnerProfile,
  MODULE_CATALOG,
  ONBOARDING_PRESETS,
} from '@/lib/workspace-access';
import type { AppModuleKey, OnboardingPreset } from '@/types';
import { Badge, Button, Card, Checkbox, Field, Input, useToast } from '@/components/ui';

const PRESET_ICONS: Record<OnboardingPreset, LucideIcon> = {
  pos_only: ShoppingBag,
  rentals: Building2,
  lodge: BedDouble,
  dormitory: Bed,
  hotel: Hotel,
  full: Layers,
};

export interface OnboardingWizardProps {
  onCompleted?: () => void | Promise<void>;
}

export function OnboardingWizard({ onCompleted }: OnboardingWizardProps) {
  const toast = useToast();
  const { profile, refreshProfile } = useAuth();

  const [selectedPreset, setSelectedPreset] = useState<OnboardingPreset>('pos_only');
  const [customizeModules, setCustomizeModules] = useState(false);
  const [customModules, setCustomModules] = useState<AppModuleKey[]>(['pos']);
  const [workspaceName, setWorkspaceName] = useState(profile?.organizationName || '');
  const [starterBusinessName, setStarterBusinessName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [skipping, setSkipping] = useState(false);

  if (!profile || profile.onboardingCompleted || !isOwnerProfile(profile)) {
    return null;
  }

  const presetMeta = ONBOARDING_PRESETS.find((p) => p.preset === selectedPreset) ?? ONBOARDING_PRESETS[0];

  const handleSelectPreset = (preset: OnboardingPreset) => {
    setSelectedPreset(preset);
    const meta = ONBOARDING_PRESETS.find((p) => p.preset === preset);
    if (meta) {
      setCustomModules([...meta.modules]);
    }
  };

  const toggleCustomModule = (mod: AppModuleKey, checked: boolean) => {
    setCustomModules((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(mod);
        if (mod === 'tenancy') {
          next.add('properties');
        }
      } else {
        next.delete(mod);
        if (mod === 'properties') {
          next.delete('tenancy');
        }
      }
      return Array.from(next);
    });
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    const extraModules = customizeModules
      ? customModules.filter((m) => !presetMeta.modules.includes(m))
      : undefined;

    setSubmitting(true);
    try {
      if (customizeModules && customModules.length > 0) {
        await completeOnboarding({
          preset: selectedPreset,
          organizationName: workspaceName.trim() || undefined,
          businessName: starterBusinessName.trim() || undefined,
        });
        await updateOrganizationModules({
          name: workspaceName.trim() || undefined,
          enabledModules: customModules,
          onboardingCompleted: true,
        });
      } else {
        await completeOnboarding({
          preset: selectedPreset,
          organizationName: workspaceName.trim() || undefined,
          businessName: starterBusinessName.trim() || undefined,
          extraModules,
        });
      }
      await refreshProfile();
      toast.success('Workspace tailored', 'Your active tools and navigation are ready.');
      if (onCompleted) {
        await onCompleted();
      }
    } catch (err: unknown) {
      toast.error(
        'Could not save workspace setup',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    setSkipping(true);
    try {
      await updateOrganizationModules({ onboardingCompleted: true });
      await refreshProfile();
      if (onCompleted) {
        await onCompleted();
      }
    } catch (err: unknown) {
      toast.error(
        'Could not skip setup',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSkipping(false);
    }
  };

  return (
    <Card padding="md" className="mb-6 border-emerald-500/30 bg-emerald-500/[0.03] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-semibold text-zinc-100">
                Choose how you want to use Nexestate
              </h2>
              <Badge variant="accent">Quick setup</Badge>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-zinc-400">
              Enable only the modules your business needs. You can turn tools on or off anytime in Settings.
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          loading={skipping}
          onClick={handleSkip}
        >
          Keep everything enabled
        </Button>
      </div>

      <form onSubmit={handleComplete} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ONBOARDING_PRESETS.map((item) => {
            const Icon = PRESET_ICONS[item.preset];
            const active = selectedPreset === item.preset;
            return (
              <button
                key={item.preset}
                type="button"
                onClick={() => handleSelectPreset(item.preset)}
                className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/12 ring-1 ring-emerald-500/40'
                    : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon
                    className={`w-4 h-4 ${active ? 'text-emerald-400' : 'text-zinc-400'}`}
                    aria-hidden="true"
                  />
                  {active && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-zinc-950">
                      <Check className="w-3 h-3" aria-hidden="true" />
                    </span>
                  )}
                </div>
                <div>
                  <div className="text-xs font-semibold text-zinc-100">{item.title}</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    {item.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {(selectedPreset === 'lodge' ||
          selectedPreset === 'dormitory' ||
          selectedPreset === 'hotel') && (
          <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2.5 text-xs text-zinc-300">
            {selectedPreset === 'lodge'
              ? 'Lodge'
              : selectedPreset === 'dormitory'
                ? 'Dormitory'
                : 'Hotel'}{' '}
            runs in the standalone{' '}
            <ExternalAppLink
              href={getPmsUrl(
                selectedPreset === 'lodge'
                  ? '/lodge'
                  : selectedPreset === 'dormitory'
                    ? '/dormitory'
                    : '/stays',
              )}
              fallbackHref="/businesses"
              className="font-semibold text-emerald-400 transition-colors hover:text-emerald-300"
            >
              Nexestate PMS app
            </ExternalAppLink>{' '}
            with zero property hierarchy — open it from the navigation after setup.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Workspace / Company Name" hint="Shown in your header and team invites">
            <Input
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="e.g. Green Valley Enterprises"
              maxLength={255}
            />
          </Field>

          {presetMeta.needsBusinessName && (
            <Field
              label={
                selectedPreset === 'pos_only'
                  ? 'Your Shop / Business Name'
                  : selectedPreset === 'lodge'
                    ? 'Your Lodge Name'
                    : selectedPreset === 'hotel'
                      ? 'Your Hotel Name'
                      : 'Your Dormitory / Hostel Name'
              }
              hint="We will create this starter entity automatically"
            >
              <Input
                value={starterBusinessName}
                onChange={(e) => setStarterBusinessName(e.target.value)}
                placeholder={
                  selectedPreset === 'pos_only'
                    ? 'e.g. Corner Supermart'
                    : selectedPreset === 'lodge'
                      ? 'e.g. Lakeview Guesthouse'
                      : selectedPreset === 'hotel'
                        ? 'e.g. Lakeview Hotel'
                        : 'e.g. City Student Hostel'
                }
                maxLength={255}
              />
            </Field>
          )}
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setCustomizeModules((prev) => !prev)}
            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
          >
            {customizeModules ? 'Hide custom module checkboxes' : 'Customize individual modules'}
          </button>

          {customizeModules && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
              {MODULE_CATALOG.map((mod) => (
                <Checkbox
                  key={mod.key}
                  checked={customModules.includes(mod.key)}
                  onChange={(e) => toggleCustomModule(mod.key, e.target.checked)}
                  label={mod.label}
                  description={mod.description}
                />
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <Button type="submit" variant="primary" size="md" loading={submitting}>
            Save setup &amp; continue
          </Button>
        </div>
      </form>
    </Card>
  );
}
