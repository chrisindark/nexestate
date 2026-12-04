import { createServerClient } from '@supabase/ssr';
import { createLoggingSupabaseFetch, logWebEvent } from '@nexestate/supabase';
import { NextResponse, type NextRequest } from 'next/server';

function isProtectedRoute(pathname: string, protectedPrefixes: string[]): boolean {
  return protectedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Shared Next.js 16 proxy: refreshes the Supabase SSR session and redirects
 * unauthenticated visitors away from protected routes. Each app owns its own
 * prefix list and matcher config; the session logic lives here once.
 */
export function createSessionProxy(protectedPrefixes: string[], loginPath = '/login') {
  return async function sessionProxy(request: NextRequest) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
      '';

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.next({ request });
    }

    let response = NextResponse.next({ request });

    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      global: {
        fetch: createLoggingSupabaseFetch('proxy'),
      },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    });

    const startedAt = Date.now();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error) {
      logWebEvent({
        kind: 'supabase',
        runtime: 'proxy',
        level: 'warn',
        operation: 'proxy.auth.getUser',
        method: request.method,
        url: request.nextUrl.pathname,
        ok: false,
        durationMs: Date.now() - startedAt,
        errorMessage: error.message,
      });
    }

    if (!user && isProtectedRoute(request.nextUrl.pathname, protectedPrefixes)) {
      const loginUrl = new URL(loginPath, request.url);
      const nextPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;
      loginUrl.searchParams.set('next', nextPath);
      logWebEvent({
        kind: 'supabase',
        runtime: 'proxy',
        level: 'info',
        operation: 'proxy.auth.redirectToLogin',
        method: request.method,
        url: request.nextUrl.pathname,
        status: 307,
        ok: true,
        durationMs: Date.now() - startedAt,
        requestSummary: { protectedRoute: request.nextUrl.pathname },
      });
      return NextResponse.redirect(loginUrl);
    }

    return response;
  };
}
