import * as Sentry from '@sentry/nestjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from './request-context.js';
import {
  applyRequestContextTags,
  captureServerException,
  captureServiceError,
  readSentryDsn,
  resolveErrorsSampleRate,
  resolveTracesSampleRate,
  scrubSentryEvent,
} from './sentry.js';

const { scopeSetTag } = vi.hoisted(() => ({ scopeSetTag: vi.fn() }));

vi.mock('@sentry/nestjs', () => ({
  withScope: vi.fn((callback: (scope: { setTag: () => void }) => void) =>
    callback({ setTag: scopeSetTag }),
  ),
  captureException: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

function requestContext(): RequestContext {
  return {
    correlationId: 'cid-123',
    method: 'GET',
    path: '/api/v1/dashboard',
    userId: 'user-1',
    organizationId: 'org-1',
    startedAt: 0,
  };
}

describe('Sentry configuration', () => {
  it('enables only when a DSN is present and the opt-out flag is unset', () => {
    vi.stubEnv('SENTRY_DSN', ' https://key@sentry.example/1 ');
    expect(readSentryDsn()).toBe('https://key@sentry.example/1');

    vi.stubEnv('SENTRY_ENABLED', 'false');
    expect(readSentryDsn()).toBeUndefined();
  });

  it('clamps the optional trace sample rate', () => {
    expect(resolveTracesSampleRate()).toBe(0.1);
    vi.stubEnv('SENTRY_TRACES_SAMPLE_RATE', '2');
    expect(resolveTracesSampleRate()).toBe(1);
    vi.stubEnv('SENTRY_TRACES_SAMPLE_RATE', '0');
    expect(resolveTracesSampleRate()).toBe(0);
  });

  it('samples all error events by default and clamps the override', () => {
    expect(resolveErrorsSampleRate()).toBe(1);
    vi.stubEnv('SENTRY_ERRORS_SAMPLE_RATE', '2');
    expect(resolveErrorsSampleRate()).toBe(1);
    vi.stubEnv('SENTRY_ERRORS_SAMPLE_RATE', '0.5');
    expect(resolveErrorsSampleRate()).toBe(0.5);
  });
});

describe('Sentry event privacy', () => {
  it('removes identities, raw request data and secret-bearing fields', () => {
    const event = {
      user: { id: 'user-1', email: 'owner@example.com' },
      request: {
        url: '/api/v1/rent?token=secret&page=2',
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
    expect(event.request).toEqual({ url: '/api/v1/rent' });
    expect(event.extra).toEqual({ nested: {} });
    expect(event.contexts).toEqual({ custom: { note: 'plain' } });
  });

  it('adds only trusted correlation and workspace identifiers as tags', () => {
    const event = { tags: { service: 'api' } };

    applyRequestContextTags(event, requestContext());

    expect(event.tags).toEqual({
      service: 'api',
      correlation_id: 'cid-123',
      organization_id: 'org-1',
      user_id: 'user-1',
    });
  });
});

describe('captureServerException', () => {
  it('captures 5xx failures only when Sentry is enabled', () => {
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.example/1');
    const error = new Error('boom');

    captureServerException(error, 400);
    expect(Sentry.captureException).not.toHaveBeenCalled();

    captureServerException(error, 500);
    expect(Sentry.captureException).toHaveBeenCalledWith(error);
  });
});

describe('captureServiceError', () => {
  it('tags locally handled failures so swallowed errors remain visible', () => {
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.example/1');
    const error = new Error('section failed');

    captureServiceError(error, {
      service: 'DashboardService',
      operation: 'getOverview',
      tags: { section: 'properties' },
    });

    expect(scopeSetTag).toHaveBeenCalledWith('service', 'DashboardService');
    expect(scopeSetTag).toHaveBeenCalledWith('operation', 'getOverview');
    expect(scopeSetTag).toHaveBeenCalledWith('section', 'properties');
    expect(Sentry.captureException).toHaveBeenCalledWith(error);
  });

  it('does nothing without a DSN', () => {
    captureServiceError(new Error('ignored'), {
      service: 'DashboardService',
      operation: 'getOverview',
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
