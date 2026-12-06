'use client';

import React, { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button, Card, LinkButton } from '@/components/ui';
import { isSentryClientEnabled } from '@/lib/sentry';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled route error:', error);
    if (isSentryClientEnabled()) {
      Sentry.captureException(error);
    }
  }, [error]);

  return (
    <main
      id="main-content"
      className="min-h-[70vh] flex items-center justify-center p-6"
    >
      <Card padding="lg" className="max-w-md w-full text-center space-y-5">
        <div className="mx-auto w-12 h-12 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-400 flex items-center justify-center">
          <AlertCircle className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold text-zinc-100">
            Something went wrong
          </h1>
          <p className="text-sm text-zinc-400 text-pretty">
            We ran into an unexpected problem loading this view. Try again or return to the dashboard.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Button variant="primary" size="md" onClick={() => reset()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Try again</span>
          </Button>
          <LinkButton href="/dashboard" variant="secondary" size="md">
            Go to dashboard
          </LinkButton>
        </div>
      </Card>
    </main>
  );
}
