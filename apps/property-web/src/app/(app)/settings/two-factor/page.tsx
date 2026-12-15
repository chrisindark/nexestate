'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  confirmTwoFactor,
  setupTwoFactor,
  type TwoFactorSetup,
} from '@/lib/two-factor-api';
import { getSafeNextPath } from '@/lib/safe-next';
import {
  formatRecoveryCodesFile,
  RECOVERY_CODES_FILENAME,
} from '@/lib/two-factor-recovery';
import {
  Button,
  Card,
  Field,
  GuideSteps,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui';
import { ActiveSessionsSection } from '@/components/settings/ActiveSessionsSection';

type Step = 'guide' | 'enroll' | 'done';

const STEP_LABELS = [
  { label: 'Read the guide' },
  { label: 'Scan & confirm' },
  { label: 'Save recovery codes' },
];

function TwoFactorSetupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { twoFactor, refreshTwoFactor, completeTwoFactorChallenge } = useAuth();
  const [step, setStep] = useState<Step>('guide');
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const next = getSafeNextPath(searchParams.get('next'), '/settings');

  const currentStep = step === 'guide' ? 0 : step === 'enroll' ? 1 : 2;

  useEffect(() => {
    if (step === 'guide' && twoFactor?.enabled) router.replace('/settings');
  }, [step, twoFactor?.enabled, router]);

  const begin = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await setupTwoFactor();
      setSetup(result);
      setQrDataUrl(
        await QRCode.toDataURL(result.otpauthUrl, {
          margin: 1,
          width: 196,
          color: { dark: '#09090b', light: '#f4f4f5' },
        }),
      );
      setCode('');
      setStep('enroll');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not start setup.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = code.trim();
    if (!/^\d{6}$/.test(value)) {
      setError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await confirmTwoFactor(value);
      setRecoveryCodes(result.recoveryCodes);
      // The grant is stored synchronously; the status/profile refreshes are
      // best-effort and must not hide the one-time recovery codes on failure.
      void completeTwoFactorChallenge(result.token).catch(() => {});
      setStep('done');
      toast.success('Two-factor authentication enabled');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'That code was not accepted.');
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopied(true);
      toast.success('Recovery codes copied');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const downloadCodes = () => {
    const blob = new Blob([formatRecoveryCodesFile(recoveryCodes)], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = RECOVERY_CODES_FILENAME;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const finish = async () => {
    try {
      await refreshTwoFactor();
    } catch {
      // Navigation is more important than a status refresh here.
    }
    router.replace(next);
    router.refresh();
  };

  return (
    <main
      id="main-content"
      className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <PageHeader
        title="Set up two-factor authentication"
        description="Add an authenticator app so a stolen password is not enough to enter your workspace."
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Settings', href: '/settings' },
          { label: 'Set up 2FA' },
        ]}
      />

      <GuideSteps
        title="Setup progress"
        description="Three short steps"
        steps={STEP_LABELS}
        current={currentStep}
      />

      {step === 'guide' && (
        <Card padding="lg" className="space-y-5">
          <div className="flex gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
            <ShieldCheck
              className="h-5 w-5 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
            <p className="text-sm leading-relaxed text-emerald-100">
              You will need an authenticator app on your phone or computer. We
              do not use SMS or phone calls for codes.
            </p>
          </div>
          <ol className="list-inside list-decimal space-y-2 text-sm leading-relaxed text-zinc-300">
            <li>Install Google Authenticator, Authy, 1Password, or another TOTP app.</li>
            <li>Scan the QR code (or paste the secret) into the app.</li>
            <li>Enter the six-digit code the app shows to confirm enrollment.</li>
            <li>Copy or download your recovery codes and store them somewhere private.</li>
          </ol>
          {error && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Link href="/settings" className="rounded-xl px-4 py-2 text-sm text-zinc-400 hover:text-zinc-100">
              Back to settings
            </Link>
            <Button variant="primary" onClick={begin} loading={busy}>
              Start setup
            </Button>
          </div>
        </Card>
      )}

      {step === 'enroll' && setup && (
        <Card padding="lg" className="space-y-5">
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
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
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                1. Scan the QR code
              </h2>
              <p className="text-xs text-zinc-400">
                In your authenticator app, add a new account and scan this code.
                If scanning is not possible, paste this secret instead:
              </p>
              <code className="block break-all rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-xs text-emerald-300">
                {setup.secret}
              </code>
              <p className="text-[11px] text-zinc-500">
                Anyone with this secret can generate your codes. Do not share it.
              </p>
            </div>
          </div>

          <form onSubmit={confirm} className="space-y-4 border-t border-zinc-800 pt-5">
            <h2 className="text-sm font-semibold text-zinc-100">
              2. Enter the six-digit code
            </h2>
            <Field
              label="Code from your authenticator app"
              hint="Codes refresh every 30 seconds."
              error={error}
              required
              className="max-w-xs"
            >
              {(controlProps) => (
                <Input
                  {...controlProps}
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value);
                    if (error) setError(null);
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                />
              )}
            </Field>
            <div className="flex flex-wrap justify-between gap-2">
              <Button type="button" variant="ghost" onClick={begin} disabled={busy}>
                New secret
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                Verify &amp; enable
              </Button>
            </div>
          </form>
        </Card>
      )}

      {step === 'done' && (
        <Card padding="lg" className="space-y-5">
          <div className="flex gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
            <KeyRound className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
            <div className="space-y-1 text-sm leading-relaxed text-emerald-100">
              <p className="font-semibold">Save these recovery codes now</p>
              <p className="text-xs">
                Each code works once if you lose your authenticator device. They
                will not be shown again.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {recoveryCodes.map((value) => (
              <code
                key={value}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 text-center font-mono text-xs tracking-wider text-zinc-200"
              >
                {value}
              </code>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={copyCodes}>
              {copied ? (
                <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy all codes'}
            </Button>
            <Button variant="secondary" onClick={downloadCodes}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download .txt
            </Button>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-xs leading-relaxed text-zinc-400">
            <p className="font-semibold text-zinc-200">How to use them later</p>
            <p className="mt-1">
              At sign-in choose <strong>Recovery code</strong> on the two-factor
              screen and enter one code. Each code is single-use. If you run low,
              disable and re-enable 2FA in Settings to get a fresh set.
            </p>
            <Link
              href="/help#two-factor-authentication"
              className="mt-2 inline-block font-semibold text-emerald-400 hover:text-emerald-300"
            >
              Read the full 2FA guide
            </Link>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" onClick={finish}>
              I&apos;ve saved my codes
            </Button>
          </div>
        </Card>
      )}

      <ActiveSessionsSection />

      <Card padding="md" className="text-xs leading-relaxed text-zinc-400">
        <p className="font-semibold text-zinc-200">Need help?</p>
        <p className="mt-1">
          Use an authenticator app for the six-digit sign-in code. If your device
          is lost or replaced, sign in with an unused recovery code, then disable
          and re-enable 2FA to get a new set.
        </p>
      </Card>
    </main>
  );
}

export default function TwoFactorSetupPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto w-full px-4 py-8">
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      }
    >
      <TwoFactorSetupContent />
    </Suspense>
  );
}
