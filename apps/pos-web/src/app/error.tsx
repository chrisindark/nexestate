'use client';

import React, { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { isSentryClientEnabled } from '@/lib/sentry';
import { Button } from '@/components/ui';

export default function PosError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (isSentryClientEnabled()) {
      Sentry.captureException(error);
    }
  }, [error]);

  return (
    <main className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-zinc-800 bg-surface-1 p-6 text-center space-y-4">
        <h1 className="text-lg font-semibold text-zinc-100">
          Something interrupted the POS counter
        </h1>
        <p className="text-sm text-zinc-400">
          Your saved catalog and completed invoices are safe. Reload to resume billing.
        </p>
        <Button variant="primary" size="md" onClick={() => reset()}>
          Try again
        </Button>
      </div>
    </main>
  );
}
