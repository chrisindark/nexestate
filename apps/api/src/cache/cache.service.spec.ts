import { describe, expect, it, vi } from 'vitest';
import { CACHE_NAMESPACES } from './cache.constants.js';
import { hashCacheKey, stableSerialize } from './cache-key.util.js';
import { CacheService } from './cache.service.js';
import { FakeRedisStore } from '../../test/support/cache-test-doubles.js';
import type { RedisCacheService } from './redis-cache.service.js';
import type { AppConfigService } from '../config/configuration.js';

function setup(options: { ready?: boolean; enabled?: boolean } = {}) {
  const redis = new FakeRedisStore();
  redis.ready = options.ready ?? true;
  redis.enabled = options.enabled ?? true;
  const config = {
    get: vi.fn(() => ({ keyPrefix: 'nexestate' })),
  } as unknown as AppConfigService;
  const cache = new CacheService(redis as unknown as RedisCacheService, config);
  return { cache, redis };
}

describe('CacheService.remember', () => {
  it('calls the loader when Redis is disabled or not ready', async () => {
    for (const options of [{ enabled: false }, { ready: false }]) {
      const { cache, redis } = setup(options);
      const loader = vi.fn(async () => ({ value: 1 }));

      await expect(
        cache.remember(
          {
            orgId: 'org-1',
            namespace: CACHE_NAMESPACES.PROPERTIES,
            key: 'all',
            ttlSeconds: 60,
          },
          loader,
        ),
      ).resolves.toEqual({ value: 1 });
      expect(loader).toHaveBeenCalledTimes(1);
      expect(redis.entryKeys()).toHaveLength(0);
    }
  });

  it('caches misses with the requested TTL and serves hits without calling the loader', async () => {
    const { cache, redis } = setup();
    const loader = vi.fn(async () => ({ total: 42 }));

    await expect(
      cache.remember(
        {
          orgId: 'org-1',
          namespace: CACHE_NAMESPACES.DASHBOARD,
          key: 'summary:all',
          ttlSeconds: 60,
        },
        loader,
      ),
    ).resolves.toEqual({ total: 42 });

    const [entryKey] = redis.entryKeys();
    expect(entryKey).toContain(
      'nexestate:v1:e0:dashboard:g0:oorg-1:v0:summary:all',
    );
    expect(redis.ttlOf(entryKey)).toBe(60);

    await expect(
      cache.remember(
        {
          orgId: 'org-1',
          namespace: CACHE_NAMESPACES.DASHBOARD,
          key: 'summary:all',
          ttlSeconds: 60,
        },
        loader,
      ),
    ).resolves.toEqual({ total: 42 });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('keeps entries isolated per organization', async () => {
    const { cache, redis } = setup();
    const loadOrg1 = vi.fn(async () => ({ org: 'org-1' }));
    const loadOrg2 = vi.fn(async () => ({ org: 'org-2' }));

    await expect(
      cache.remember(
        {
          orgId: 'org-1',
          namespace: CACHE_NAMESPACES.PROPERTIES,
          key: 'all',
          ttlSeconds: 60,
        },
        loadOrg1,
      ),
    ).resolves.toEqual({ org: 'org-1' });
    await expect(
      cache.remember(
        {
          orgId: 'org-2',
          namespace: CACHE_NAMESPACES.PROPERTIES,
          key: 'all',
          ttlSeconds: 60,
        },
        loadOrg2,
      ),
    ).resolves.toEqual({ org: 'org-2' });

    expect(loadOrg1).toHaveBeenCalledTimes(1);
    expect(loadOrg2).toHaveBeenCalledTimes(1);
    expect(redis.entryKeys()).toHaveLength(2);
  });

  it('invalidates an organization by bumping its version counter', async () => {
    const { cache, redis } = setup();
    const loader = vi
      .fn<() => Promise<{ value: number }>>()
      .mockResolvedValueOnce({ value: 1 })
      .mockResolvedValueOnce({ value: 2 });
    const options = {
      orgId: 'org-1',
      namespace: CACHE_NAMESPACES.PROPERTIES,
      key: 'all',
      ttlSeconds: 60,
    };

    await expect(cache.remember(options, loader)).resolves.toEqual({
      value: 1,
    });
    await expect(cache.remember(options, loader)).resolves.toEqual({
      value: 1,
    });
    expect(loader).toHaveBeenCalledTimes(1);

    await cache.invalidateOrg('org-1');
    expect(redis.entryKeys()[0]).toContain('v0:');
    await expect(cache.remember(options, loader)).resolves.toEqual({
      value: 2,
    });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(redis.entryKeys().some((key) => key.includes('v1:all'))).toBe(true);
  });

  it('invalidates a namespace globally for every organization', async () => {
    const { cache } = setup();
    const loader = vi.fn(async () => ({ enabled: true }));
    const options = {
      orgId: 'org-1',
      namespace: CACHE_NAMESPACES.FEATURE_FLAGS,
      key: 'resolved',
      ttlSeconds: 300,
    };

    await cache.remember(options, loader);
    await cache.remember(options, loader);
    expect(loader).toHaveBeenCalledTimes(1);

    await cache.invalidateGlobalNamespace(CACHE_NAMESPACES.FEATURE_FLAGS);
    await cache.remember(options, loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('reloads corrupted entries and does not cache loader errors', async () => {
    const { cache, redis } = setup();
    const loader = vi
      .fn<() => Promise<{ value: number }>>()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue({ value: 7 });
    const options = {
      orgId: 'org-1',
      namespace: CACHE_NAMESPACES.PROPERTIES,
      key: 'all',
      ttlSeconds: 60,
    };

    await expect(cache.remember(options, loader)).rejects.toThrow('db down');
    expect(redis.entryKeys()).toHaveLength(0);

    await expect(cache.remember(options, loader)).resolves.toEqual({
      value: 7,
    });
    redis.corruptEntry('{not json');
    await expect(cache.remember(options, loader)).resolves.toEqual({
      value: 7,
    });
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it('skips writes when shouldCache returns false', async () => {
    const { cache, redis } = setup();
    const loader = vi.fn(async () => ({ partial: true }));
    const options = {
      orgId: 'org-1',
      namespace: CACHE_NAMESPACES.DASHBOARD,
      key: 'overview:partial',
      ttlSeconds: 60,
      shouldCache: (value: { partial: boolean }) => !value.partial,
    };

    await cache.remember(options, loader);
    await cache.remember(options, loader);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(redis.entryKeys()).toHaveLength(0);
  });

  it('normalizes dates to ISO strings like HTTP JSON responses', async () => {
    const { cache } = setup();
    const loader = vi.fn(async () => ({
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    }));
    const options = {
      orgId: 'org-1',
      namespace: CACHE_NAMESPACES.PROPERTIES,
      key: 'by-id:prop-1',
      ttlSeconds: 60,
    };

    await cache.remember(options, loader);
    const cached = await cache.remember(options, loader);
    expect(cached).toEqual({ createdAt: '2026-12-01T00:00:00.000Z' });
  });

  it('falls back to the loader when version lookups fail', async () => {
    const { cache, redis } = setup();
    redis.failMget = true;
    const loader = vi.fn(async () => ({ value: 1 }));
    await expect(
      cache.remember(
        {
          orgId: 'org-1',
          namespace: CACHE_NAMESPACES.PROPERTIES,
          key: 'all',
          ttlSeconds: 60,
        },
        loader,
      ),
    ).resolves.toEqual({ value: 1 });
    expect(redis.entryKeys()).toHaveLength(0);
  });
});

describe('cache key helpers', () => {
  it('hashes structurally equal keys identically regardless of property order', () => {
    expect(hashCacheKey({ a: 1, b: [1, 2] })).toBe(
      hashCacheKey({ b: [1, 2], a: 1 }),
    );
    expect(hashCacheKey({ a: 1 })).not.toBe(hashCacheKey({ a: 2 }));
  });

  it('serializes dates and ignores undefined properties', () => {
    expect(
      stableSerialize({
        when: new Date('2026-01-01T00:00:00.000Z'),
        missing: undefined,
      }),
    ).toBe('{"when":"2026-01-01T00:00:00.000Z"}');
  });
});
