'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import QRCode from 'qrcode';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  confirmTwoFactor,
  setupTwoFactor,
  type TwoFactorSetup,
} from '@/lib/two-factor-api';
import { Button, Input, Modal, useToast } from './ui';

interface TwoFactorSetupModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted?: () => void | Promise<void>;
  onSkip?: () => void | Promise<void>;
  force?: boolean;
}

type Step = 'intro' | 'enroll' | 'done';

export function TwoFactorSetupModal({
  open,
  onClose,
  onCompleted,
  onSkip,
  force = false,
}: TwoFactorSetupModalProps) {
  const { completeTwoFactorChallenge } = useAuth();
  const toast = useToast();
  const [step, setStep] = useState<Step>('intro');
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep('intro');
    setSetup(null);
    setQrDataUrl('');
    setCode('');
    setRecoveryCodes([]);
    setError(null);
  }, [open]);

  const begin = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await setupTwoFactor();
      setSetup(next);
      setQrDataUrl(
        await QRCode.toDataURL(next.otpauthUrl, {
          margin: 1,
          width: 196,
          color: { dark: '#09090b', light: '#f4f4f5' },
        }),
      );
      setStep('enroll');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not start setup.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await confirmTwoFactor(code.trim());
      setRecoveryCodes(result.recoveryCodes);
      await completeTwoFactorChallenge(result.token);
      setStep('done');
      toast.success('Two-factor authentication enabled');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'That code was not accepted.');
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    await onCompleted?.();
    onClose();
  };

  const skip = async () => {
    await onSkip?.();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Secure your account with 2FA"
      description="Use an authenticator app to generate a fresh six-digit code every 30 seconds."
      closeOnBackdrop={false}
      hideCloseButton={force && step !== 'done'}
      blockClose={force && step !== 'done'}
    >
      {step === 'intro' && (
        <div className="space-y-4">
          <div className="flex gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
            <p className="text-xs leading-relaxed text-emerald-100">
              A password alone is not enough. Adding an authenticator app blocks
              attackers even if they steal your password. Phone/SMS codes are not
              used.
            </p>
          </div>
          <ol className="list-inside list-decimal space-y-1.5 text-xs text-zinc-300">
            <li>Scan the QR code with Google Authenticator, Authy, or 1Password.</li>
            <li>Enter the six-digit code it shows to confirm enrollment.</li>
            <li>Save the one-time recovery codes somewhere safe.</li>
          </ol>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {force && onSkip && (
              <Button variant="ghost" onClick={skip} disabled={busy}>
                Skip for now
              </Button>
            )}
            <Button variant="primary" onClick={begin} loading={busy}>
              Set up authenticator
            </Button>
          </div>
        </div>
      )}

      {step === 'enroll' && setup && (
        <form onSubmit={confirm} className="space-y-4">
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            {qrDataUrl && (
              <Image
                src={qrDataUrl}
                alt="Authenticator app QR code"
                width={196}
                height={196}
                unoptimized
                className="h-48 w-48 rounded-lg bg-zinc-100 p-1"
              />
            )}
            <div className="min-w-0 space-y-2">
              <p className="text-xs text-zinc-400">
                Scan with your authenticator app, or paste this secret manually:
              </p>
              <code className="block break-all rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-xs text-emerald-300">
                {setup.secret}
              </code>
              <p className="text-[11px] text-zinc-500">
                Anyone with this secret can generate your codes. Do not share it.
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="totp-code" className="block text-xs font-medium text-zinc-300">
              Six-digit code from the app
            </label>
            <Input
              id="totp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="123456"
              required
            />
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="ghost" onClick={begin} disabled={busy}>
              New secret
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Verify &amp; enable
            </Button>
          </div>
        </form>
      )}

      {step === 'done' && (
        <div className="space-y-4">
          <div className="flex gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
            <KeyRound className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
            <p className="text-xs leading-relaxed text-emerald-100">
              Save these recovery codes now. Each one works once if you lose your
              authenticator device. They will not be shown again.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {recoveryCodes.map((value) => (
              <code
                key={value}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-center font-mono text-xs tracking-wider text-zinc-200"
              >
                {value}
              </code>
            ))}
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={finish}>
              I&apos;ve saved my codes
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
