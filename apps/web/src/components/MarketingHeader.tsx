'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LayoutDashboard, LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '../context/auth-context';
import { ThemeToggle } from './ThemeToggle';

export function MarketingHeader() {
  const { user } = useAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const currentUser = mounted ? user : null;

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold">
              N
            </div>
            <span className="hidden text-base font-bold tracking-tight text-zinc-100 transition-colors group-hover:text-emerald-400 sm:inline">
              Nexestate
            </span>
          </Link>

          <nav aria-label="Marketing" className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <ThemeToggle />
            {currentUser ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 min-h-10 px-3.5 sm:px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap transition-colors"
              >
                <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Open dashboard</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 min-h-10 px-2.5 sm:px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-900 whitespace-nowrap transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Sign in</span>
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-1.5 min-h-10 px-3 sm:px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Get started</span>
                </Link>
              </>
            )}
          </nav>
        </div>
      </div>
    </header>
  );
}
