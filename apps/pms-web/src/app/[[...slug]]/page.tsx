'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  formatAuthError,
  setTwoFactorGrant,
  verifyTwoFactorChallenge,
} from '@nexestate/api-client';
import { isModuleEnabled, useAuth } from '@nexestate/auth';
import { getPosUrl, getPropertyUrl } from '../../lib/cross-app';
import {
  getSafeNextPath,
  initSentryStub,
} from '../../lib/pms';
import { PmsAppShell } from '../../components/PmsShell';

const FEATURES = [
  ['Zero property setup', 'Create a hotel, lodge, or dormitory workspace and start with rooms — no buildings or floors required.'],
  ['One hospitality shell', 'Front desk, reservations, folios, and housekeeping share one standalone PMS app on port 3002.'],
  ['Connected apps', 'Jump to Property (:3000) and POS (:3001) without leaving the Nexestate workspace.'],
] as const;

const STAY_KINDS = [
  ['hotel', 'Hotel PMS', 'Room types, reservations, front desk, folios, and night audit.'],
  ['lodge', 'Lodge & Guesthouse', 'Standalone rooms, check-ins, guest records, and receipts.'],
  ['dormitory', 'Dormitory & Hostel', 'Beds, resident allocations, fees, and deposits.'],
] as const;

function Note({ kind, children }: { kind: 'error' | 'success' | 'notice'; children: React.ReactNode }) {
  return (
    <p className={`pms-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}

function Field({
  label,
  ...props
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="pms-field">
      {label}
      <input className="pms-input" {...props} />
    </label>
  );
}

function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="pms-auth-wrap">
      <div className="pms-auth-card">
        <Link href="/" className="pms-brand">Nexestate <span>PMS</span></Link>
        <div>
          <h1>{title}</h1>
          <p className="pms-muted">{subtitle}</p>
        </div>
        {children}
      </div>
      <p className="pms-small" style={{ marginTop: '1rem' }}>Hospitality PMS · INR ₹ · Asia/Kolkata</p>
    </div>
  );
}

function LandingPage() {
  const propertyUrl = getPropertyUrl('/dashboard');
  const posUrl = getPosUrl('/pos');
  return (
    <div className="pms-shell">
      <header className="pms-header">
        <Link href="/" className="pms-brand">Nexestate <span>PMS</span></Link>
        <div className="pms-nav">
          {propertyUrl && (
            <a href={propertyUrl} target="_blank" rel="noopener noreferrer" className="pms-link">Property App ↗</a>
          )}
          {posUrl && (
            <a href={posUrl} target="_blank" rel="noopener noreferrer" className="pms-link">POS App ↗</a>
          )}
          <Link href="/login" className="pms-btn pms-btn-secondary">Sign in</Link>
          <Link href="/signup" className="pms-btn">Get started</Link>
        </div>
      </header>
      <main id="main-content" className="pms-hero">
        <span className="pms-badge" style={{ alignSelf: 'flex-start' }}>Hospitality PMS · Beta</span>
        <h1>One standalone PMS for hotels, lodges, and dormitories</h1>
        <p className="pms-muted" style={{ fontSize: '.95rem', maxWidth: '42rem' }}>
          Run reservations, front desk, folios, and housekeeping with zero property
          hierarchy setup, while staying connected to Property and POS apps.
        </p>
        <div className="pms-row">
          <Link href="/signup" className="pms-btn">Start onboarding</Link>
          <Link href="/stays" className="pms-btn pms-btn-secondary">Open Stays</Link>
        </div>
        <div className="pms-grid" style={{ marginTop: '1rem' }}>
          {FEATURES.map(([title, description]) => (
            <article key={title} className="pms-feature">
              <h3>{title}</h3>
              <p className="pms-muted">{description}</p>
            </article>
          ))}
        </div>
      </main>
      <footer className="pms-footer">© 2026 Nexestate PMS · INR ₹ · Asia/Kolkata</footer>
    </div>
  );
}

function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { signInWithEmail, isLoading, isConfigured, user } = useAuth();
  const nextPath = getSafeNextPath(searchParams.get('next'), '/stays');
  const queryError = searchParams.get('error');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(() =>
    queryError ? formatAuthError(queryError) : null,
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isLoading && user) router.replace(nextPath);
  }, [isLoading, user, nextPath, router]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isConfigured) return setError('Authentication is not configured in this environment.');
    if (!email.trim() || !password) return setError('Enter both your email address and password.');
    setBusy(true);
    setError(null);
    try {
      const { error: signInError } = await signInWithEmail(email.trim(), password);
      if (signInError) setError(formatAuthError(signInError));
      else router.push(nextPath);
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Sign in to Nexestate PMS" subtitle="Manage stays, front desk, and hospitality operations.">
      {!isConfigured && process.env.NODE_ENV !== 'production' && (
        <Note kind="notice">
          Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to apps/pms-web/.env.
        </Note>
      )}
      {error && <Note kind="error">{error}</Note>}
      <form className="pms-stack" onSubmit={handleSubmit}>
        <Field label="Email address" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button type="submit" className="pms-btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <div className="pms-row">
        <Link href="/forgot-password" className="pms-small">Forgot password?</Link>
        <Link href="/signup" className="pms-small">Create an account</Link>
      </div>
    </AuthFrame>
  );
}

function SignupPage() {
  const router = useRouter();
  const { signUpWithEmail, isConfigured } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isConfigured) return setError('Authentication is not configured in this environment.');
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const result = await signUpWithEmail(email.trim(), password, fullName, '/stays');
      if (result.error) setError(formatAuthError(result.error));
      else if (result.needsEmailConfirmation) {
        setSuccess('Check your inbox to confirm your email, then sign in to finish PMS onboarding.');
      } else router.push('/stays');
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Create your PMS account" subtitle="Start a standalone hospitality workspace in minutes.">
      {error && <Note kind="error">{error}</Note>}
      {success && <Note kind="success">{success}</Note>}
      <form className="pms-stack" onSubmit={handleSubmit}>
        <Field label="Full name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <Field label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field label="Password" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button type="submit" className="pms-btn" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      <Link href="/login" className="pms-small">Already have an account? Sign in</Link>
    </AuthFrame>
  );
}

function ForgotPasswordPage() {
  const { resetPasswordForEmail, isConfigured } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isConfigured) return setError('Authentication is not configured in this environment.');
    setBusy(true);
    setError(null);
    try {
      const { error: resetError } = await resetPasswordForEmail(email.trim());
      if (resetError) setError(formatAuthError(resetError));
      else setSent(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Reset your password" subtitle="We'll email a secure link to choose a new password.">
      {error && <Note kind="error">{error}</Note>}
      {sent ? (
        <Note kind="success">If that email belongs to an account, a reset link is on its way.</Note>
      ) : (
        <form className="pms-stack" onSubmit={handleSubmit}>
          <Field label="Email address" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <button type="submit" className="pms-btn" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
        </form>
      )}
      <Link href="/login" className="pms-small">Back to sign in</Link>
    </AuthFrame>
  );
}

function ResetPasswordPage() {
  const router = useRouter();
  const { user, updatePassword, isLoading } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      const { error: updateError } = await updatePassword(password);
      if (updateError) setError(formatAuthError(updateError));
      else {
        setSuccess(true);
        router.push('/stays');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Choose a new password" subtitle="Set a fresh password for your Nexestate account.">
      {!isLoading && !user && (
        <Note kind="notice">Open the reset link from your email to authorize this change.</Note>
      )}
      {error && <Note kind="error">{error}</Note>}
      {success && <Note kind="success">Password updated. Redirecting…</Note>}
      <form className="pms-stack" onSubmit={handleSubmit}>
        <Field label="New password" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Field label="Confirm password" type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        <button type="submit" className="pms-btn" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
      </form>
      <Link href="/login" className="pms-small">Back to sign in</Link>
    </AuthFrame>
  );
}

function PendingApprovalPage() {
  const router = useRouter();
  const { user, profile, accountStatus, refreshProfile, signOut } = useAuth();
  const [busy, setBusy] = useState(false);

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
      router.push('/');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Account approval pending" subtitle="Your workspace owner needs to approve access before you can open stays.">
      {accountStatus === 'revoked' && <Note kind="error">This account has been revoked. Contact your workspace owner.</Note>}
      {accountStatus === 'pending' && (
        <Note kind="notice">We&apos;re checking your approval status. Refresh once your owner approves you.</Note>
      )}
      {!accountStatus && profile && (
        <Note kind="success">Your account is active. <Link href="/stays">Open Stays</Link></Note>
      )}
      {user?.email && <p className="pms-small">Signed in as {user.email}</p>}
      <div className="pms-row">
        <button type="button" className="pms-btn pms-btn-secondary" disabled={busy} onClick={() => void refreshProfile()}>
          Refresh status
        </button>
        <button type="button" className="pms-btn pms-btn-ghost" disabled={busy} onClick={() => void handleSignOut()}>
          Sign out
        </button>
      </div>
    </AuthFrame>
  );
}

function TwoFactorPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { twoFactor, completeTwoFactorChallenge } = useAuth();
  const nextPath = getSafeNextPath(searchParams.get('next'), '/stays');
  const [mode, setMode] = useState<'code' | 'recovery'>('code');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (twoFactor?.enabled && twoFactor.verified) router.replace(nextPath);
  }, [twoFactor?.enabled, twoFactor?.verified, nextPath, router]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await verifyTwoFactorChallenge(
        mode === 'code' ? { code: code.trim() } : { recoveryCode: code.trim() },
      );
      setTwoFactorGrant(result.token);
      await completeTwoFactorChallenge(result.token);
      router.replace(nextPath);
      router.refresh();
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Two-factor verification" subtitle="Enter the current authenticator code or a one-time recovery code.">
      <div className="pms-row">
        {(['code', 'recovery'] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={`pms-btn${mode === value ? '' : ' pms-btn-secondary'}`}
            onClick={() => {
              setMode(value);
              setCode('');
            }}
          >
            {value === 'code' ? 'Authenticator code' : 'Recovery code'}
          </button>
        ))}
      </div>
      {error && <Note kind="error">{error}</Note>}
      <form className="pms-stack" onSubmit={handleSubmit}>
        <Field
          label={mode === 'code' ? 'Six-digit code' : 'One-time recovery code'}
          inputMode={mode === 'code' ? 'numeric' : 'text'}
          autoComplete="one-time-code"
          maxLength={mode === 'code' ? 6 : 32}
          placeholder={mode === 'code' ? '123456' : 'A1B2C3D4E5'}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
        />
        <button type="submit" className="pms-btn" disabled={busy}>{busy ? 'Verifying…' : 'Verify & continue'}</button>
      </form>
      <Link href="/login" className="pms-small">Back to sign in</Link>
    </AuthFrame>
  );
}

function StaysPage() {
  const { profile } = useAuth();
  return (
    <div className="pms-stack">
      <div className="pms-row">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Stays</h1>
          <p className="pms-muted">Standalone hotel, lodge, and dormitory entities — no property hierarchy required.</p>
        </div>
        <span className="pms-badge">{profile?.organizationName?.trim() || 'PMS Workspace'}</span>
      </div>
      <div className="pms-grid">
        {STAY_KINDS.map(([key, title, description]) => (
          <article key={key} className="pms-feature">
            <span className={`pms-badge${isModuleEnabled(profile, key) ? '' : ' pms-badge-muted'}`}>
              {isModuleEnabled(profile, key) ? 'Enabled' : 'Module off'}
            </span>
            <h3>{title}</h3>
            <p className="pms-muted">{description}</p>
            <p className="pms-small" style={{ marginTop: '.75rem' }}>Entity list and setup arrive in M0.3–M1.4.</p>
          </article>
        ))}
      </div>
    </div>
  );
}

function SettingsPage() {
  const { user, profile, twoFactor } = useAuth();
  return (
    <div className="pms-stack">
      <div>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Settings</h1>
        <p className="pms-muted">Account and workspace foundations for the standalone PMS app.</p>
      </div>
      <div className="pms-card pms-stack">
        <h2 style={{ margin: 0, fontSize: '1rem' }}>Account</h2>
        <p className="pms-small"><strong>Name:</strong> {profile?.fullName?.trim() || user?.email || 'Not available'}</p>
        <p className="pms-small"><strong>Email:</strong> {user?.email || 'Not signed in'}</p>
        <p className="pms-small"><strong>Workspace:</strong> {profile?.organizationName?.trim() || 'Not available'}</p>
        <p className="pms-small">
          <strong>Modules:</strong> {profile?.enabledModules?.length ? profile.enabledModules.join(', ') : 'Not available'}
        </p>
      </div>
      <div className="pms-card pms-stack">
        <h2 style={{ margin: 0, fontSize: '1rem' }}>Security</h2>
        <p className="pms-muted">
          Two-factor authentication:{' '}
          {twoFactor?.enabled
            ? twoFactor.verified ? 'enabled and verified' : 'enabled, verification pending'
            : 'not yet enabled'}
        </p>
        <p className="pms-small">Authenticator setup is shared with your Nexestate account security settings.</p>
      </div>
    </div>
  );
}

function TwoFactorSettingsPage() {
  return (
    <div className="pms-stack">
      <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Two-factor setup</h1>
      <div className="pms-card pms-stack">
        <p className="pms-muted">
          Authenticator enrollment is shared with your Nexestate account. This route is
          reserved for the PMS settings shell alongside the account settings work.
        </p>
        <Link href="/settings" className="pms-btn pms-btn-secondary">Back to settings</Link>
      </div>
    </div>
  );
}

function NotFoundPage() {
  return (
    <div className="pms-auth-wrap">
      <div className="pms-auth-card">
        <h1>Page not found</h1>
        <p className="pms-muted">
          This PMS route is not available yet. M0.2 ships only the standalone shell
          and placeholder stays/settings routes.
        </p>
        <div className="pms-row">
          <Link href="/stays" className="pms-btn">Open Stays</Link>
          <Link href="/" className="pms-btn pms-btn-secondary">Home</Link>
        </div>
      </div>
    </div>
  );
}

const ROUTE_COMPONENTS: Record<string, React.ComponentType> = {
  '/': LandingPage,
  '/login': LoginPage,
  '/signup': SignupPage,
  '/forgot-password': ForgotPasswordPage,
  '/reset-password': ResetPasswordPage,
  '/pending-approval': PendingApprovalPage,
  '/two-factor': TwoFactorPage,
  '/stays': StaysPage,
  '/settings': SettingsPage,
  '/settings/two-factor': TwoFactorSettingsPage,
};

function PmsRoutes() {
  const pathname = usePathname() || '/';
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  useEffect(() => {
    initSentryStub('client');
  }, []);

  const isAppRoute =
    normalized === '/stays' ||
    normalized.startsWith('/stays/') ||
    normalized === '/settings' ||
    normalized.startsWith('/settings/');
  const Page = ROUTE_COMPONENTS[normalized];
  const content = Page ? <Page /> : <NotFoundPage />;

  return isAppRoute ? <PmsAppShell>{content}</PmsAppShell> : content;
}

export default function PmsCatchAllPage() {
  return (
    <Suspense fallback={<div className="pms-auth-wrap"><p className="pms-muted">Loading…</p></div>}>
      <PmsRoutes />
    </Suspense>
  );
}
