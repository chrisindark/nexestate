import React from 'react';
import { Compass } from 'lucide-react';
import { Card, LinkButton } from '@/components/ui';

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-100 p-6"
    >
      <Card padding="lg" className="max-w-md w-full text-center space-y-5">
        <div className="mx-auto w-12 h-12 rounded-2xl border border-zinc-800 bg-zinc-900 text-emerald-400 flex items-center justify-center">
          <Compass className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-mono text-emerald-400">404</p>
          <h1 className="text-xl font-bold text-zinc-100">Page not found</h1>
          <p className="text-sm text-zinc-400 text-pretty">
            The page you requested does not exist or may have been moved.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <LinkButton href="/dashboard" variant="primary" size="md">
            Open dashboard
          </LinkButton>
          <LinkButton href="/" variant="secondary" size="md">
            Back to home
          </LinkButton>
        </div>
      </Card>
    </main>
  );
}
