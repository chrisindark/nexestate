'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, Check, ChevronDown, CircleHelp, LogOut, Settings } from 'lucide-react';
import { useAuth } from '../context/auth-context';
import { ROLE_LABELS } from '@/lib/workspace-access';
import { Button } from './ui/Button';
import { Menu, MenuAction, MenuDivider, MenuLink, MenuSectionLabel } from './ui/Menu';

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
  if (local) return local.slice(0, 2).toUpperCase();
  return 'NX';
}

export function UserMenu() {
  const router = useRouter();
  const { user, profile, workspaces, switchOrganization, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const currentUser = mounted ? user : null;
  const currentProfile = mounted ? profile : null;

  if (!currentUser) {
    return (
      <Link
        href="/login"
        className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 sm:min-h-9"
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

  const roleLabel =
    currentProfile?.role && ROLE_LABELS[currentProfile.role]
      ? currentProfile.role === 'owner' && currentProfile.isPrimaryOwner
        ? 'Primary Owner'
        : ROLE_LABELS[currentProfile.role]
      : null;

  const handleSwitchWorkspace = async (targetOrgId: string) => {
    if (targetOrgId === currentProfile?.organizationId) {
      setOpen(false);
      return;
    }
    setSwitchingOrgId(targetOrgId);
    try {
      await switchOrganization(targetOrgId);
      setOpen(false);
      router.push('/dashboard');
      router.refresh();
    } finally {
      setSwitchingOrgId(null);
    }
  };

  return (
    <>
      <Button
        ref={triggerRef}
        variant="secondary"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="account-menu"
        aria-label="Account menu"
        onClick={() => setOpen((prev) => !prev)}
        className="gap-2 py-1 pl-1.5 pr-2 sm:pr-2.5"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-xs font-semibold text-emerald-300">
          {initials}
        </span>
        <span className="hidden max-w-[130px] truncate text-xs font-medium text-zinc-200 lg:block">
          {displayName}
        </span>
        <ChevronDown
          className={`hidden h-3.5 w-3.5 text-zinc-400 transition-transform sm:block ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </Button>

      <Menu
        open={open}
        onClose={() => setOpen(false)}
        title="Account"
        triggerRef={triggerRef}
        id="account-menu"
        width={280}
      >
        <div className="px-3 py-2">
          <p className="truncate text-xs font-semibold text-zinc-100">{displayName}</p>
          {currentUser.email && <p className="mt-0.5 truncate text-xs text-zinc-400">{currentUser.email}</p>}
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium text-emerald-400">{orgName}</span>
            {roleLabel && (
              <span className="shrink-0 rounded-md border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                {roleLabel}
              </span>
            )}
          </div>
        </div>

        {workspaces.length > 1 && (
          <>
            <MenuDivider />
            <MenuSectionLabel>Switch workspace</MenuSectionLabel>
            {workspaces.map((ws) => {
              const isActive = ws.organizationId === currentProfile?.organizationId;
              return (
                <MenuAction
                  key={ws.organizationId}
                  icon={isActive ? Check : Building2}
                  label={ws.organizationName}
                  description={
                    ws.isPrimaryOwner
                      ? 'Primary Owner'
                      : ROLE_LABELS[ws.role] ?? ws.role
                  }
                  disabled={switchingOrgId === ws.organizationId}
                  onClick={() => handleSwitchWorkspace(ws.organizationId)}
                />
              );
            })}
          </>
        )}

        <MenuDivider />
        <MenuLink icon={Settings} label="Workspace, Team & Settings" href="/settings" onClick={() => setOpen(false)} />
        <MenuLink icon={CircleHelp} label="Help & glossary" href="/help" onClick={() => setOpen(false)} />
        <MenuDivider />
        <MenuAction
          icon={LogOut}
          label={signingOut ? 'Signing out...' : 'Sign out'}
          danger
          disabled={signingOut}
          onClick={handleSignOut}
        />
      </Menu>
    </>
  );
}
