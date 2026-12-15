'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, Check, ChevronDown, LogOut, Settings, Store } from 'lucide-react';
import { useAuth } from '../context/auth-context';
import { ROLE_LABELS } from '@/lib/workspace-access';
import {
  Button,
  Menu,
  MenuAction,
  MenuDivider,
  MenuLink,
  MenuSectionLabel,
} from '@/components/ui';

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
  return 'NP';
}

export function PosUserMenu() {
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
        className="inline-flex min-h-10 items-center justify-center rounded-[10px] border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 sm:min-h-9"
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
  const orgName = currentProfile?.organizationName?.trim() || 'POS Workspace';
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
      router.push('/pos');
      router.refresh();
    } finally {
      setSwitchingOrgId(null);
    }
  };

  return (
    <div className="relative">
      <Button
        ref={triggerRef}
        variant="secondary"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
        className="px-2 sm:px-2.5"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-600/20 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 shrink-0">
          {initials}
        </span>
        <span className="hidden md:flex flex-col items-start text-left max-w-[140px] leading-tight">
          <span className="text-xs font-semibold text-zinc-100 truncate w-full">
            {displayName}
          </span>
          <span className="text-[10px] text-zinc-400 truncate w-full">{orgName}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </Button>

      <Menu
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        title="Account"
        id="pos-account-menu"
        width={260}
      >
        <div className="px-3.5 py-3 border-b border-zinc-800 space-y-1">
          <p className="text-xs font-semibold text-zinc-100 truncate">{displayName}</p>
          {currentUser.email && (
            <p className="text-[11px] text-zinc-400 truncate">{currentUser.email}</p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-medium">
              <Building2 className="w-3 h-3" aria-hidden="true" />
              <span className="truncate max-w-[130px]">{orgName}</span>
            </span>
            {roleLabel && (
              <span className="inline-flex items-center rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                {roleLabel}
              </span>
            )}
          </div>
        </div>

        {workspaces.length > 1 && (
          <>
            <MenuSectionLabel>Switch workspace</MenuSectionLabel>
            <div className="max-h-48 overflow-y-auto px-1">
              {workspaces.map((ws) => {
                const isCurrent = ws.organizationId === currentProfile?.organizationId;
                return (
                  <MenuAction
                    key={ws.organizationId}
                    icon={Check}
                    label={ws.organizationName}
                    description={
                      isCurrent
                        ? 'Current workspace'
                        : ROLE_LABELS[ws.role] ?? ws.role
                    }
                    disabled={switchingOrgId !== null}
                    onClick={() => void handleSwitchWorkspace(ws.organizationId)}
                  />
                );
              })}
            </div>
            <MenuDivider />
          </>
        )}

        <MenuLink
          href="/shops"
          icon={Store}
          label="Shops & GST"
          onClick={() => setOpen(false)}
        />
        <MenuLink
          href="/settings"
          icon={Settings}
          label="Settings & 2FA"
          onClick={() => setOpen(false)}
        />

        <MenuDivider />

        <MenuAction
          icon={LogOut}
          label={signingOut ? 'Signing out…' : 'Sign out'}
          onClick={() => void handleSignOut()}
          disabled={signingOut}
          danger
        />
      </Menu>
    </div>
  );
}
