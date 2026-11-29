'use client';

import React, { useEffect, useState } from 'react';
import { ArrowRight, LayoutDashboard, LogIn, Settings, UserPlus } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { LinkButton } from '@/components/ui';

export function LandingHeroActions() {
  const { user, profile, isConfigured } = useAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const currentUser = mounted ? user : null;
  const currentProfile = mounted ? profile : null;

  if (currentUser) {
    const orgLabel = currentProfile?.organizationName?.trim() || 'My Property Portfolio';
    return (
      <div className="space-y-4">
        <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-1.5 text-xs text-emerald-300">
          <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
          <span>
            Signed in as <strong className="font-semibold">{currentUser.email}</strong> · {orgLabel}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <LinkButton href="/dashboard" variant="primary" size="lg">
            <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
            <span>Open dashboard</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </LinkButton>
          <LinkButton href="/settings" variant="secondary" size="lg">
            <Settings className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>Account settings</span>
          </LinkButton>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <LinkButton href="/signup" variant="primary" size="lg">
        <UserPlus className="w-4 h-4" aria-hidden="true" />
        <span>Get started</span>
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </LinkButton>
      <LinkButton href="/login" variant="secondary" size="lg">
        <LogIn className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        <span>Sign in</span>
      </LinkButton>
      {!isConfigured && process.env.NODE_ENV !== 'production' && (
        <LinkButton href="/dashboard" variant="ghost" size="lg">
          <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
          <span>Preview dashboard</span>
        </LinkButton>
      )}
    </div>
  );
}
