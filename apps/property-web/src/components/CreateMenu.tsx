'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  Bed,
  BedDouble,
  Briefcase,
  Building2,
  ChevronDown,
  FileText,
  Landmark,
  IndianRupee,
  Plus,
  Receipt,
  ShoppingBag,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { hasModuleAccess } from '@/lib/workspace-access';
import type { AccessLevel, AppModuleKey } from '@/types';
import { Button, Menu, MenuDivider, MenuLink, MenuSectionLabel } from '@/components/ui';

export interface QuickCreateAction {
  prefix: string;
  label: string;
  menuLabel: string;
  href: string;
  icon: LucideIcon;
  module: AppModuleKey;
  level: AccessLevel;
}

export const QUICK_CREATE_ACTIONS: QuickCreateAction[] = [
  {
    prefix: '/properties',
    label: 'Add property',
    menuLabel: 'New property',
    href: '/properties?new=1',
    icon: Building2,
    module: 'properties',
    level: 'manage',
  },
  {
    prefix: '/businesses',
    label: 'Register business',
    menuLabel: 'New business',
    href: '/businesses?new=1',
    icon: Briefcase,
    module: 'businesses',
    level: 'manage',
  },
  {
    prefix: '/tenants',
    label: 'Add tenant',
    menuLabel: 'New tenant',
    href: '/tenants?new=1',
    icon: Users,
    module: 'tenancy',
    level: 'manage',
  },
  {
    prefix: '/leases',
    label: 'New lease',
    menuLabel: 'New lease',
    href: '/leases?new=1',
    icon: FileText,
    module: 'tenancy',
    level: 'manage',
  },
  {
    prefix: '/finance',
    label: 'Add transaction',
    menuLabel: 'Finance transaction',
    href: '/finance?new=1',
    icon: Landmark,
    module: 'finance',
    level: 'operate',
  },
  {
    prefix: '/lodge',
    label: 'New reservation',
    menuLabel: 'Lodge reservation',
    href: '/lodge?new=1',
    icon: BedDouble,
    module: 'lodge',
    level: 'operate',
  },
  {
    prefix: '/dormitory',
    label: 'Allocate bed',
    menuLabel: 'Dormitory bed allocation',
    href: '/dormitory?new=1',
    icon: Bed,
    module: 'dormitory',
    level: 'operate',
  },
  {
    prefix: '/pos',
    label: 'Add product',
    menuLabel: 'New POS product',
    href: '/pos?new=product',
    icon: ShoppingBag,
    module: 'pos',
    level: 'manage',
  },
  {
    prefix: '/pos/sale',
    label: 'New sale',
    menuLabel: 'New POS sale',
    href: '/pos',
    icon: ShoppingBag,
    module: 'pos',
    level: 'operate',
  },
  {
    prefix: '/pos/expense',
    label: 'Add expense',
    menuLabel: 'Record POS expense',
    href: '/pos?tab=expenses',
    icon: Receipt,
    module: 'pos',
    level: 'operate',
  },
  {
    prefix: '/rent/new',
    label: 'Record rent payment',
    menuLabel: 'Rent payment receipt',
    href: '/rent?new=payment',
    icon: IndianRupee,
    module: 'tenancy',
    level: 'operate',
  },
];

export function CreateMenu() {
  const pathname = usePathname();
  const { profile } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const activeProfile = mounted ? profile : null;
  const allowedActions = QUICK_CREATE_ACTIONS.filter((item) =>
    hasModuleAccess(activeProfile, item.module, item.level),
  );

  if (mounted && allowedActions.length === 0) {
    return null;
  }

  const contextAction =
    allowedActions.find(
      (action) => pathname === action.prefix || pathname.startsWith(`${action.prefix}/`),
    ) ??
    allowedActions[0] ??
    QUICK_CREATE_ACTIONS[0];

  const otherActions = allowedActions.filter((a) => a.href !== contextAction.href);

  return (
    <>
      <Button
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="create-menu"
        aria-label="Create new"
        onClick={() => setOpen((prev) => !prev)}
        className="min-h-11 px-3 sm:min-h-9 sm:px-3.5"
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden xs:inline">Create</span>
        <ChevronDown
          className={`hidden h-3.5 w-3.5 transition-transform sm:block ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </Button>

      <Menu
        open={open}
        onClose={() => setOpen(false)}
        title="Create new"
        triggerRef={triggerRef}
        id="create-menu"
        width={248}
      >
        <MenuSectionLabel>Quick create on this page</MenuSectionLabel>
        <MenuLink
          icon={Plus}
          label={contextAction.label}
          href={contextAction.href}
          active
          onClick={() => setOpen(false)}
        />
        {otherActions.length > 0 && (
          <>
            <MenuDivider />
            <MenuSectionLabel>Other things you can create</MenuSectionLabel>
            {otherActions.map((item) => (
              <MenuLink
                key={item.href}
                icon={item.icon}
                label={item.menuLabel}
                href={item.href}
                onClick={() => setOpen(false)}
              />
            ))}
          </>
        )}
      </Menu>
    </>
  );
}
