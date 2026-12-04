'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  TWO_FACTOR_INVALID_CODE,
  TWO_FACTOR_LOCKED,
} from '@/lib/api';
import { verifyTwoFactorChallenge } from '@/lib/two-factor-api';
import { setTwoFactorGrant } from '@/lib/two-factor-grant';
import { Button, Card, Field, Input, Skeleton, useToast } from '@/components/ui';
import { ThemeToggle } from '@/components/ThemeToggle';

function TwoFactorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { completeTwoFactorChallenge } = useAuth();
  const [mode, setMode] = useState<'code' | 'recovery'>('code');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rawNext = searchParams.get('next') ?? '/dashboard';
  const next =
    rawNext.startsWith('/') && !rawNext.startsWith('//')
      ? rawNext
      : '/dashboard';

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await verifyTwoFactorChallenge(
        mode === 'code' ? { code: code.trim() } : { recoveryCode: code.trim() },
      );
      setTwoFactorGrant(result.token);
      await completeTwoFactorChallenge(result.token);
      toast.success('Verified', 'Two-factor check complete.');
      router.replace(next);
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Verification failed.';
      if (message === TWO_FACTOR_LOCKED) {
        setError('Too many wrong codes. Wait 15 minutes and try again.');
      } else if (message === TWO_FACTOR_INVALID_CODE) {
        setError('That code is not valid. Check your authenticator app.');
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-full flex-1 flex flex-col bg-zinc-950 text-zinc-100">
      <header className="flex h-16 items-center justify-between border-b border-zinc-900 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-sm font-bold text-white">
            N
          </span>
          <span className="text-base font-bold tracking-tight">Nexestate</span>
        </Link>
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center p-4 sm:p-6">
        <Card padding="lg" className="w-full max-w-md space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold">Two-factor verification</h1>
              <p className="mt-1 text-xs text-zinc-400">
                Enter the current six-digit code from your authenticator app to
                continue.
              </p>
            </div>
          </div>

          <div className="flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('code');
                setCode('');
                setError(null);
              }}
              className={`rounded-lg px-3 py-1.5 ${
                mode === 'code'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-zinc-900 text-zinc-400'
              }`}
            >
              Authenticator code
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('recovery');
                setCode('');
                setError(null);
              }}
              className={`rounded-lg px-3 py-1.5 ${
                mode === 'recovery'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-zinc-900 text-zinc-400'
              }`}
            >
              Recovery code
            </button>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <Field
              label={mode === 'code' ? 'Six-digit code' : 'One-time recovery code'}
              hint={
                mode === 'code'
                  ? 'Codes refresh every 30 seconds.'
                  : 'Each recovery code works only once.'
              }
            >
              {(controlProps) => (
                <Input
                  {...controlProps}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  inputMode={mode === 'code' ? 'numeric' : 'text'}
                  autoComplete="one-time-code"
                  maxLength={mode === 'code' ? 6 : 32}
                  placeholder={mode === 'code' ? '123456' : 'A1B2C3D4E5'}
                  required
                />
              )}
            </Field>
            {error && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              Verify &amp; continue
            </Button>
          </form>

          <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Lost your device? Use a recovery code, or contact your workspace owner.
          </p>
        </Card>
      </main>
    </div>
  );
}

export default function TwoFactorPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-full items-center justify-center p-6">
          <Skeleton className="h-64 w-full max-w-md rounded-2xl" />
        </div>
      }
    >
      <TwoFactorContent />
    </Suspense>
  );
}
