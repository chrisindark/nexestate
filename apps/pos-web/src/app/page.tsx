'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Barcode,
  FileSpreadsheet,
  LayoutGrid,
  LogIn,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  Store,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { ThemeToggle } from '@/components/ThemeToggle';

const FEATURES = [
  {
    icon: Barcode,
    title: 'Keyboard & Camera Barcode Scanning',
    description:
      'Works instantly with USB barcode scanners or built-in device cameras (@zxing/browser). Auto-detects EAN-13/UPC codes.',
  },
  {
    icon: ReceiptText,
    title: 'GST Invoices & 80mm Thermal Receipts',
    description:
      'Sequential per-financial-year GST invoice numbering, HSN/SAC tax summaries, CGST/SGST splits, and self-contained shop GSTIN & address.',
  },
  {
    icon: LayoutGrid,
    title: 'Retail Stock & Quick-Tap OTC Items',
    description:
      'Track packaged inventory alongside open-price or recipe-deducted tea, snacks, and counter staples with low-stock alerts.',
  },
  {
    icon: FileSpreadsheet,
    title: 'CSV/Excel Import & Daily Cash Close',
    description:
      'Bulk onboard existing catalogs via .csv or .xlsx and reconcile CASH, UPI, CARD, CREDIT, and counter expenses in INR.',
  },
];

export default function PosLandingPage() {
  const { user } = useAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const signedIn = mounted && Boolean(user);

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold">
              N
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors">
                Nexestate POS
              </span>
              <span className="hidden sm:inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                Beta
              </span>
            </div>
          </Link>

          <nav aria-label="POS marketing actions" className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            {signedIn ? (
              <Link
                href="/pos"
                className="inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
              >
                <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                <span>Open POS Counter</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 min-h-10 px-3 py-2 rounded-xl text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign in</span>
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-1.5 min-h-10 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Request beta access</span>
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <div className="max-w-3xl space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Store className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Standalone Point-of-Sale for Indian Shops &amp; Cafes · Vouch-Gated Beta</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-zinc-100 leading-tight">
              Fast counter billing, stock control, and GST tax invoices—with zero setup friction.
            </h1>

            <p className="text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl">
              Built for neighborhood kiranas, specialty retail, tea stalls, and cafes. Start selling with self-contained shop GSTIN and address details—no property setup required.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {signedIn ? (
                <Link
                  href="/pos"
                  className="inline-flex items-center gap-2 min-h-11 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
                >
                  <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                  <span>Go to POS Counter</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              ) : (
                <>
                  <Link
                    href="/signup"
                    className="inline-flex items-center gap-2 min-h-11 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
                  >
                    <span>Apply for beta access</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 min-h-11 px-5 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-900 text-zinc-200 text-sm font-semibold transition-colors"
                  >
                    <span>Existing shop? Sign in</span>
                  </Link>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-zinc-500 pt-1">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                Vouch-only onboarding protects beta data integrity · Same encrypted Nexestate account across web tools.
              </span>
            </div>
          </div>

          <div className="mt-16 grid grid-cols-1 md:grid-cols-2 gap-5">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-6 space-y-2.5"
                >
                  <div className="w-10 h-10 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h2 className="text-base font-semibold text-zinc-100">{feat.title}</h2>
                  <p className="text-sm text-zinc-400 leading-relaxed">{feat.description}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-900 py-6 px-4 text-center text-xs text-zinc-500">
        © 2026 Nexestate POS · INR ₹ · Asia/Kolkata
      </footer>
    </div>
  );
}
