'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Briefcase,
  Building2,
  CircleHelp,
  FileText,
  IndianRupee,
  Landmark,
  LayoutDashboard,
  MoreHorizontal,
  Settings,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { CreateMenu } from './CreateMenu';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

const NAV_ITEMS = [
  {
    label: 'Dashboard',
    href: '/dashboard',
    icon: LayoutDashboard,
    description: 'Your at-a-glance overview',
  },
  {
    label: 'Properties',
    href: '/properties',
    icon: Building2,
    description: 'Buildings, floors, and spaces',
  },
  {
    label: 'Businesses',
    href: '/businesses',
    icon: Briefcase,
    description: 'Shops you operate',
  },
  {
    label: 'Tenants',
    href: '/tenants',
    icon: Users,
    description: 'People who rent from you',
  },
  {
    label: 'Leases',
    href: '/leases',
    icon: FileText,
    description: 'Rental agreements',
  },
  {
    label: 'Rent',
    href: '/rent',
    icon: IndianRupee,
    description: 'Rent bills and payments',
  },
  {
    label: 'Finance',
    href: '/finance',
    icon: Landmark,
    description: 'Income, expenses, and accounts',
  },
  {
    label: 'POS',
    href: '/pos',
    icon: ShoppingBag,
    description: 'Shop billing and inventory',
  },
] as const;

const MOBILE_PRIMARY_HREFS = ['/dashboard', '/properties', '/leases', '/pos'] as const;

const MOBILE_MORE_ITEMS = [
  { label: 'Businesses', href: '/businesses', icon: Briefcase, description: 'Shops you operate' },
  { label: 'Tenants', href: '/tenants', icon: Users, description: 'People who rent from you' },
  { label: 'Rent', href: '/rent', icon: IndianRupee, description: 'Bills and payments' },
  { label: 'Finance', href: '/finance', icon: Landmark, description: 'Money in and out' },
  { label: 'Help', href: '/help', icon: CircleHelp, description: 'Glossary and tour' },
  { label: 'Settings', href: '/settings', icon: Settings, description: 'Profile and appearance' },
] as const;

function isRouteActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppNavigation() {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreOpen]);

  const moreIsActive =
    !MOBILE_PRIMARY_HREFS.some((href) => isRouteActive(pathname, href)) &&
    MOBILE_MORE_ITEMS.some((item) => isRouteActive(pathname, item.href));

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-md print:hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-14 sm:h-16 gap-2 sm:gap-4">
            {/* Brand: organization name lives in the account menu, avoiding truncation here. */}
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <Link href="/dashboard" className="flex items-center gap-2.5 shrink-0 group">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-sm font-bold shrink-0">
                  N
                </div>
                <span className="text-sm sm:text-base font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors leading-tight">
                  Nexestate
                </span>
              </Link>

              {/* Desktop Navigation */}
              <nav aria-label="Primary" className="hidden lg:flex items-center gap-0.5 xl:gap-1">
                {NAV_ITEMS.map((item) => {
                  const active = isRouteActive(pathname, item.href);
                  const Icon = item.icon;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={`${item.label} — ${item.description}`}
                      aria-label={`${item.label} — ${item.description}`}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex items-center gap-1.5 px-2 lg:px-2.5 py-2 rounded-[10px] text-[11px] lg:text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/25'
                          : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Contextual create + theme + account */}
            <div className="flex items-center gap-2 shrink-0">
              <ThemeToggle />
              <CreateMenu />
              <UserMenu />
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur-md px-1 pb-[env(safe-area-inset-bottom)] print:hidden"
      >
        {moreOpen && (
          <div
            ref={moreRef}
            className="absolute bottom-full inset-x-2 mb-2 rounded-2xl border border-zinc-800 bg-surface-1 p-2 shadow-2xl"
          >
            <p className="px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              More sections
            </p>
            <div className="grid grid-cols-2 gap-1">
              {MOBILE_MORE_ITEMS.map((item) => {
                const active = isRouteActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 transition-colors ${
                      active
                        ? 'bg-emerald-500/10 text-emerald-300'
                        : 'text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold">{item.label}</span>
                      <span className="block truncate text-[11px] text-zinc-500">
                        {item.description}
                      </span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-5">
          {NAV_ITEMS.filter((item) =>
            MOBILE_PRIMARY_HREFS.includes(item.href as (typeof MOBILE_PRIMARY_HREFS)[number]),
          ).map((item) => {
            const active = isRouteActive(pathname, item.href);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 min-h-12 py-1.5 px-1 text-[11px] font-medium transition-colors ${
                  active ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-full">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            aria-expanded={moreOpen}
            aria-label="More sections"
            className={`flex flex-col items-center justify-center gap-1 min-h-12 py-1.5 px-1 text-[11px] font-medium transition-colors ${
              moreIsActive || moreOpen ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
