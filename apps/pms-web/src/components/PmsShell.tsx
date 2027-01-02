'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  isModuleEnabled,
  isOwnerProfile,
  isPmsRouteEnabled,
  useAuth,
} from '@nexestate/auth';
import { completeOnboarding, updateOrganizationModules } from '@nexestate/api-client';
import { getPosUrl, getPropertyUrl } from '../lib/cross-app';

const PMS_NAV_ITEMS = [
  { href: '/stays', label: 'Stays' },
  { href: '/lodge', label: 'Lodge' },
  { href: '/dormitory', label: 'Dormitory' },
  { href: '/settings', label: 'Settings' },
] as const;

function getInitials(fullName?: string | null, email?: string | null): string {
  const name = fullName?.trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }
  return email?.split('@')[0]?.trim().slice(0, 2).toUpperCase() || 'PM';
}

export function PmsNavigation() {
  const pathname = usePathname();
  const { profile } = useAuth();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const items = PMS_NAV_ITEMS.filter((item) =>
    isPmsRouteEnabled(mounted ? profile : null, item.href),
  );
  const propertyUrl = getPropertyUrl('/dashboard');
  const posUrl = getPosUrl('/pos');

  return (
    <header className="pms-header">
      <div className="pms-nav">
        <Link href="/stays" className="pms-brand">Nexestate <span>PMS</span></Link>
        <nav aria-label="PMS primary navigation" className="pms-nav">
          {items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`pms-link${active ? ' is-active' : ''}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="pms-nav">
        {propertyUrl && (
          <a href={propertyUrl} target="_blank" rel="noopener noreferrer" className="pms-link">Property App ↗</a>
        )}
        {posUrl && (
          <a href={posUrl} target="_blank" rel="noopener noreferrer" className="pms-link">POS App ↗</a>
        )}
        <PmsUserMenu />
      </div>
    </header>
  );
}

export function PmsAppShell({
  children,
  hasOwnMain = false,
}: {
  children: React.ReactNode;
  hasOwnMain?: boolean;
}) {
  return (
    <div className="pms-shell">
      <PmsNavigation />
      <PmsOnboardingGate />
      {hasOwnMain ? (
        children
      ) : (
        <main id="main-content" className="pms-main">{children}</main>
      )}
      <footer className="pms-footer">© 2026 Nexestate PMS · INR ₹ · Asia/Kolkata</footer>
    </div>
  );
}

export function PmsOnboardingGate({ onCompleted }: { onCompleted?: () => void | Promise<void> }) {
  const { profile, refreshProfile } = useAuth();
  const [stayName, setStayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile || profile.onboardingCompleted || !isOwnerProfile(profile)) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!stayName.trim()) return setError('Enter your hotel, lodge, or hostel name to continue.');
    setSubmitting(true);
    setError(null);
    try {
      const hasPms = (['hotel', 'lodge', 'dormitory'] as const).some((module) =>
        isModuleEnabled(profile, module),
      );
      if (hasPms) {
        await updateOrganizationModules({ onboardingCompleted: true });
      } else {
        await completeOnboarding({
          preset: 'hotel',
          organizationName: stayName.trim(),
          businessName: stayName.trim(),
        });
      }
      await refreshProfile();
      if (onCompleted) await onCompleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="pms-main" aria-label="PMS onboarding">
      <div className="pms-card pms-stack">
        <div>
          <span className="pms-badge">Standalone PMS</span>
          <h2 style={{ margin: '.5rem 0 .25rem' }}>Set up your first stay</h2>
          <p className="pms-muted">Start with zero property, building, or floor setup — add rooms later.</p>
        </div>
        {error && <p className="pms-error" role="alert">{error}</p>}
        <form onSubmit={handleSubmit} className="pms-stack">
          <label className="pms-field">
            Hotel / Lodge / Hostel name
            <input
              className="pms-input"
              value={stayName}
              onChange={(e) => setStayName(e.target.value)}
              placeholder="e.g. Riverside Residency"
              required
            />
          </label>
          <div>
            <button type="submit" className="pms-btn" disabled={submitting}>
              {submitting ? 'Setting up…' : 'Create my PMS workspace'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

export function PmsUserMenu() {
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setMounted(true), []);

  const currentUser = mounted ? user : null;
  const currentProfile = mounted ? profile : null;

  if (!currentUser) {
    return <Link href="/login" className="pms-btn pms-btn-secondary">Sign in</Link>;
  }

  const displayName =
    currentProfile?.fullName?.trim() ||
    (currentUser.user_metadata?.full_name as string | undefined)?.trim() ||
    currentUser.email ||
    'Account';
  const orgName = currentProfile?.organizationName?.trim() || 'PMS Workspace';

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
      setOpen(false);
      router.push('/');
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pms-menu-wrap">
      <button
        type="button"
        className="pms-btn pms-btn-secondary"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
      >
        <span>{getInitials(displayName, currentUser.email)}</span>
        <span>{displayName}</span>
      </button>
      {open && (
        <div className="pms-menu" role="menu" aria-label="Account">
          <div className="pms-menu-meta">
            <strong>{displayName}</strong>
            <span className="pms-small">{currentUser.email}</span>
            <span className="pms-small" style={{ display: 'block' }}>{orgName}</span>
          </div>
          <Link href="/settings" role="menuitem" className="pms-link" onClick={() => setOpen(false)}>
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            className="pms-link"
            disabled={busy}
            onClick={() => void handleSignOut()}
          >
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
