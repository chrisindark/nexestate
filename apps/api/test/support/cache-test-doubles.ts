import { vi } from 'vitest';
import { CacheService } from '../../src/cache/cache.service.js';
import type { RedisCacheService } from '../../src/cache/redis-cache.service.js';
import type { AppConfigService } from '../../src/config/configuration.js';

export class FakeRedisStore {
  private readonly values = new Map<string, string>();
  private readonly ttls = new Map<string, number>();
  enabled = true;
  ready = true;
  failMget = false;

  isEnabled(): boolean {
    return this.enabled;
  }

  isReady(): boolean {
    return this.enabled && this.ready;
  }

  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    this.values.set(key, value);
    this.ttls.set(key, ttlSeconds);
    return true;
  }

  async del(key: string): Promise<boolean> {
    this.ttls.delete(key);
    return this.values.delete(key);
  }

  async mget(keys: string[]): Promise<Array<string | null> | null> {
    if (this.failMget) return null;
    return keys.map((key) => this.values.get(key) ?? null);
  }

  async incr(key: string): Promise<number> {
    const current = Number.parseInt(this.values.get(key) ?? '0', 10) || 0;
    const next = current + 1;
    this.values.set(key, String(next));
    return next;
  }

  ttlOf(key: string): number | undefined {
    return this.ttls.get(key);
  }

  entryKeys(): string[] {
    return [...this.values.keys()].filter(
      (key) =>
        !key.endsWith(':ver') &&
        !key.endsWith(':gver') &&
        !key.endsWith(':epoch'),
    );
  }

  corruptEntry(value: string): void {
    const [key] = this.entryKeys();
    if (key) this.values.set(key, value);
  }
}

export function makeCacheHarness(options: { keyPrefix?: string } = {}) {
  const redis = new FakeRedisStore();
  const keyPrefix = options.keyPrefix ?? 'nexestate';
  const config = {
    get: vi.fn(() => ({ keyPrefix })),
  } as unknown as AppConfigService;
  const cache = new CacheService(redis as unknown as RedisCacheService, config);
  return { cache, redis };
}
