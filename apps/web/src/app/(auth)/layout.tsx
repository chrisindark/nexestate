import React from 'react';
import Link from 'next/link';
import { Building2, CheckCircle2, ShieldCheck, Store } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';

const HIGHLIGHTS = [
  {
    icon: Building2,
    title: 'Clear property hierarchy',
    description: 'Organize properties, buildings, floors, and units in one place.',
  },
  {
    icon: Store,
    title: 'Spaces & daily operations',
    description: 'Track occupied units alongside daily shop billing and cash drawers.',
  },
  {
    icon: ShieldCheck,
    title: 'Private owner workspace',
    description: 'Your portfolio records stay isolated to your organization.',
  },
];

export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="min-h-full flex-1 flex flex-col lg:grid lg:grid-cols-12 bg-zinc-950 text-zinc-100">
      <a
        href="#main-content"
        className="visually-hidden focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-emerald-500 focus:text-zinc-950 focus:font-semibold focus:text-sm focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Compact Mobile Header */}
      <header className="lg:hidden border-b border-zinc-900 bg-zinc-950/95 px-4 h-14 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm font-bold">
            N
          </div>
          <span className="text-base font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors">
            Nexestate
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/"
            className="text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            Home
          </Link>
        </div>
      </header>

      {/* Desktop Brand / Value Panel */}
      <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between border-r border-zinc-800/80 bg-surface-raised p-10 relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(16,185,129,0.12),transparent_55%)]"
          aria-hidden="true"
        />

        <div className="relative flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold">
              N
            </div>
            <span className="text-lg font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors">
              Nexestate
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/"
              className="text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
            >
              Back to home
            </Link>
          </div>
        </div>

        <div className="relative space-y-8 my-auto py-10 max-w-md">
          <div className="space-y-3">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Property &amp; business operations</span>
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-zinc-100 text-balance leading-tight">
              Every building, space, and shop ledger under one roof.
            </h2>
            <p className="text-sm text-zinc-400 text-pretty leading-relaxed">
              Keep property availability, assigned businesses, and daily cash reconciliation accurate without spreadsheets.
            </p>
          </div>

          <ul className="space-y-4">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl border border-zinc-800 bg-zinc-900/80 text-emerald-400 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-zinc-100">{item.title}</p>
                    <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative text-xs text-zinc-500">
          © 2026 Nexestate · INR ₹ · Asia/Kolkata
        </p>
      </aside>

      {/* Form Panel */}
      <main id="main-content" className="lg:col-span-7 flex-1 flex flex-col justify-center">
        {children}
      </main>
    </div>
  );
}
