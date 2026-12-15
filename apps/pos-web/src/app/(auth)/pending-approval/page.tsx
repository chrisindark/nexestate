'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock3, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui';

export default function PendingApprovalPage() {
  const router = useRouter();
  const { user, accountStatus, isLoading, refreshProfile, signOut } = useAuth();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!isLoading && !accountStatus && user) {
      router.replace('/pos');
    }
  }, [isLoading, accountStatus, user, router]);

  const handleCheckAgain = async () => {
    setChecking(true);
    try {
      await refreshProfile();
    } finally {
      setChecking(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace('/login');
  };

  const revoked = accountStatus === 'revoked';

  return (
    <div className="px-6 py-12 sm:px-12">
      <div className="mx-auto max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            {revoked ? (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Clock3 className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-100">
              {revoked ? 'Access revoked' : 'Awaiting approval'}
            </h1>
            <p className="text-sm text-zinc-400">
              {user?.email ?? 'Your account'}
            </p>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-zinc-400">
          {revoked
            ? 'This account was suspended by a platform administrator. Your records are preserved, but reads and writes are blocked. Contact the owner if you believe this is a mistake.'
            : 'Your account was created, but a workspace is only provisioned after a platform administrator vouches for it. No shop workspace or billing data has been created yet.'}
        </p>

        <div className="flex flex-wrap gap-2">
          {!revoked && (
            <Button variant="primary" onClick={handleCheckAgain} loading={checking}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Check again
            </Button>
          )}
          <Button variant="secondary" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
