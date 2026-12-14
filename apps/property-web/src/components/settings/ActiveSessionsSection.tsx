'use client';

import React from 'react';
import { Laptop, LogOut } from 'lucide-react';
import { useActiveSessions } from '@nexestate/auth';
import { Badge, Button, Card, Skeleton, useConfirm, useToast } from '@/components/ui';

export function ActiveSessionsSection() {
  const { data, loading, error, revoking, reload, signOutOthers } =
    useActiveSessions();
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
              Review your current session and sign out any forgotten or
              compromised devices.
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
        <div className="space-y-3">
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-100">
                This device
              </span>
              <Badge variant="success">Current session</Badge>
            </div>
            <p className="text-xs text-zinc-300 break-all">
              {data.currentSession.userAgent || 'Browser / API client'}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-500">
              {data.currentSession.ip && <span>IP: {data.currentSession.ip}</span>}
              {data.currentSession.sessionId && (
                <span>Session: {data.currentSession.sessionId.slice(0, 8)}</span>
              )}
              {data.currentSession.issuedAt && (
                <span>
                  Signed in:{' '}
                  {new Date(data.currentSession.issuedAt).toLocaleString(
                    'en-IN',
                    {
                      timeZone: 'Asia/Kolkata',
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    },
                  )}
                </span>
              )}
            </div>
          </div>

          {!data.otherSessionsListable && (
            <p className="text-xs text-zinc-500">{data.limitation}</p>
          )}
        </div>
      )}
    </Card>
  );
}
