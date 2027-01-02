'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bed,
  BedDouble,
  Briefcase,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ExternalLink,
  FileText,
  FolderLock,
  Gauge,
  IndianRupee,
  Landmark,
  LayoutDashboard,
  Link2,
  MoreHorizontal,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Upload,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  getDefaultLandingRoute,
  hasModuleAccess,
  isRouteEnabled,
} from '@/lib/workspace-access';
import { getPmsUrl, getPosUrl } from '@/lib/cross-app';
import { CommandPalette } from '@nexestate/pos-ui';
import { ExternalAppLink } from './ExternalAppLink';
import { CreateMenu, QUICK_CREATE_ACTIONS } from './CreateMenu';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';
import { Menu, MenuLink, MenuSectionLabel, Tooltip } from '@/components/ui';

interface NavEntry {
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
}

const NAV_ITEMS: NavEntry[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, description: 'Your at-a-glance overview' },
  { label: 'Properties', href: '/properties', icon: Building2, description: 'Buildings, floors, and spaces' },
  { label: 'Businesses', href: '/businesses', icon: Briefcase, description: 'Shops you operate' },
  { label: 'Tenants', href: '/tenants', icon: Users, description: 'People who rent from you' },
  { label: 'Leases', href: '/leases', icon: FileText, description: 'Rental agreements' },
  { label: 'Rent', href: '/rent', icon: IndianRupee, description: 'Rent bills and payments' },
  { label: 'Finance', href: '/finance', icon: Landmark, description: 'Income, expenses, and accounts' },
];

