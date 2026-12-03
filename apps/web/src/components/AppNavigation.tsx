'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bed,
  BedDouble,
  Briefcase,
  Building2,
  CircleHelp,
  FileText,
  IndianRupee,
  Landmark,
  LayoutDashboard,
  MoreHorizontal,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  canViewBusinessesNav,
  hasModuleAccess,
} from '@/lib/workspace-access';
import type { AppModuleKey } from '@/types';
import { CreateMenu } from './CreateMenu';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';
import { Menu, MenuLink, MenuSectionLabel } from './ui/Menu';

interface NavEntry {
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
  module?: AppModuleKey;
  checkFn?: 'businesses';
}

const NAV_ITEMS: NavEntry[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, description: 'Your at-a-glance overview' },
  { label: 'Properties', href: '/properties', icon: Building2, description: 'Buildings, floors, and spaces', module: 'properties' },
  { label: 'Businesses', href: '/businesses', icon: Briefcase, description: 'Shops you operate', checkFn: 'businesses' },
  { label: 'Tenants', href: '/tenants', icon: Users, description: 'People who rent from you', module: 'tenancy' },
  { label: 'Leases', href: '/leases', icon: FileText, description: 'Rental agreements', module: 'tenancy' },
  { label: 'Rent', href: '/rent', icon: IndianRupee, description: 'Rent bills and payments', module: 'tenancy' },
  { label: 'Finance', href: '/finance', icon: Landmark, description: 'Income, expenses, and accounts', module: 'finance' },
  { label: 'Lodge', href: '/lodge', icon: BedDouble, description: 'Room stays, guests, and folios', module: 'lodge' },
  { label: 'Dormitory', href: '/dormitory', icon: Bed, description: 'Bed allocations, residents, and fees', module: 'dormitory' },
  { label: 'POS', href: '/pos', icon: ShoppingBag, description: 'Shop billing and inventory', module: 'pos' },
];

const STATIC_MORE_ITEMS = [
  { label: 'Help', href: '/help', icon: CircleHelp, description: 'Glossary and tour' },
  { label: 'Settings', href: '/settings', icon: Settings, description: 'Workspace, team, and appearance' },
];

function isRouteActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppNavigation() {
  const pathname = usePathname();
  const { profile } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  const activeProfile = mounted ? profile : null;
  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (!activeProfile) return true;
    if (item.checkFn === 'businesses') return canViewBusinessesNav(activeProfile);
    if (item.module) return hasModuleAccess(activeProfile, item.module, 'read');
    return true;
  });

  const mobilePrimaryItems = visibleNavItems.slice(0, 4);
  const mobilePrimaryHrefs = new Set(mobilePrimaryItems.map((i) => i.href));
  const mobileMoreModuleItems = visibleNavItems.filter(
    (item) => !mobilePrimaryHrefs.has(item.href),
  );
  const adminItems = activeProfile?.isPlatformAdmin
    ? [
        {
          label: 'Account approvals',
          href: '/admin/accounts',
          icon: ShieldCheck,
          description: 'Vouch for new owners',
        },
      ]
    : [];
  const allMoreItems = [...mobileMoreModuleItems, ...STATIC_MORE_ITEMS, ...adminItems];

  const moreIsActive =
    !mobilePrimaryItems.some((item) => isRouteActive(pathname, item.href)) &&
    allMoreItems.some((item) => isRouteActive(pathname, item.href));

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-md print:hidden">
        <div className="mx-auto max-w-[1600px] px-3 sm:px-6 lg:px-8">
          <div className="flex h-14 items-center justify-between gap-2 sm:h-16 sm:gap-4">
            <div className="flex min-w-0 items-center gap-3 sm:gap-4">
              <Link href="/dashboard" className="group flex shrink-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-sm font-bold text-white sm:h-9 sm:w-9">
                  N
                </span>
                <span className="text-sm font-bold tracking-tight text-zinc-100 transition-colors group-hover:text-emerald-400 sm:text-base">
                  Nexestate
                </span>
              </Link>

              <nav aria-label="Primary" className="hidden items-center gap-0.5 lg:flex lg:gap-1">
                {visibleNavItems.map((item) => {
                  const active = isRouteActive(pathname, item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={`${item.label} — ${item.description}`}
                      aria-label={`${item.label} — ${item.description}`}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 py-2 text-[11px] font-semibold transition-colors lg:px-2.5 ${
                        active
                          ? 'border border-emerald-500/25 bg-emerald-500/12 text-emerald-300'
                          : 'border border-transparent text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="hidden min-[1420px]:inline">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <ThemeToggle />
              <CreateMenu />
              <UserMenu />
            </div>
          </div>
        </div>
      </header>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-zinc-950/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-md print:hidden lg:hidden"
      >
        <div
          className="grid"
          style={{ gridTemplateColumns: `repeat(${mobilePrimaryItems.length + 1}, minmax(0, 1fr))` }}
        >
          {mobilePrimaryItems.map((item) => {
            const active = isRouteActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            );
          })}
          <button
            ref={moreTriggerRef}
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            aria-controls="more-menu"
            aria-label="More sections"
            className={`flex min-h-12 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
              moreIsActive || moreOpen ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <Menu
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="More sections"
        triggerRef={moreTriggerRef}
        id="more-menu"
        width={320}
      >
        <MenuSectionLabel>Explore</MenuSectionLabel>
        {allMoreItems.map((item) => (
          <MenuLink
            key={item.href}
            icon={item.icon}
            label={item.label}
            description={item.description}
            href={item.href}
            active={isRouteActive(pathname, item.href)}
            onClick={() => setMoreOpen(false)}
          />
        ))}
      </Menu>
    </>
  );
}
