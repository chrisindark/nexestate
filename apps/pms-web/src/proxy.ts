import { createSessionProxy } from '@nexestate/auth/session-proxy';

export const PMS_PROTECTED_PREFIXES = ['/stays', '/lodge', '/dormitory', '/settings'];

export const proxy = createSessionProxy(PMS_PROTECTED_PREFIXES);

export const config = {
  matcher: [
    // API requests are proxied via next.config.ts and already carry auth headers;
    // skip the Supabase session refresh so they don't pay for it twice.
    '/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
