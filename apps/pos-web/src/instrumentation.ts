import * as Sentry from '@sentry/nextjs';

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Next's /api rewrite proxy registers 11 `close` listeners on each
    // proxied ServerResponse (vercel/next.js#97757), tripping Node's
    // default limit of 10. The listeners die with the per-request
    // response, so raise the default instead of chasing a leak.
    const { EventEmitter } = await import('node:events');
    EventEmitter.setMaxListeners(20);
    await import('./sentry.server.config');
  }
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
  }
}

export const onRequestError = Sentry.captureRequestError;
