'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/auth-context';
import { getDefaultLandingRoute, isRouteEnabled } from '@/lib/workspace-access';

/**
 * Redirects away from module routes the workspace has not enabled.
 * Mirrors the API's ModuleAccessGuard for UX only — the API remains authoritative.
 */
export function ModuleRouteGuard({ children }: { children: React.ReactNode }) {
  const { profile, isLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const ready = mounted && !isLoading;
  const allowed = !ready || isRouteEnabled(profile, pathname);
  const landingRoute = getDefaultLandingRoute(profile);

  useEffect(() => {
    if (ready && !allowed && pathname !== landingRoute) {
      router.replace(landingRoute);
    }
  }, [ready, allowed, pathname, landingRoute, router]);

  if (!allowed) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-16 text-sm text-zinc-400">
        This module is not enabled for your workspace. Redirecting…
      </div>
    );
  }

  return <>{children}</>;
}
