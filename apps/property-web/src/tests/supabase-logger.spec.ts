import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearWebLogs,
  createLoggingSupabaseFetch,
  formatLogStatus,
  getWebLogs,
  logWebEvent,
  sanitizeRecord,
  sanitizeUrl,
  subscribeWebLogs,
} from '@nexestate/supabase';

describe('supabase & web logger', () => {
  beforeEach(() => {
    clearWebLogs();
    vi.restoreAllMocks();
  });

  it('redacts sensitive query parameters and payload fields while masking emails', () => {
    expect(
      sanitizeUrl(
        'https://proj.supabase.co/auth/v1/verify?token_hash=secret123&type=signup&code=abc',
      ),
    ).toBe(
      'https://proj.supabase.co/auth/v1/verify?token_hash=%5BREDACTED%5D&type=signup&code=%5BREDACTED%5D',
    );

    expect(
      sanitizeRecord({
        email: 'owner@nexestate.in',
        password: 'super-secret-password',
        refresh_token: 'rt_123',
        provider: 'google',
      }),
    ).toEqual({
      email: 'ow***@nexestate.in',
      password: '[REDACTED]',
      refresh_token: '[REDACTED]',
      provider: 'google',
    });
  });

  it('redacts tokens hidden inside redirect query values', () => {
    expect(
      sanitizeUrl(
        'https://app.example.com/auth/callback?next=%2Finvite%3Ftoken%3Dsecret123',
      ),
    ).toBe(
      'https://app.example.com/auth/callback?next=%2Finvite%3Ftoken%3D%255BREDACTED%255D',
    );

    expect(
      sanitizeRecord({
        nextPath: '/invite?token=secret123',
        hasCode: true,
      }),
    ).toEqual({
      nextPath: '/invite?token=%5BREDACTED%5D',
      hasCode: true,
    });
  });

  it('logs direct Supabase HTTP requests and responses without modifying request headers', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'invalid_grant',
          error_description: 'Invalid login credentials',
        }),
        {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'content-type': 'application/json' },
        },
      ),
    );

    const instrumentedFetch = createLoggingSupabaseFetch('browser', mockFetch);
    const res = await instrumentedFetch(
      'https://proj.supabase.co/auth/v1/token?grant_type=password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@nexestate.in',
          password: 'wrong-password',
        }),
      },
    );

    expect(res.status).toBe(400);
    // Body must remain readable by @supabase/supabase-js
    expect(await res.json()).toEqual({
      error: 'invalid_grant',
      error_description: 'Invalid login credentials',
    });

    // Ensure no custom headers were injected into cross-origin Supabase call
    const passedInit = mockFetch.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(passedInit.headers).has('X-Correlation-ID')).toBe(false);

    const logs = getWebLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      kind: 'supabase',
      runtime: 'browser',
      level: 'warn',
      operation: 'supabase.auth.token(password)',
      method: 'POST',
      status: 400,
      ok: false,
      errorMessage: 'Invalid login credentials',
      requestSummary: {
        email: 'ow***@nexestate.in',
        password: '[REDACTED]',
      },
      responseSummary: {
        error: 'invalid_grant',
        message: 'Invalid login credentials',
      },
    });
  });

  it('captures network errors and notifies subscribers', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeWebLogs(listener);

    const failingFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const instrumented = createLoggingSupabaseFetch('proxy', failingFetch);

    await expect(
      instrumented('https://proj.supabase.co/auth/v1/user'),
    ).rejects.toThrow('Failed to fetch');

    logWebEvent({
      kind: 'api',
      runtime: 'browser',
      operation: 'api.GET',
      method: 'GET',
      url: '/api/v1/user/me',
      status: 200,
      ok: true,
      durationMs: 12,
    });

    expect(listener).toHaveBeenCalledTimes(2);
    const logs = getWebLogs();
    expect(logs).toHaveLength(2);
    expect(logs[1].level).toBe('error');
    expect(logs[1].status).toBeNull();
    expect(logs[1].networkError).toBe(true);
    expect(logs[1].errorMessage).toBe('Failed to fetch');

    unsubscribe();
  });

  it('labels status-less auth events by outcome, not as network errors', () => {
    expect(formatLogStatus({ status: 200, ok: true })).toBe('200');
    expect(formatLogStatus({ status: null, networkError: true, ok: false })).toBe(
      'NETWORK_ERR',
    );
    expect(formatLogStatus({ status: null, ok: true })).toBe('OK');
    expect(formatLogStatus({ status: null, ok: false })).toBe('ERR');

    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      operation: 'auth.resend',
      method: 'AUTH',
      ok: true,
      durationMs: 10,
    });
    expect(getWebLogs()[0]).toMatchObject({
      status: null,
      ok: true,
      level: 'info',
    });
    expect(getWebLogs()[0].networkError).toBeUndefined();
  });
});
