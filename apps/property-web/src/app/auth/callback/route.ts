import type { EmailOtpType } from '@supabase/supabase-js';
import { logWebEvent } from '@nexestate/supabase';
import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '../../../lib/supabase-server';

function getSafeNextPath(nextParam: string | null): string {
  if (!nextParam || !nextParam.startsWith('/') || nextParam.startsWith('//')) {
    return '/dashboard';
  }
  return nextParam;
}

export async function GET(request: NextRequest) {
  const startedAt = Date.now();
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const tokenHash = requestUrl.searchParams.get('token_hash');
  const type = requestUrl.searchParams.get('type') as EmailOtpType | null;
  const nextPath = getSafeNextPath(requestUrl.searchParams.get('next'));
  const errorDescription =
    requestUrl.searchParams.get('error_description') ||
    requestUrl.searchParams.get('error');

  if (errorDescription) {
    logWebEvent({
      kind: 'supabase',
      runtime: 'route-handler',
      level: 'warn',
      operation: 'auth.callback.providerError',
      method: 'GET',
      url: requestUrl.pathname,
      status: 302,
      ok: false,
      durationMs: Date.now() - startedAt,
      requestSummary: { nextPath, hasCode: Boolean(code) },
      errorMessage: errorDescription,
    });
    const loginUrl = new URL('/login', requestUrl.origin);
    loginUrl.searchParams.set('error', errorDescription);
    return NextResponse.redirect(loginUrl);
  }

  const supabase = await createSupabaseServerClient('route-handler');
  if (!supabase) {
    logWebEvent({
      kind: 'supabase',
      runtime: 'route-handler',
      level: 'error',
      operation: 'auth.callback.unconfigured',
      method: 'GET',
      url: requestUrl.pathname,
      status: 302,
      ok: false,
      durationMs: Date.now() - startedAt,
      errorMessage: 'Supabase is not configured on the server.',
    });
    return NextResponse.redirect(new URL('/login', requestUrl.origin));
  }

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    logWebEvent({
      kind: 'supabase',
      runtime: 'route-handler',
      level: error ? 'warn' : 'info',
      operation: 'auth.callback.exchangeCodeForSession',
      method: 'GET',
      url: requestUrl.pathname,
      status: 302,
      ok: !error,
      durationMs: Date.now() - startedAt,
      requestSummary: { nextPath },
      responseSummary: { hasSession: Boolean(data?.session) },
      errorMessage: error?.message,
      userId: data?.user?.id ?? null,
    });
    if (!error) {
      return NextResponse.redirect(new URL(nextPath, requestUrl.origin));
    }
    const loginUrl = new URL('/login', requestUrl.origin);
    loginUrl.searchParams.set('error', error.message);
    return NextResponse.redirect(loginUrl);
  }

  if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    logWebEvent({
      kind: 'supabase',
      runtime: 'route-handler',
      level: error ? 'warn' : 'info',
      operation: 'auth.callback.verifyOtp',
      method: 'GET',
      url: requestUrl.pathname,
      status: 302,
      ok: !error,
      durationMs: Date.now() - startedAt,
      requestSummary: { type, nextPath },
      responseSummary: { hasSession: Boolean(data?.session) },
      errorMessage: error?.message,
      userId: data?.user?.id ?? null,
    });
    if (!error) {
      return NextResponse.redirect(new URL(nextPath, requestUrl.origin));
    }
    const loginUrl = new URL('/login', requestUrl.origin);
    loginUrl.searchParams.set('error', error.message);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.redirect(new URL(nextPath, requestUrl.origin));
}
