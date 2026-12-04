'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { skipTwoFactor } from '@/lib/two-factor-api';
import { Button, LinkButton, Modal } from './ui';

/**
 * First-login nudge. It cannot be dismissed by clicking outside or pressing
 * Escape; the user must set up 2FA or skip. The setup itself happens on a
 * dedicated page so the QR scan, code entry and recovery codes have room.
 */
export function TwoFactorNudge() {
  const pathname = usePathname();
  const { profile, twoFactor, refreshTwoFactor } = useAuth();
  const [open, setOpen] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const onSetupPage = pathname.startsWith('/settings/two-factor');
  const shouldNudge = Boolean(
    profile && twoFactor && !twoFactor.enabled && !twoFactor.skipped,
  );

  useEffect(() => {
    setOpen(shouldNudge);
  }, [shouldNudge]);

  if (!shouldNudge || onSetupPage) return null;

  const handleSkip = async () => {
    setSkipping(true);
    try {
      await skipTwoFactor();
      await refreshTwoFactor();
      setOpen(false);
    } finally {
      setSkipping(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="Secure your account with 2FA"
      description="One more step before you start using Nexestate."
      closeOnBackdrop={false}
      hideCloseButton
      blockClose
      size="md"
    >
      <div className="space-y-4">
        <div className="flex gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
          <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-emerald-100">
            Adding an authenticator app protects your workspace even if someone
            steals your password. You will scan a QR code, confirm a six-digit
            code, and save one-time recovery codes.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={handleSkip} disabled={skipping}>
            Skip for now
          </Button>
          <LinkButton
            variant="primary"
            href={`/settings/two-factor?next=${encodeURIComponent(pathname)}`}
          >
            Set up 2FA
          </LinkButton>
        </div>
      </div>
    </Modal>
  );
}
