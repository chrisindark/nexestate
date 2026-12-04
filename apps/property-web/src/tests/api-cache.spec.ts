import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.NEXT_PUBLIC_API_CACHE_TTL_MS = '50';

type ApiCache = typeof import('@/lib/api-cache');
let cache: ApiCache;

function jsonResponse(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function authHeaders(token = 'Bearer t1', org = 'org-1'): Headers {
  const headers = new Headers();
  headers.set('Authorization', token);
  headers.set('x-organization-id', org);
  return headers;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('api-cache', () => {
  beforeEach(async () => {
    vi.resetModules();
    cache = await import('@/lib/api-cache');
  });

  it('serves fresh reads from cache with an independent body per caller', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse('{"v":1}'));
    const key = cache.buildApiCacheKey('/api/v1/properties', authHeaders());

    const first = await cache.cachedFetch(key, fetcher);
    const second = await cache.cachedFetch(key, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await first.json()).toEqual({ v: 1 });
    expect(await second.json()).toEqual({ v: 1 });
  });

  it('serves stale data immediately and revalidates in the background', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('{"v":1}'))
      .mockResolvedValueOnce(jsonResponse('{"v":2}'));
    const key = cache.buildApiCacheKey('/api/v1/dashboard/summary', authHeaders());

    await cache.cachedFetch(key, fetcher);
    await wait(60); // TTL is 50ms

    const stale = await cache.cachedFetch(key, fetcher);
    expect(await stale.json()).toEqual({ v: 1 });
    expect(fetcher).toHaveBeenCalledTimes(2);

    await wait(20);
    const refreshed = await cache.cachedFetch(key, fetcher);
    expect(await refreshed.json()).toEqual({ v: 2 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent reads into one request', async () => {
    let resolveFetch!: (response: Response) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const key = cache.buildApiCacheKey('/api/v1/tenants', authHeaders());

    const first = cache.cachedFetch(key, fetcher);
    const second = cache.cachedFetch(key, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);

    resolveFetch(jsonResponse('{"ok":true}'));
    expect(await (await first).json()).toEqual({ ok: true });
    expect(await (await second).json()).toEqual({ ok: true });
  });

  it('invalidates on demand and keys by credential', async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse('[]'));
    const key = cache.buildApiCacheKey('/api/v1/properties', authHeaders());

    await cache.cachedFetch(key, fetcher);
    cache.clearApiCache();
    await cache.cachedFetch(key, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);

    const otherSession = cache.buildApiCacheKey(
      '/api/v1/properties',
      authHeaders('Bearer t2'),
    );
    expect(otherSession).not.toBe(key);
  });

  it('prevents an in-flight background revalidation from re-seeding stale data after clearApiCache', async () => {
    let resolveRevalidation!: (response: Response) => void;
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('{"v":1}'))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveRevalidation = resolve;
          }),
      )
      .mockResolvedValueOnce(jsonResponse('{"v":3}'));

    const key = cache.buildApiCacheKey('/api/v1/inventory/b1/products', authHeaders());

    await cache.cachedFetch(key, fetcher);
    await wait(60); // expire TTL so next read triggers background revalidation

    const stale = await cache.cachedFetch(key, fetcher);
    expect(await stale.json()).toEqual({ v: 1 });
    expect(fetcher).toHaveBeenCalledTimes(2);

    // Mutation finishes and clears cache before slow revalidation resolves
    cache.clearApiCache();
    resolveRevalidation(jsonResponse('{"v":"2-stale"}'));
    await wait(10);

    const afterMutation = await cache.cachedFetch(key, fetcher);
    expect(await afterMutation.json()).toEqual({ v: 3 });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('bypasses cache on explicit refresh and updates stored entry', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('{"v":1}'))
      .mockResolvedValueOnce(jsonResponse('{"v":2}'));
    const key = cache.buildApiCacheKey('/api/v1/inventory/b1/products', authHeaders());

    expect(await (await cache.cachedFetch(key, fetcher)).json()).toEqual({ v: 1 });

    const synced = await cache.cachedFetch(key, fetcher, { bypassCache: true });
    expect(await synced.json()).toEqual({ v: 2 });
    expect(fetcher).toHaveBeenCalledTimes(2);

    const cachedAfterSync = await cache.cachedFetch(key, fetcher);
    expect(await cachedAfterSync.json()).toEqual({ v: 2 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
