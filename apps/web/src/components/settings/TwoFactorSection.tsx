'use client';

import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  disableTwoFactor,
  type TwoFactorStatus,
} from '@/lib/two-factor-api';
import { clearTwoFactorGrant } from '@/lib/two-factor-grant';
import { TwoFactorSetupModal } from '../TwoFactorSetupModal';
import { Badge, Button, Card, Field, Input, useToast } from '../ui';

function describe(status: TwoFactorStatus | null): string {
  if (!status) return 'Loading security settings…';
  if (status.enabled) return 'Authenticator app codes are required at sign-in.';
  if (status.pending) return 'Setup started but not confirmed yet.';
  if (status.skipped) return 'You skipped setup. Enable it any time.';
  return 'No second factor is configured on this account.';
}

export function TwoFactorSection() {
  const { twoFactor, refreshTwoFactor } = useAuth();
  const toast = useToast();
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enabled = Boolean(twoFactor?.enabled);

  const handleDisable = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await disableTwoFactor(disableCode.trim());
      clearTwoFactorGrant();
      await refreshTwoFactor();
      setDisableCode('');
      toast.success('Two-factor authentication disabled');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not disable 2FA.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Two-factor authentication
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">{describe(twoFactor)}</p>
            </div>
          </div>
          <Badge variant={enabled ? 'success' : 'neutral'}>
            {enabled ? 'Enabled' : twoFactor?.skipped ? 'Skipped' : 'Off'}
          </Badge>
        </div>

        {enabled ? (
          <form onSubmit={handleDisable} className="space-y-2.5">
            <p className="text-xs text-zinc-400">
              To turn 2FA off, enter a current code from your authenticator app.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Authenticator code" className="min-w-48 flex-1">
                {(controlProps) => (
                  <Input
                    {...controlProps}
                    value={disableCode}
                    onChange={(event) => setDisableCode(event.target.value)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                  />
                )}
              </Field>
              <Button type="submit" variant="secondary" loading={busy}>
                Disable 2FA
              </Button>
            </div>
            {error && <p className="text-xs text-rose-300">{error}</p>}
          </form>
        ) : (
          <Button variant="primary" onClick={() => setSetupOpen(true)}>
            {twoFactor?.pending ? 'Finish setup' : 'Set up 2FA'}
          </Button>
        )}
      </Card>

      <TwoFactorSetupModal
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        onCompleted={async () => {
          await refreshTwoFactor();
        }}
      />
    </>
  );
}
