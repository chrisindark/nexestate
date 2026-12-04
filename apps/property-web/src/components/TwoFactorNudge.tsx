'use client';

import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/auth-context';
import { skipTwoFactor } from '@/lib/two-factor-api';
import { TwoFactorSetupModal } from './TwoFactorSetupModal';

/**
 * Prominent first-login nudge. It cannot be dismissed by clicking outside or
 * pressing Escape; the user must explicitly set up 2FA or choose to skip.
 */
export function TwoFactorNudge() {
  const { profile, twoFactor, refreshTwoFactor } = useAuth();
  const [open, setOpen] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const shouldNudge = Boolean(
    profile && twoFactor && !twoFactor.enabled && !twoFactor.skipped,
  );

  useEffect(() => {
    setOpen(shouldNudge);
  }, [shouldNudge]);

  if (!shouldNudge) return null;

  const handleSkip = async () => {
    setSkipping(true);
    try {
      await skipTwoFactor();
      await refreshTwoFactor();
    } finally {
      setSkipping(false);
    }
  };

  return (
    <TwoFactorSetupModal
      open={open}
      onClose={() => setOpen(false)}
      onSkip={skipping ? undefined : handleSkip}
      force
    />
  );
}
