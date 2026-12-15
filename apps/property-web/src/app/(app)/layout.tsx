import React, { Suspense } from 'react';
import { AppNavigation } from '@/components/AppNavigation';
import { LegalLinks } from '@/components/LegalLinks';
import { ModuleRouteGuard } from '@/components/ModuleRouteGuard';
import { ProfileStatusBanner } from '@/components/ProfileStatusBanner';
import { TwoFactorNudge } from '@/components/TwoFactorNudge';

export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="min-h-full flex flex-col bg-zinc-950 text-zinc-100 pb-16 lg:pb-0">
      <a
        href="#main-content"
        className="visually-hidden focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-emerald-500 focus:text-zinc-950 focus:font-semibold focus:text-sm focus:shadow-lg"
      >
        Skip to main content
      </a>
      <Suspense fallback={<div className="h-14 sm:h-16 bg-zinc-950 border-b border-zinc-800" />}>
        <AppNavigation />
      </Suspense>
      <ProfileStatusBanner />
      <TwoFactorNudge />
      <ModuleRouteGuard>
        <div className="flex-1 flex flex-col">{children}</div>
      </ModuleRouteGuard>
      <footer className="hidden lg:block space-y-2 border-t border-zinc-900 bg-zinc-950/60 px-6 py-4 text-center text-xs text-zinc-500 print:hidden">
        <LegalLinks />
        <p>© 2026 Nexestate · INR ₹ · Asia/Kolkata</p>
      </footer>
    </div>
  );
}
