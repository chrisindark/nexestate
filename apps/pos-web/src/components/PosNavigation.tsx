'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Building2,
  ExternalLink,
  FileSpreadsheet,
  Search,
  Settings,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { getPropertyUrl } from '@/lib/cross-app';
import { isPosRouteEnabled } from '@/lib/workspace-access';
import { CommandPalette } from '@nexestate/pos-ui';
import { PosUserMenu } from './PosUserMenu';
import { ThemeToggle } from './ThemeToggle';

const POS_NAV_ITEMS = [
  { href: '/pos', label: 'POS Counter', icon: ShoppingBag },
  { href: '/shops', label: 'Shops & GST', icon: Store },
  { href: '/import', label: 'Import Catalog', icon: FileSpreadsheet },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export function PosNavigation() {
  const pathname = usePathname();
  const { profile } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const visibleItems = POS_NAV_ITEMS.filter((item) =>
    isPosRouteEnabled(mounted ? profile : null, item.href),
  );
  const propertyAppUrl = getPropertyUrl('/dashboard');

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/95 backdrop-blur-md print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6 min-w-0">
            <Link href="/pos" className="flex items-center gap-2.5 shrink-0 group">
              <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm font-bold">
                N
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors">
                  Nexestate POS
                </span>
                <span className="hidden md:inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                  Beta
                </span>
              </div>
            </Link>

            <nav aria-label="POS primary navigation" className="hidden lg:flex items-center gap-1">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search workspace"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden sm:inline rounded border border-zinc-700 bg-zinc-950 px-1 py-0.5 text-[10px] font-mono">
                ⌘K
              </kbd>
            </button>
            {propertyAppUrl && (
              <a
                href={propertyAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 transition-colors"
                title="Open Property App"
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Property App</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />
              </a>
            )}
            <Link
              href="/checkout"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Counter Tab</span>
            </Link>
            <ThemeToggle />
            <PosUserMenu />
          </div>
        </div>
      </header>

      <nav
        aria-label="Mobile POS navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur-md print:hidden"
      >
        <div className="grid grid-cols-4 h-16">
          {visibleItems.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                  active ? 'text-emerald-400' : 'text-zinc-400'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span className="truncate max-w-[76px]">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        quickLinks={visibleItems.map((item) => ({
          id: item.href,
          label: item.label,
          href: item.href,
        }))}
      />
    </>
  );
}
