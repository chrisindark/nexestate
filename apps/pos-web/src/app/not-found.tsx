import React from 'react';
import { LinkButton } from '@/components/ui';

export default function NotFound() {
  return (
    <main className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-zinc-800 bg-surface-1 p-6 text-center space-y-4">
        <p className="font-mono text-xs uppercase tracking-widest text-emerald-400">404</p>
        <h1 className="text-xl font-bold text-zinc-100">Page not found</h1>
        <p className="text-sm text-zinc-400">
          That POS page doesn&apos;t exist or moved. Return to your counter to keep billing.
        </p>
        <LinkButton href="/pos" variant="primary" size="md">
          Open POS Counter
        </LinkButton>
      </div>
    </main>
  );
}
