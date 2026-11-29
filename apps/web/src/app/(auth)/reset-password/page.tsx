'use client';

import React, { useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { formatAuthError } from '@/lib/auth-errors';
import { Button, Card, Field, Input } from '@/components/ui';

export default function ResetPasswordPage() {
  const router = useRouter();
  const { updatePassword, user, isLoading, isConfigured } = useAuth();

  const passwordId = useId();
  const helpId = useId();
  const toggleWarningId = useId();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmError(null);

    if (!isConfigured) {
      setError('Authentication is not configured in this environment.');
      return;
    }
    if (password.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setConfirmError('Passwords do not match.');
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      const { error: updateErr } = await updatePassword(password);
      if (updateErr) {
        setError(formatAuthError(updateErr));
      } else {
        setSuccess(true);
        setTimeout(() => {
          router.push('/dashboard');
        }, 1500);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-5 sm:p-8 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100 text-balance">
            Set a new password
          </h1>
          <p className="text-sm text-zinc-400 text-pretty">
            Choose a strong password for your Nexestate account.
          </p>
        </div>

        <Card padding="lg">
          {success ? (
            <div className="text-center space-y-3 py-2">
              <div className="mx-auto w-11 h-11 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/25">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-zinc-100">Password updated</h2>
              <p className="text-xs text-zinc-400">
                Redirecting you to your dashboard...
              </p>
            </div>
          ) : !isLoading && !user ? (
            <div className="text-center space-y-4 py-2">
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs flex items-start gap-2 text-left">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Open the recovery link sent to your email to verify your session before setting a new password.
                </span>
              </div>
              <Link
                href="/forgot-password"
                className="inline-block text-xs font-medium text-emerald-400 hover:underline"
              >
                Request a new reset link
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor={passwordId} className="block text-xs font-medium text-zinc-300">
                  New password <span className="text-rose-400" aria-hidden="true">*</span>
                </label>
                <div className="relative">
                  <Input
                    id={passwordId}
                    name="new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    enterKeyHint="next"
                    aria-describedby={helpId}
                    className="pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-describedby={toggleWarningId}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                  <span id={toggleWarningId} className="sr-only">
                    Warning: toggling this will display your password on the screen.
                  </span>
                </div>
                <p id={helpId} className="text-xs text-zinc-400">
                  Must be at least 8 characters.
                </p>
              </div>

              <Field label="Confirm new password" required error={confirmError}>
                <Input
                  name="confirm-new-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  hasError={Boolean(confirmError)}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (confirmError && e.target.value === password) {
                      setConfirmError(null);
                    }
                  }}
                  placeholder="Re-enter your new password"
                  autoComplete="new-password"
                  enterKeyHint="done"
                />
              </Field>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={isSubmitting}
                className="w-full"
              >
                {isSubmitting ? 'Updating password...' : 'Update password'}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
