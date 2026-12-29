import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchWithCorrelation,
  previewInvitation,
  withCorrelationHeaders,
} from '@nexestate/api-client';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api-client correlation headers', () => {
  it('generates and propagates correlation and request ids', () => {
    const headers = withCorrelationHeaders();
    const correlationId = headers.get('X-Correlation-ID');
    expect(correlationId).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
    expect(headers.get('X-Request-ID')).toBe(correlationId);
  });

  it('preserves valid caller ids and replaces unsafe values', () => {
    const valid = withCorrelationHeaders({
      'X-Correlation-ID': 'cid-client-1',
      'X-Request-ID': 'req-client-1',
    });
    expect(valid.get('X-Correlation-ID')).toBe('cid-client-1');
    expect(valid.get('X-Request-ID')).toBe('req-client-1');

    const unsafe = withCorrelationHeaders({
      'X-Correlation-ID': 'bad value!',
      'X-Request-ID': 'bad/req',
    });
    expect(unsafe.get('X-Correlation-ID')).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
    expect(unsafe.get('X-Request-ID')).toBe(unsafe.get('X-Correlation-ID'));
  });

  it('applies correlation headers to public API fetches without auth', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await previewInvitation('invite-token');

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get('X-Correlation-ID')).toMatch(/^[A-Za-z0-9._-]{1,64}$/);
    expect(headers.get('X-Request-ID')).toBe(headers.get('X-Correlation-ID'));
    expect(headers.has('Authorization')).toBe(false);
  });

  it('keeps explicit headers on fetchWithCorrelation', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchWithCorrelation('/api/v1/example', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Correlation-ID': 'cid-1' },
      body: '{}',
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Correlation-ID')).toBe('cid-1');
    expect(headers.get('X-Request-ID')).toBe('cid-1');
  });
});
