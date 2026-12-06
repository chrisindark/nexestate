'use client';

import React, { Suspense, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  LogOut,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { formatAuthError } from '@/lib/auth-errors';
import { Button, Card, Field, GuideSteps, Input, LinkButton } from '@/components/ui';

function getSafeNext(nextParam: string | null): string {
  if (!nextParam || !nextParam.startsWith('/') || nextParam.startsWith('//')) {
    return '/dashboard';
  }
  return nextParam;
}

function getPasswordStrength(password: string): {
  label: string;
  score: number;
  toneClass: string;
} {
  if (!password) {
    return { label: 'At least 8 characters', score: 0, toneClass: 'text-zinc-400' };
  }
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 1) {
    return { label: 'Weak — use 8+ characters with numbers or symbols', score: 1, toneClass: 'text-rose-400' };
  }
  if (score <= 2) {
    return { label: 'Fair — add uppercase letters or symbols to strengthen', score: 2, toneClass: 'text-amber-400' };
  }
  if (score === 3) {
    return { label: 'Good password strength', score: 3, toneClass: 'text-emerald-400' };
  }
  return { label: 'Strong password', score: 4, toneClass: 'text-emerald-400' };
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.26-.96 2.33-2.05 3.04l3.32 2.58c1.94-1.79 3.06-4.42 3.06-7.55 0-.73-.07-1.43-.19-2.11H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.76 0 5.08-.91 6.77-2.48l-3.32-2.58c-.92.62-2.1.99-3.45.99-2.65 0-4.9-1.79-5.7-4.2H2.88v2.64A10.22 10.22 0 0 0 12 22z"
      />
      <path
        fill="#4A90E2"
        d="M6.3 13.73A6.14 6.14 0 0 1 5.98 12c0-.6.11-1.18.32-1.73V7.63H2.88A10.22 10.22 0 0 0 1.8 12c0 1.65.4 3.21 1.08 4.37l3.42-2.64z"
      />
      <path
        fill="#FBBC05"
        d="M12 6.07c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.07 2.99 14.76 2 12 2 8.02 2 4.58 4.29 2.88 7.63l3.42 2.64C7.1 7.86 9.35 6.07 12 6.07z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.36 6.84 9.71.5.09.68-.22.68-.49 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.2-3.37-1.2-.46-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.31.1-2.73 0 0 .84-.27 2.75 1.05A9.34 9.34 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.42.2 2.47.1 2.73.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.25 10.25 0 0 0 22 12.23C22 6.58 17.52 2 12 2z" />
    </svg>
  );
}

function SignUpFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNext(searchParams.get('next'));
  const isReauth = searchParams.get('reauth') === '1';

  const {
    signUpWithEmail,
    signInWithOAuth,
    resendSignupConfirmation,
    signOut,
    isLoading,
    isConfigured,
    oauthProviders,
    user,
  } = useAuth();

  const passwordId = useId();
  const passwordHelpId = useId();
  const toggleWarningId = useId();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(
    null,
  );
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const currentUser = mounted ? user : null;

  useEffect(() => {
    if (mounted && !isLoading && currentUser && !isReauth && !pendingConfirmationEmail) {
      router.replace(nextPath);
    }
  }, [mounted, isLoading, currentUser, isReauth, pendingConfirmationEmail, nextPath, router]);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  if (mounted && !isLoading && currentUser && !isReauth && !pendingConfirmationEmail) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 py-16">
        <p className="text-sm text-zinc-400">Redirecting to your workspace...</p>
      </div>
    );
  }

  if (pendingConfirmationEmail) {
    const handleResend = async () => {
      setIsResending(true);
      setResendMessage(null);
      setError(null);
      try {
        const { error: resendErr } = await resendSignupConfirmation(
          pendingConfirmationEmail,
        );
        if (resendErr) {
          setError(formatAuthError(resendErr));
        } else {
          setResendMessage(
            'If that email is awaiting confirmation, a fresh link is on its way. Check your inbox and spam folder.',
          );
        }
      } finally {
        setIsResending(false);
      }
    };

    return (
      <div className="flex-1 flex items-center justify-center p-5 sm:p-8 py-12">
        <Card padding="lg" className="max-w-md w-full text-center space-y-5">
          <div className="mx-auto w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/25">
            <Mail className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-zinc-100">Confirm your email</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              We sent a verification link to{' '}
              <span className="text-zinc-100 font-medium break-all">
                {pendingConfirmationEmail}
              </span>
              . Open it to activate your Nexestate account.
            </p>
            <p className="text-xs text-zinc-500">
              Don&apos;t see it? Check your spam or promotions folder.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs flex items-center gap-2 text-left"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {resendMessage && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs flex items-center gap-2 text-left"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{resendMessage}</span>
            </div>
          )}

          <div className="flex flex-col gap-2.5 pt-1">
            <Button
              variant="secondary"
              size="lg"
              loading={isResending}
              onClick={handleResend}
              className="w-full"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Resend confirmation email</span>
            </Button>

            <Button
              variant="ghost"
              size="md"
              onClick={() => {
                setPendingConfirmationEmail(null);
                setError(null);
                setResendMessage(null);
              }}
              className="w-full"
            >
              Wrong email? Start over
            </Button>

            <Link
              href="/login"
              className="text-xs text-emerald-400 hover:underline font-medium py-1"
            >
              Back to sign in
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const orderedOAuthProviders = [...oauthProviders].sort((a, b) =>
    a === 'google' ? -1 : b === 'google' ? 1 : 0,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmError(null);

    if (!isConfigured) {
      setError('Authentication is not configured in this environment.');
      return;
    }
    if (!email.trim() || !password) {
      setError('Please provide both your email address and password.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setConfirmError('Passwords do not match.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const { error: signUpError, needsEmailConfirmation } = await signUpWithEmail(
        email.trim(),
        password,
        fullName,
        nextPath,
      );
      if (signUpError) {
        setError(formatAuthError(signUpError));
      } else if (needsEmailConfirmation) {
        setPendingConfirmationEmail(email.trim());
      } else {
        router.push(nextPath);
      }
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOAuth = async (provider: 'github' | 'google') => {
    setError(null);
    setOauthLoading(provider);
    try {
      const { error: oauthError } = await signInWithOAuth(provider, nextPath);
      if (oauthError) {
        setError(formatAuthError(oauthError));
      }
    } finally {
      setOauthLoading(null);
    }
  };

  const showDevConfigBanner =
    process.env.NODE_ENV !== 'production' && !isConfigured;

  return (
    <div className="flex-1 flex items-center justify-center p-5 sm:p-8 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100 text-balance">
            Create your account
          </h1>
          <p className="text-sm text-zinc-400 text-pretty">
            Set up your private workspace for properties, spaces, and daily operations.
          </p>
        </div>

        {currentUser && isReauth && (
          <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-900/70 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <span className="text-zinc-400">Signed in as </span>
              <span className="text-zinc-100 font-medium break-all">{currentUser.email}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <LinkButton href={nextPath} variant="secondary" size="sm">
                Continue
              </LinkButton>
              <Button variant="ghost" size="sm" onClick={() => signOut()}>
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Switch account</span>
              </Button>
            </div>
          </div>
        )}

        {showDevConfigBanner && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-1">
            <div className="font-semibold text-amber-300">Local development setup</div>
            <p className="text-amber-200/85 leading-relaxed">
              Provide <code className="bg-black/30 px-1 py-0.5 rounded">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
              <code className="bg-black/30 px-1 py-0.5 rounded">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in{' '}
              <code className="bg-black/30 px-1 py-0.5 rounded">apps/property-web/.env</code>.
            </p>
          </div>
        )}

        <Card padding="lg" className="space-y-5">
          {orderedOAuthProviders.length > 0 && isConfigured && (
            <>
              <div className="grid grid-cols-1 gap-2.5">
                {orderedOAuthProviders.map((provider) => (
                  <Button
                    key={provider}
                    variant="secondary"
                    size="lg"
                    loading={oauthLoading === provider}
                    disabled={Boolean(oauthLoading)}
                    onClick={() => handleOAuth(provider)}
                    className="w-full"
                  >
                    {provider === 'google' ? <GoogleIcon /> : <GitHubIcon />}
                    <span>
                      Continue with {provider === 'github' ? 'GitHub' : 'Google'}
                    </span>
                  </Button>
                ))}
              </div>
              <div className="relative flex items-center justify-center text-xs text-zinc-500">
                <span className="border-t border-zinc-800 w-full" />
                <span className="px-3 bg-surface-1 shrink-0">or register with email</span>
                <span className="border-t border-zinc-800 w-full" />
              </div>
            </>
          )}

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

            <Field
              label="Full name (optional)"
              hint="Used to greet you and label your workspace."
            >
              <Input
                name="name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Rajesh Sharma"
                autoComplete="name"
                enterKeyHint="next"
              />
            </Field>

            <Field label="Email address" required>
              <Input
                name="email"
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="owner@nexestate.in"
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="next"
              />
            </Field>

            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block text-xs font-medium text-zinc-300">
                Password <span className="text-rose-400" aria-hidden="true">*</span>
              </label>
              <div className="relative">
                <Input
                  id={passwordId}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                    if (confirmError && confirmPassword === e.target.value) {
                      setConfirmError(null);
                    }
                  }}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                  enterKeyHint="next"
                  aria-describedby={passwordHelpId}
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

              <div className="space-y-1 pt-0.5">
                {password && (
                  <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1 rounded-full ${
                          strength.score >= step
                            ? strength.score <= 1
                              ? 'bg-rose-500'
                              : strength.score === 2
                                ? 'bg-amber-400'
                                : 'bg-emerald-500'
                            : 'bg-zinc-800'
                        }`}
                      />
                    ))}
                  </div>
                )}
                <p id={passwordHelpId} className={`text-xs ${strength.toneClass}`}>
                  {strength.label}
                </p>
              </div>
            </div>

            <Field label="Confirm password" required error={confirmError}>
              <Input
                name="confirmPassword"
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
                onBlur={() => {
                  if (confirmPassword && confirmPassword !== password) {
                    setConfirmError('Passwords do not match.');
                  }
                }}
                placeholder="Re-enter your password"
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
              {isSubmitting ? 'Creating account...' : 'Create account'}
            </Button>

            <p className="pt-1 text-center text-xs text-zinc-500">
              Review our{' '}
              <Link href="/terms" className="text-emerald-400 hover:underline">
                Terms of Service
              </Link>{' '}
              and{' '}
              <Link href="/privacy" className="text-emerald-400 hover:underline">
                Privacy Policy
              </Link>{' '}
              before signing up.
            </p>

            <p className="pt-1 text-center text-xs text-zinc-400">
              Already have an account?{' '}
              <Link
                href={
                  nextPath !== '/dashboard'
                    ? `/login?next=${encodeURIComponent(nextPath)}`
                    : '/login'
                }
                className="text-emerald-400 font-medium hover:underline"
              >
                Sign in
              </Link>
            </p>
          </form>
        </Card>

        <GuideSteps
          title="What you'll set up first"
          description="A quick preview"
          steps={[
            { label: 'Add a property' },
            { label: 'Add a space' },
            { label: 'Start billing or rent tracking' },
          ]}
        />
      </div>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center p-6 text-sm text-zinc-400">
          Loading sign up...
        </div>
      }
    >
      <SignUpFormContent />
    </Suspense>
  );
}