const STATIC_MORE_ITEMS = [
  { label: 'Maintenance', href: '/maintenance', icon: Wrench, description: 'Repair & housekeeping tickets' },
  { label: 'Utilities', href: '/utilities', icon: Gauge, description: 'Electricity & water sub-meters' },
  { label: 'Payment Links', href: '/payment-links', icon: Link2, description: 'UPI QR & payment collection links' },
  { label: 'Document Vault', href: '/vault', icon: FolderLock, description: 'KYC, signed leases, guest IDs & bills' },
  { label: 'Bulk Import', href: '/import', icon: Upload, description: 'Upload CSV or Excel sheets' },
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const desktopNavRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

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

  const activeProfile = mounted ? profile : null;
  const visibleNavItems = NAV_ITEMS.filter((item) =>
    isRouteEnabled(activeProfile, item.href),
  );
  const posAppUrl =
    hasModuleAccess(activeProfile, 'pos', 'read') ? getPosUrl('/pos') : null;
  const externalNavItems: Array<{
    label: string;
    description: string;
    icon: LucideIcon;
    href: string | null;
  }> = [];
  if (hasModuleAccess(activeProfile, 'lodge', 'read')) {
    externalNavItems.push({
      label: 'Lodge',
      description: 'Room stays, guests, and folios',
      icon: BedDouble,
      href: getPmsUrl('/lodge'),
    });
  }
  if (hasModuleAccess(activeProfile, 'dormitory', 'read')) {
    externalNavItems.push({
      label: 'Dormitory',
      description: 'Bed allocations, residents, and fees',
      icon: Bed,
      href: getPmsUrl('/dormitory'),
    });
  }
  const quickCreateLinks = QUICK_CREATE_ACTIONS.filter((action) =>
    hasModuleAccess(activeProfile, action.module, action.level),
  ).map((action) => ({
    id: `create:${action.href}`,
    label: action.label,
    description: action.menuLabel,
    href: action.href,
    keywords: `new create quick add ${action.menuLabel}`,
  }));

  const updateNavScrollState = useCallback(() => {
    const nav = desktopNavRef.current;
    if (!nav) return;
    const maxScroll = nav.scrollWidth - nav.clientWidth;
    setCanScrollLeft(nav.scrollLeft > 2);
    setCanScrollRight(maxScroll - nav.scrollLeft > 2);
  }, []);

  useEffect(() => {
    const nav = desktopNavRef.current;
    if (!nav) return;
    updateNavScrollState();

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateNavScrollState)
        : null;
    observer?.observe(nav);
    nav.addEventListener('scroll', updateNavScrollState, { passive: true });
    window.addEventListener('resize', updateNavScrollState);

    return () => {
      observer?.disconnect();
      nav.removeEventListener('scroll', updateNavScrollState);
      window.removeEventListener('resize', updateNavScrollState);
    };
  }, [updateNavScrollState, mounted, visibleNavItems.length]);

  useEffect(() => {
    const nav = desktopNavRef.current;
    if (!nav) return;
    const activeLink = nav.querySelector<HTMLElement>('[aria-current="page"]');
    activeLink?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname, mounted]);

  const scrollDesktopNav = (direction: -1 | 1) => {
    const nav = desktopNavRef.current;
    if (!nav) return;
    nav.scrollBy({ left: direction * 200, behavior: 'smooth' });
  };

  const mobilePrimaryItems = visibleNavItems.slice(0, 4);
  const mobilePrimaryHrefs = new Set(mobilePrimaryItems.map((i) => i.href));
  const mobileMoreModuleItems = visibleNavItems.filter(
    (item) => !mobilePrimaryHrefs.has(item.href),
  );
  const adminItems = activeProfile?.isPlatformAdmin
    ? [
        {
          label: 'Admin dashboard',
          href: '/admin',
          icon: ShieldCheck,
          description: 'Platform management',
        },
      ]
    : [];
  const allowedStaticMore = STATIC_MORE_ITEMS.filter((item) =>
    isRouteEnabled(activeProfile, item.href),
  );
  const allMoreItems = [...mobileMoreModuleItems, ...allowedStaticMore, ...adminItems];

  const moreIsActive =
    !mobilePrimaryItems.some((item) => isRouteActive(pathname, item.href)) &&
    allMoreItems.some((item) => isRouteActive(pathname, item.href));

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-md print:hidden">
        <div className="mx-auto max-w-[1600px] px-3 sm:px-6 lg:px-8">
          <div className="flex h-14 items-center justify-between gap-2 sm:h-16 sm:gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
              <Link
                href={getDefaultLandingRoute(activeProfile)}
                className="group flex shrink-0 items-center gap-2.5"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-sm font-bold text-white sm:h-9 sm:w-9">
                  N
                </span>
                <span className="text-sm font-bold tracking-tight text-zinc-100 transition-colors group-hover:text-emerald-400 sm:text-base">
                  Nexestate
                </span>
              </Link>

              <div className="hidden min-w-0 flex-1 items-center gap-1 lg:flex">
                {canScrollLeft && (
                  <button
                    type="button"
                    aria-label="Scroll navigation left"
                    onClick={() => scrollDesktopNav(-1)}
                    className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                <nav
                  ref={desktopNavRef}
                  aria-label="Primary"
                  className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {visibleNavItems.map((item) => {
                    const active = isRouteActive(pathname, item.href);
                    const Icon = item.icon;
                    return (
                      <Tooltip
                        key={item.href}
                        label={item.label}
                        description={item.description}
                        placement="bottom"
                      >
                        <Link
                          href={item.href}
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border border-emerald-500/25 bg-emerald-500/12 text-emerald-300'
                              : 'border border-transparent text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="hidden min-[1420px]:inline">{item.label}</span>
                        </Link>
                      </Tooltip>
                    );
                  })}
                  {externalNavItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Tooltip
                        key={item.label}
                        label={`${item.label} (PMS app)`}
                        description={item.description}
                        placement="bottom"
                      >
                        <ExternalAppLink
                          href={item.href}
                          fallbackHref="/businesses"
                          ariaLabel={`${item.label} (opens PMS app)`}
                          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-transparent px-2.5 py-2 text-[11px] font-semibold text-zinc-300 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="hidden min-[1420px]:inline">{item.label}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
                        </ExternalAppLink>
                      </Tooltip>
                    );
                  })}
                  {activeProfile?.isPlatformAdmin && (
                    <Tooltip
                      label="Admin"
                      description="Platform management"
                      placement="bottom"
                    >
                      <Link
                        href="/admin"
                        aria-label="Admin dashboard"
                        aria-current={
                          isRouteActive(pathname, '/admin') ? 'page' : undefined
                        }
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                          isRouteActive(pathname, '/admin')
                            ? 'border border-emerald-500/25 bg-emerald-500/12 text-emerald-300'
                            : 'border border-transparent text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100'
                        }`}
                      >
                        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="hidden min-[1420px]:inline">Admin</span>
                      </Link>
                    </Tooltip>
                  )}
                </nav>

                {canScrollRight && (
                  <button
                    type="button"
                    aria-label="Scroll navigation right"
                    onClick={() => scrollDesktopNav(1)}
                    className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search workspace"
                className="inline-flex h-9 items-center gap-2 rounded-[10px] border border-zinc-800 bg-zinc-900/80 px-2.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
              >
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Search</span>
                <kbd className="hidden sm:inline rounded border border-zinc-700 bg-zinc-950 px-1 py-0.5 text-[10px] font-mono text-zinc-400">
                  ⌘K
                </kbd>
              </button>
              {posAppUrl && (
                <a
                  href={posAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                >
                  <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>POS App</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
                </a>
              )}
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
              <Tooltip
                key={item.href}
                label={item.label}
                description={item.description}
                placement="top"
              >
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-12 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors [-webkit-touch-callout:none] ${
                    active ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="max-w-full truncate">{item.label}</span>
                </Link>
              </Tooltip>
            );
          })}
          <Tooltip
            label="More sections"
            description="All modules, settings, and help"
            placement="top"
            disabled={moreOpen}
          >
            <button
              ref={moreTriggerRef}
              type="button"
              onClick={() => setMoreOpen((prev) => !prev)}
              aria-expanded={moreOpen}
              aria-haspopup="dialog"
              aria-controls="more-menu"
              aria-label="More sections"
              className={`flex min-h-12 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors [-webkit-touch-callout:none] ${
                moreIsActive || moreOpen ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>More</span>
            </button>
          </Tooltip>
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
        {externalNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <ExternalAppLink
              key={item.label}
              href={item.href}
              fallbackHref="/businesses"
              onClick={() => setMoreOpen(false)}
              className="flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-zinc-800/80"
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-medium text-zinc-100">
                  <span>Open {item.label} App</span>
                  <ExternalLink className="h-3 w-3 text-zinc-400" aria-hidden="true" />
                </div>
                <div className="text-xs text-zinc-400">{item.description}</div>
              </div>
            </ExternalAppLink>
          );
        })}
        {posAppUrl && (
          <a
            href={posAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMoreOpen(false)}
            className="flex items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-zinc-800/80"
          >
            <ShoppingBag className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-medium text-zinc-100">
                <span>Open POS App</span>
                <ExternalLink className="h-3 w-3 text-zinc-400" aria-hidden="true" />
              </div>
              <div className="text-xs text-zinc-400">Shop billing and inventory</div>
            </div>
          </a>
        )}
      </Menu>
      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        quickLinks={[
          ...quickCreateLinks,
          ...visibleNavItems,
          ...allowedStaticMore,
          ...adminItems,
        ].map((item) => ({
          id: 'id' in item ? item.id : item.href,
          label: item.label,
          description: item.description,
          href: item.href,
          ...('keywords' in item ? { keywords: item.keywords } : {}),
        }))}
      />
    </>
  );
}
