import { createSessionProxy } from '@nexestate/auth/session-proxy';

export const proxy = createSessionProxy([
  '/dashboard',
  '/properties',
  '/businesses',
  '/tenants',
  '/leases',
  '/rent',
  '/finance',
  '/lodge',
  '/dormitory',
  '/pos',
  '/maintenance',
  '/utilities',
  '/payment-links',
  '/import',
  '/vault',
  '/settings',
  '/help',
  '/admin',
]);

export const config = {
  matcher: [
    // API requests are proxied via next.config.ts and already carry auth headers;
    // skip the Supabase session refresh so they don't pay for it twice.
    '/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
