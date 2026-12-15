'use client';

import React, { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { isSentryClientEnabled } from '@/lib/sentry';

export default function GlobalError({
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
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex items-center justify-center bg-zinc-950 text-zinc-100 font-sans p-6">
        <main className="max-w-md w-full rounded-2xl border border-zinc-800 bg-surface-1 p-6 text-center space-y-4">
          <h1 className="text-lg font-semibold text-zinc-100">
            Application error
          </h1>
          <p className="text-sm text-zinc-400">
            A critical error interrupted loading Nexestate. Please reload to continue.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center justify-center min-h-10 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer"
          >
            Reload page
          </button>
        </main>
      </body>
    </html>
  );
}
