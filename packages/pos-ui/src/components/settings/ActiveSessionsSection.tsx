'use client';

import React from 'react';
import { Laptop, LogOut } from 'lucide-react';
import { useActiveSessions } from '@nexestate/auth';
import { Badge, Button, Card, Skeleton, useConfirm, useToast } from '@nexestate/ui';

function formatKolkataTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function ActiveSessionsSection() {
  const {
    data,
    loading,
    error,
    revoking,
    revokingId,
    reload,
    signOutOthers,
    signOutSession,
  } = useActiveSessions();
  const confirm = useConfirm();
  const toast = useToast();

  const handleRevokeOthers = async () => {
    const ok = await confirm({
      title: 'Sign out all other devices?',
      description:
        'This will immediately sign out every other browser and device signed in to your account. Your current session will remain active.',
      confirmLabel: 'Sign out other devices',
      cancelLabel: 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await signOutOthers();
      toast.success('Signed out all other devices');
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Could not sign out other devices.',
      );
    }
  };

  const handleRevokeOne = async (sessionRecordId: string, label: string) => {
    const ok = await confirm({
      title: `Sign out ${label}?`,
      description:
        'This device will be blocked from accessing the Nexestate API immediately and will need to sign in again.',
      confirmLabel: 'Sign out device',
      cancelLabel: 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await signOutSession(sessionRecordId);
      toast.success(`Signed out ${label}`);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : 'Could not sign out this device.',
      );
    }
  };

  const sessions =
    data?.sessions && data.sessions.length > 0
      ? data.sessions
      : data?.currentSession
        ? [data.currentSession]
        : [];

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Laptop
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Active sessions
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Review devices signed in to Nexestate and sign out any forgotten or
              compromised session.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={revoking}
          onClick={handleRevokeOthers}
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sign out all other devices</span>
        </Button>
      </div>

      {loading && (
        <div className="space-y-2" aria-label="Loading active sessions">
          <Skeleton className="h-16 w-full" />
        </div>
      )}

      {!loading && error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <Button type="button" variant="secondary" size="sm" onClick={reload}>
            Retry
          </Button>
        </div>
      )}

      {!loading && !error && data && (
        <div className="space-y-2.5">
          {sessions.map((session, idx) => {
            const label =
              session.sessionLabel ||
              session.userAgent ||
              'Browser / API client';
            const signedIn = formatKolkataTime(session.issuedAt);
            const lastSeen = formatKolkataTime(session.lastSeenAt);

            return (
              <div
                key={session.id ?? `${session.sessionId ?? 'cur'}-${idx}`}
                className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-zinc-100">
                      {session.current ? `This device · ${label}` : label}
                    </span>
                    {session.current && (
                      <Badge variant="success">Current session</Badge>
                    )}
                  </div>
                  {!session.current && session.id && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={revokingId === session.id}
                      onClick={() => void handleRevokeOne(session.id!, label)}
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign out</span>
                    </Button>
                  )}
                </div>
                {session.userAgent && (
                  <p className="text-[11px] text-zinc-400 break-all">
                    {session.userAgent}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-500">
                  {session.ip && <span>IP: {session.ip}</span>}
                  {session.sessionId && (
                    <span>Session: {session.sessionId.slice(0, 8)}</span>
                  )}
                  {signedIn && <span>Signed in: {signedIn}</span>}
                  {lastSeen && <span>Last active: {lastSeen}</span>}
                </div>
              </div>
            );
          })}

          <p className="text-xs text-zinc-500">{data.limitation}</p>
        </div>
      )}
    </Card>
  );
}
