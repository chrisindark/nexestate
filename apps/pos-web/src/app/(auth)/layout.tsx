import React from 'react';
import Link from 'next/link';
import { Barcode, Receipt, ShieldCheck, Store } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';

const HIGHLIGHTS = [
  {
    icon: Barcode,
    title: 'USB & camera barcode billing',
    description: 'Scan EAN-13/UPC labels or add quick-tap OTC items for fast checkout.',
  },
  {
    icon: Receipt,
    title: 'GST tax invoices & 80mm bills',
    description: 'Self-contained shop tax details, tax codes, tax splits, and print receipts.',
  },
  {
    icon: Store,
    title: 'Zero property setup required',
    description: 'Built for retail counters, specialty stores, and cafes with daily cash drawer close.',
  },
  {
    icon: ShieldCheck,
    title: 'Vouch-gated private beta',
    description: 'Same encrypted Supabase workspace and 2FA security as Nexestate.',
  },
];

export default function PosAuthLayout({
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

      <header className="lg:hidden border-b border-zinc-900 bg-zinc-950/95 px-4 h-14 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm font-bold">
            N
          </div>
          <span className="text-base font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors">
            Nexestate POS
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/"
            className="text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            Home
          </Link>
        </div>
      </header>

      <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between border-r border-zinc-900 bg-surface-1 p-10">
        <div className="space-y-8">
          <div className="flex items-center justify-between">
            <Link href="/" className="inline-flex items-center gap-2.5 group">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold">
                N
              </div>
              <div>
                <div className="text-base font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors">
                  Nexestate POS
                </div>
                <div className="text-[11px] font-medium text-emerald-400">
                  Retail &amp; Cafe Counter Beta
                </div>
              </div>
            </Link>
            <ThemeToggle />
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-100">
              Fast billing and tax-ready receipts for retail shops
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Manage barcodes, live stock, saved OTC recipes, and end-of-day cash drawer reconciliation—built for speed and multi-branch control.
            </p>
          </div>

          <ul className="space-y-4">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg border border-zinc-800 bg-zinc-900/80 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-zinc-100">{item.title}</div>
                    <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="text-xs text-zinc-500">
          Vouch-gated beta · Powered by Nexestate Cloud · INR ₹ · Asia/Kolkata
        </p>
      </aside>

      <main id="main-content" className="lg:col-span-7 flex-1 flex flex-col justify-center">
        {children}
      </main>
    </div>
  );
}
