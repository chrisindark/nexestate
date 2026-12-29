import { Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../config/configuration.js';
import type { CacheNamespace } from './cache.constants.js';
import { RedisCacheService } from './redis-cache.service.js';

export interface CacheRememberOptions<T = unknown> {
  orgId: string;
  namespace: CacheNamespace;
  key?: string;
  ttlSeconds: number;
  shouldCache?: (value: T) => boolean;
}

interface CacheVersions {
  epoch: number;
  namespace: number;
  org: number;
}

function parseVersion(raw: string | null | undefined): number {
  const parsed = Number.parseInt(raw ?? '0', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly keyPrefix: string;

  constructor(
    private readonly redis: RedisCacheService,
    config: AppConfigService,
  ) {
    this.keyPrefix =
      config.get('cache', { infer: true })?.keyPrefix || 'nexestate';
  }

  async remember<T>(
    options: CacheRememberOptions<T>,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.redis.isReady()) {
      return loader();
    }

    const suffix = options.key ?? 'default';
    let entryKey: string | null = null;

    try {
      const versions = await this.readVersions(
        options.namespace,
        options.orgId,
      );
      if (!versions) return loader();

      entryKey = this.buildEntryKey(
        options.namespace,
        options.orgId,
        suffix,
        versions,
      );
      const cached = await this.redis.get(entryKey);
      if (cached !== null) {
        try {
          return JSON.parse(cached) as T;
        } catch {
          await this.redis.del(entryKey);
        }
      }
    } catch (error) {
      this.logger.warn(
        `Cache read failed for ${options.namespace}; using PostgreSQL: ${describeError(error)}`,
      );
      return loader();
    }

    const value = await loader();

    let cacheable = true;
    if (options.shouldCache) {
      try {
        cacheable = options.shouldCache(value);
      } catch {
        cacheable = true;
      }
    }
    if (!cacheable || !entryKey) {
      return value;
    }

    try {
      const serialized = JSON.stringify(value);
      if (serialized !== undefined) {
        await this.redis.set(entryKey, serialized, options.ttlSeconds);
      }
    } catch (error) {
      this.logger.warn(
        `Cache write failed for ${options.namespace}; response returned uncached: ${describeError(error)}`,
      );
    }

    return value;
  }

  async invalidateOrg(orgId: string): Promise<void> {
    if (!this.redis.isEnabled()) return;
    await this.redis.incr(this.orgVersionKey(orgId));
  }

  async invalidateGlobalNamespace(namespace: CacheNamespace): Promise<void> {
    if (!this.redis.isEnabled()) return;
    await this.redis.incr(this.namespaceVersionKey(namespace));
  }

  private async readVersions(
    namespace: CacheNamespace,
    orgId: string,
  ): Promise<CacheVersions | null> {
    const values = await this.redis.mget([
      this.epochKey(),
      this.namespaceVersionKey(namespace),
      this.orgVersionKey(orgId),
    ]);
    if (!values) return null;
    return {
      epoch: parseVersion(values[0]),
      namespace: parseVersion(values[1]),
      org: parseVersion(values[2]),
    };
  }

  private buildEntryKey(
    namespace: CacheNamespace,
    orgId: string,
    suffix: string,
    versions: CacheVersions,
  ): string {
    return (
      `${this.keyPrefix}:v1:e${versions.epoch}:${namespace}` +
      `:g${versions.namespace}:o${orgId}:v${versions.org}:${suffix}`
    );
  }

  private epochKey(): string {
    return `${this.keyPrefix}:v1:epoch`;
  }

  private namespaceVersionKey(namespace: CacheNamespace): string {
    return `${this.keyPrefix}:v1:ns:${namespace}:gver`;
  }

  private orgVersionKey(orgId: string): string {
    return `${this.keyPrefix}:v1:org:${orgId}:ver`;
  }
}
