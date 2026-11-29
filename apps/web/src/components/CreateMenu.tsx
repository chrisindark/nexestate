'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Briefcase, Building2, ChevronDown, FileText, Landmark, Plus, Users } from 'lucide-react';

const CONTEXT_ACTIONS = [
  { prefix: '/properties', label: 'Add property', href: '/properties?new=1' },
  { prefix: '/businesses', label: 'Register business', href: '/businesses?new=1' },
  { prefix: '/tenants', label: 'Add tenant', href: '/tenants?new=1' },
  { prefix: '/leases', label: 'New lease', href: '/leases?new=1' },
  { prefix: '/rent', label: 'Add rent charge', href: '/rent?new=1' },
  { prefix: '/finance', label: 'Add transaction', href: '/finance?new=1' },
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
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label="Create new"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center justify-center gap-1.5 min-h-11 sm:min-h-9 px-3 sm:px-3.5 py-1.5 rounded-[10px] bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer"
      >
        <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="hidden xs:inline sm:inline">Create</span>
        <ChevronDown
          className={`w-3.5 h-3.5 hidden sm:block transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Create new"
          className="absolute right-0 mt-2 w-56 rounded-xl border border-zinc-800 bg-surface-1 p-1.5 shadow-2xl z-50"
        >
          <p className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
            Quick create on this page
          </p>
          <Link
            href={action.href}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/15 transition-colors"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{action.label}</span>
          </Link>
          <div className="my-1.5 border-t border-zinc-800/80" />
          <p className="px-3 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
            Other things you can create
          </p>
          <Link
            href="/properties?new=1"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <Building2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>New property</span>
          </Link>
          <Link
            href="/businesses?new=1"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <Briefcase className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>New business</span>
          </Link>
          <Link
            href="/tenants?new=1"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <Users className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>New tenant</span>
          </Link>
          <Link
            href="/leases?new=1"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <FileText className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>New lease</span>
          </Link>
          <Link
            href="/finance?new=1"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <Landmark className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Finance transaction</span>
          </Link>
        </div>
      )}
    </div>
  );
}
