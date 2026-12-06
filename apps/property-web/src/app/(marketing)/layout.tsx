import React from 'react';
import { LegalLinks } from '@/components/LegalLinks';
import { MarketingHeader } from '@/components/MarketingHeader';

export default function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="min-h-full flex flex-col bg-zinc-950 text-zinc-100">
      <a
        href="#main-content"
        className="visually-hidden focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-emerald-500 focus:text-zinc-950 focus:font-semibold focus:text-sm focus:shadow-lg"
      >
        Skip to main content
      </a>
      <MarketingHeader />
      <main id="main-content" className="flex-1 flex flex-col">{children}</main>
      <footer className="space-y-3 border-t border-zinc-900 bg-zinc-950/60 px-6 py-5 text-center text-xs text-zinc-500">
        <LegalLinks />
        <p>© 2026 Nexestate · INR ₹ · Asia/Kolkata</p>
      </footer>
    </div>
  );
}
