'use client';

import React, { useEffect, useState } from 'react';
import { Store } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { completeOnboarding, createBusiness, updateOrganizationModules } from '@/lib/api';
import { isModuleEnabled, isOwnerProfile } from '@/lib/workspace-access';
import { Badge, Button, Card, Field, Input, useToast } from '@/components/ui';

export function PosOnboardingGate({
  onCompleted,
}: {
  onCompleted?: () => void | Promise<void>;
}) {
  const toast = useToast();
  const { profile, refreshProfile } = useAuth();
  const [orgName, setOrgName] = useState('');
  const [shopName, setShopName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!orgName && profile?.organizationName) {
      setOrgName(profile.organizationName);
    }
  }, [orgName, profile?.organizationName]);

  if (!profile || profile.onboardingCompleted || !isOwnerProfile(profile)) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) {
      toast.error('Shop name required', 'Enter your shop or cafe name to start billing.');
      return;
    }

    setSubmitting(true);
    try {
      const posOnlyContext =
        !isModuleEnabled(profile, 'properties') &&
        !isModuleEnabled(profile, 'lodge') &&
        !isModuleEnabled(profile, 'dormitory');
      if (posOnlyContext) {
        // Genuine POS-only workspace: the preset completion provisions the
        // starter shop and scopes modules to POS.
        await completeOnboarding({
          preset: 'pos_only',
          organizationName: orgName.trim() || shopName.trim(),
          businessName: shopName.trim(),
        });
      } else {
        // Existing property/lodge workspace: add the shop and mark
        // onboarding complete WITHOUT touching enabledModules or preset,
        // so POS setup can never convert the workspace to pos-only.
        await createBusiness({
          name: shopName.trim(),
          businessType: 'retail_fmcg',
        });
        await updateOrganizationModules({ onboardingCompleted: true });
      }
      await refreshProfile();
      toast.success('POS shop ready', 'Add tax details/address or start scanning items.');
      if (onCompleted) await onCompleted();
    } catch (err: unknown) {
      toast.error(
        'Could not set up shop',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card padding="lg" className="border-emerald-500/30 bg-emerald-500/[0.04] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-zinc-100">
                Set up your shop counter
              </h2>
              <Badge variant="accent">POS-Only</Badge>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Start billing in 10 seconds with zero property setup. You can add tax details &amp; address anytime.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <Field label="Shop / Cafe Name" required>
          <Input
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="e.g. Indiranagar Corner Mart"
            required
          />
        </Field>
        <Field label="Workspace Name (optional)">
          <Input
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="Defaults to shop name"
          />
        </Field>
        <Button type="submit" variant="primary" size="md" loading={submitting}>
          Create my POS shop
        </Button>
      </form>
    </Card>
  );
}
