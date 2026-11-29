'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, CircleHelp, LogOut, Settings } from 'lucide-react';
import { useAuth } from '../context/auth-context';

function getInitials(fullName?: string | null, email?: string | null): string {
  const name = fullName?.trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const local = email?.split('@')[0]?.trim();
  if (local) {
    return local.slice(0, 2).toUpperCase();
  }
  return 'NX';
}

export function UserMenu() {
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [mounted, setMounted] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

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

  const currentUser = mounted ? user : null;
  const currentProfile = mounted ? profile : null;

  if (!currentUser) {
    return (
      <Link
        href="/login"
        className="inline-flex items-center justify-center min-h-11 sm:min-h-9 px-3 py-1.5 rounded-[10px] border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 transition-colors"
      >
        Sign in
      </Link>
    );
  }

  const displayName =
    currentProfile?.fullName?.trim() ||
    (currentUser.user_metadata?.full_name as string | undefined)?.trim() ||
    currentUser.email ||
    'Account';
  const orgName = currentProfile?.organizationName?.trim() || 'My Property Portfolio';
  const initials = getInitials(displayName, currentUser.email);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      setOpen(false);
      router.push('/');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label="Account menu"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 min-h-11 sm:min-h-9 pl-1.5 pr-2 sm:pr-2.5 py-1 rounded-[10px] border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 text-zinc-200 transition-colors cursor-pointer"
      >
        <span className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center justify-center shrink-0">
          {initials}
        </span>
        <span className="hidden lg:block max-w-[130px] truncate text-xs font-medium text-zinc-200">
          {displayName}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 hidden sm:block transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account options"
          className="absolute right-0 mt-2 w-60 rounded-xl border border-zinc-800 bg-surface-1 p-1.5 shadow-2xl z-50"
        >
          <div className="px-3 py-2 border-b border-zinc-800/80 mb-1">
            <p className="text-xs font-semibold text-zinc-100 truncate">
              {displayName}
            </p>
            {currentUser.email && (
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                {currentUser.email}
              </p>
            )}
            <p className="text-[11px] text-emerald-400/90 truncate mt-1">
              {orgName}
            </p>
          </div>

          <Link
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <Settings className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
            <span>Account settings</span>
          </Link>

          <Link
            href="/help"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <CircleHelp className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
            <span>Help &amp; glossary</span>
          </Link>

          <button
            type="button"
            role="menuitem"
            disabled={signingOut}
            onClick={handleSignOut}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-11 rounded-lg text-xs font-medium text-zinc-300 hover:bg-zinc-900 hover:text-rose-300 transition-colors cursor-pointer disabled:opacity-50 text-left"
          >
            <LogOut className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
            <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
