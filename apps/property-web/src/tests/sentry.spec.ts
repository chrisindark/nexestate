import { buildApiErrorScope } from '@nexestate/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveErrorsSampleRate,
  resolveSentryDsn,
  resolveTracesSampleRate,
  scrubSentryEvent,
} from '@/lib/sentry';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Sentry runtime configuration', () => {
  it('enables only when a DSN is present and the opt-out flag is unset', () => {
    expect(resolveSentryDsn(' https://key@sentry.example/1 ', undefined)).toBe(
      'https://key@sentry.example/1',
    );
    expect(resolveSentryDsn('https://key@sentry.example/1', 'false')).toBeUndefined();
    expect(resolveSentryDsn(undefined, undefined)).toBeUndefined();
  });

  it('clamps the optional trace sample rate', () => {
    expect(resolveTracesSampleRate(undefined)).toBe(0.1);
    expect(resolveTracesSampleRate('2')).toBe(1);
    expect(resolveTracesSampleRate('0')).toBe(0);
  });

  it('samples all error events by default and clamps the override', () => {
    expect(resolveErrorsSampleRate(undefined)).toBe(1);
    expect(resolveErrorsSampleRate('2')).toBe(1);
    expect(resolveErrorsSampleRate('0.5')).toBe(0.5);
  });
});

describe('Sentry event privacy', () => {
  it('removes identities, raw request data and secret-bearing fields', () => {
    const event = {
      user: { id: 'user-1', email: 'owner@example.com' },
      request: {
        url: '/dashboard?token=secret&tab=overview',
        headers: { authorization: 'Bearer secret' },
        cookies: { session: 'secret' },
        data: { password: 'secret' },
        query_string: 'token=secret',
      },
      extra: { card_number: '4111111111111111', nested: { api_key: 'secret' } },
      contexts: { custom: { note: 'plain', session_id: 'secret' } },
    };

    scrubSentryEvent(event);

    expect(event.user).toBeUndefined();
    expect(event.request).toEqual({ url: '/dashboard' });
    expect(event.extra).toEqual({ nested: {} });
    expect(event.contexts).toEqual({ custom: { note: 'plain' } });
  });
});

describe('API client error reporting', () => {
  it('tags request failures without sending query strings', () => {
    expect(
      buildApiErrorScope({
        method: 'POST',
        url: '/api/v1/rent?token=secret&page=1',
        status: 503,
        correlationId: 'cid-1',
        organizationId: 'org-1',
      }),
    ).toEqual({
      tags: {
        source: 'api_client',
        'http.method': 'POST',
        'http.status_code': '503',
        correlation_id: 'cid-1',
        organization_id: 'org-1',
      },
      context: { api: { path: '/api/v1/rent' } },
    });
  });
});
