'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth, useImpersonation } from '@/context/auth-context';
import { decideAccount, fetchAdminAccounts } from '@/lib/api';
import type { PlatformAccount } from '@/types';
import { Button, useToast } from '@/components/ui';

export default function AdminAccountsPage() {
  const { profile } = useAuth();
  const { start: startImpersonation } = useImpersonation();
  const toast = useToast();
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setAccounts(await fetchAdminAccounts());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load account requests.');
    }
  }, []);

  useEffect(() => {
    if (profile?.isPlatformAdmin) {
      void load();
    }
  }, [profile?.isPlatformAdmin, load]);

  const decide = async (userId: string, action: 'accept' | 'revoke') => {
    setBusyId(userId);
    try {
      await decideAccount(userId, action);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update this account.');
    } finally {
      setBusyId(null);
    }
  };

  const viewAs = async (account: PlatformAccount) => {
    const reason = window.prompt(
      `Why are you viewing ${account.email || account.userId}'s workspace?`,
      'Support request',
    );
    if (!reason?.trim()) return;

    setBusyId(account.userId);
    try {
      await startImpersonation(account.userId, reason.trim());
      toast.success('Viewing customer workspace', 'Use the banner to exit view-as mode.');
    } catch (err: unknown) {
      toast.error(
        'Could not start view-as',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (profile && !profile.isPlatformAdmin) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <p className="text-sm text-zinc-400">Platform administrator access required.</p>
      </main>
    );
  }

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl space-y-5 px-4 py-8 sm:px-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100">Account approvals</h1>
        <p className="text-sm text-zinc-400">
          Vouch for new owners or suspend access. Revoked records are kept for audit.
        </p>
      </header>

      <p>
        <Link href="/admin" className="text-sm text-emerald-400 hover:underline">
          ← Admin dashboard
        </Link>
      </p>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/40">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Requested</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.userId} className="border-b border-zinc-800/60 last:border-0">
                <td className="px-4 py-3">
                  <div className="font-medium text-zinc-100">{account.fullName || 'Unnamed user'}</div>
                  <div className="text-xs text-zinc-500">{account.email || account.userId}</div>
                </td>
                <td className="px-4 py-3">
                  <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300">
                    {account.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-zinc-500">
                  {new Date(account.createdAt).toLocaleString()}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    {account.status === 'approved' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyId === account.userId}
                        onClick={() => void viewAs(account)}
                      >
                        View as
                      </Button>
                    )}
                    {account.status !== 'approved' && (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={busyId === account.userId}
                        onClick={() => decide(account.userId, 'accept')}
                      >
                        Accept
                      </Button>
                    )}
                    {account.status !== 'revoked' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyId === account.userId}
                        onClick={() => decide(account.userId, 'revoke')}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {accounts.length === 0 && !error && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-sm text-zinc-500">
                  No account requests yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
