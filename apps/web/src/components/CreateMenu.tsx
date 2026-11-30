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
  Plus,
  Users,
} from 'lucide-react';
import { Button } from './ui/Button';
import { Menu, MenuDivider, MenuLink, MenuSectionLabel } from './ui/Menu';

const CONTEXT_ACTIONS = [
  { prefix: '/properties', label: 'Add property', href: '/properties?new=1' },
  { prefix: '/businesses', label: 'Register business', href: '/businesses?new=1' },
  { prefix: '/tenants', label: 'Add tenant', href: '/tenants?new=1' },
  { prefix: '/leases', label: 'New lease', href: '/leases?new=1' },
  { prefix: '/rent', label: 'Add rent charge', href: '/rent?new=1' },
  { prefix: '/finance', label: 'Add transaction', href: '/finance?new=1' },
  { prefix: '/lodge', label: 'New reservation', href: '/lodge?new=1' },
  { prefix: '/dormitory', label: 'Allocate bed', href: '/dormitory?new=1' },
  { prefix: '/pos', label: 'Add product', href: '/pos?new=product' },
] as const;

function getContextAction(pathname: string) {
  const match = CONTEXT_ACTIONS.find(
    (action) => pathname === action.prefix || pathname.startsWith(`${action.prefix}/`),
  );
  return match ?? { label: 'Add property', href: '/properties?new=1' };
}

export function CreateMenu() {
  const pathname = usePathname();
  const action = getContextAction(pathname);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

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
        <MenuLink icon={Plus} label={action.label} href={action.href} active onClick={() => setOpen(false)} />
        <MenuDivider />
        <MenuSectionLabel>Other things you can create</MenuSectionLabel>
        <MenuLink icon={Building2} label="New property" href="/properties?new=1" onClick={() => setOpen(false)} />
        <MenuLink icon={Briefcase} label="New business" href="/businesses?new=1" onClick={() => setOpen(false)} />
        <MenuLink icon={Users} label="New tenant" href="/tenants?new=1" onClick={() => setOpen(false)} />
        <MenuLink icon={FileText} label="New lease" href="/leases?new=1" onClick={() => setOpen(false)} />
        <MenuLink icon={Landmark} label="Finance transaction" href="/finance?new=1" onClick={() => setOpen(false)} />
        <MenuLink icon={BedDouble} label="Lodge reservation" href="/lodge?new=1" onClick={() => setOpen(false)} />
        <MenuLink icon={Bed} label="Dormitory bed allocation" href="/dormitory?new=1" onClick={() => setOpen(false)} />
      </Menu>
    </>
  );
}
