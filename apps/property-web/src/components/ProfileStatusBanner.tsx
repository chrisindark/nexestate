'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, MailCheck, RefreshCw, X } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { acceptInvitation, fetchPendingInvitationsForMe } from '@/lib/api';
import { ROLE_LABELS, getDefaultLandingRoute } from '@/lib/workspace-access';
import type { OrganizationInvitation } from '@/types';
import { Button, IconButton, useToast } from '@/components/ui';

export function ProfileStatusBanner() {
  const router = useRouter();
  const toast = useToast();
  const { user, profile, profileError, refreshProfile, switchOrganization } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<OrganizationInvitation[]>([]);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);

  useEffect(() => {
    if (!profileError) {
      setDismissed(false);
    }
  }, [profileError]);

  useEffect(() => {
    let active = true;
    if (!user || profileError) {
      setPendingInvites([]);
      return;
    }
    fetchPendingInvitationsForMe()
      .then((list) => {
        if (active) setPendingInvites(list);
      })
      .catch(() => {
        if (active) setPendingInvites([]);
      });
    return () => {
      active = false;
    };
  }, [user, profileError, profile?.organizationId]);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await refreshProfile();
    } finally {
      setRetrying(false);
    }
  };

  const handleAcceptInvite = async (invite: OrganizationInvitation) => {
    setAcceptingId(invite.id);
    try {
      const result = await acceptInvitation({ invitationId: invite.id });
      setPendingInvites((prev) => prev.filter((item) => item.id !== invite.id));
      await switchOrganization(result.organizationId);
      toast.success(
        'Invitation accepted',
        `Joined ${invite.organizationName ?? 'workspace'} as ${ROLE_LABELS[result.role] ?? result.role}.`,
      );
      router.push(getDefaultLandingRoute(profile));
      router.refresh();
    } catch (err: unknown) {
      toast.error(
        'Could not accept invitation',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setAcceptingId(null);
    }
  };

  if (user && profileError && !dismissed) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 print:hidden"
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              Unable to sync workspace profile details right now. Core features remain available.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              loading={retrying}
              onClick={handleRetry}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
            <IconButton
              aria-label="Dismiss profile sync warning"
              onClick={() => setDismissed(true)}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
          </div>
        </div>
      </div>
    );
  }

  if (user && pendingInvites.length > 0) {
    const first = pendingInvites[0];
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-b border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-100 print:hidden"
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MailCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              You were invited to join{' '}
              <strong className="font-semibold text-white">
                {first.organizationName ?? 'another workspace'}
              </strong>{' '}
              as <strong className="font-semibold">{ROLE_LABELS[first.invitedRole] ?? first.invitedRole}</strong>.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="primary"
              size="sm"
              loading={acceptingId === first.id}
              onClick={() => handleAcceptInvite(first)}
            >
              Accept & Switch
            </Button>
            <IconButton
              aria-label="Dismiss invitation notice"
              onClick={() =>
                setPendingInvites((prev) => prev.filter((item) => item.id !== first.id))
              }
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
