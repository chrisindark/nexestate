import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import {
  AppConfigService,
  type AppConfiguration,
} from '../config/configuration.js';

export type RedisCacheStatus = 'disabled' | 'connecting' | 'ready' | 'degraded';

export interface RedisCacheHealth {
  enabled: boolean;
  status: RedisCacheStatus;
  reachable: boolean | null;
  keyPrefix: string;
  lastError: string | null;
  lastErrorAt: string | null;
}

const DEFAULT_SETTINGS: AppConfiguration['cache'] = {
  enabled: false,
  url: '',
  keyPrefix: 'nexestate',
  defaultTtlSeconds: 60,
  connectTimeoutMs: 1500,
  commandTimeoutMs: 200,
};

@Injectable()
export class RedisCacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private client: Redis | null = null;
  private settings: AppConfiguration['cache'] = DEFAULT_SETTINGS;
  private status: RedisCacheStatus = 'disabled';
  private needsEpochBump = false;
  private lastError: string | null = null;
  private lastErrorAt: string | null = null;
  private lastLogAt = 0;

  constructor(private readonly config: AppConfigService) {}

  onModuleInit(): void {
    this.settings =
      this.config.get('cache', { infer: true }) ?? DEFAULT_SETTINGS;

    if (!this.settings.enabled || !this.settings.url) {
      this.status = 'disabled';
      this.logger.log(
        'Redis cache disabled; reads are served from PostgreSQL only.',
      );
      return;
    }

    this.status = 'connecting';
    const client = new Redis(this.settings.url, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: this.settings.connectTimeoutMs,
      commandTimeout: this.settings.commandTimeoutMs,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 250, 5000),
    });
    this.client = client;

    client.on('ready', () => {
      void this.handleReady();
    });
    client.on('error', (error) => {
      this.markDegraded('connection_error', error);
    });
    client.on('close', () => {
      if (this.status === 'ready') {
        this.markDegraded('connection_closed');
      }
    });

    client.connect().catch((error: unknown) => {
      this.markDegraded('connect_failed', error);
    });
  }

  async onModuleDestroy(): Promise<void> {
    const client = this.client;
    this.client = null;
    this.status = 'disabled';
    if (!client) return;
    try {
      if (client.status === 'ready') {
        await client.quit();
      } else {
        client.disconnect();
      }
    } catch {
      client.disconnect();
    }
  }

  isEnabled(): boolean {
    return this.settings.enabled && this.client !== null;
  }

  isReady(): boolean {
    return this.client !== null && this.client.status === 'ready';
  }

  async getHealth(): Promise<RedisCacheHealth> {
    const reachable = this.client ? await this.ping() : null;
    return {
      enabled: this.isEnabled(),
      status: this.status,
      reachable,
      keyPrefix: this.settings.keyPrefix,
      lastError: this.lastError,
      lastErrorAt: this.lastErrorAt,
    };
  }

  async ping(): Promise<boolean | null> {
    const client = this.client;
    if (!client) return null;
    if (client.status !== 'ready') return false;
    try {
      return (await client.ping()) === 'PONG';
    } catch (error) {
      this.markDegraded('ping_failed', error);
      return false;
    }
  }

  async get(key: string): Promise<string | null> {
    const client = this.readyClient();
    if (!client) return null;
    try {
      return await client.get(key);
    } catch (error) {
      this.markDegraded('get_failed', error);
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    const client = this.readyClient();
    if (!client) return false;
    try {
      const ttl =
        ttlSeconds > 0
          ? Math.floor(ttlSeconds)
          : this.settings.defaultTtlSeconds;
      await client.set(key, value, 'EX', ttl);
      return true;
    } catch (error) {
      this.markDegraded('set_failed', error);
      return false;
    }
  }

  async del(key: string): Promise<boolean> {
    const client = this.readyClient();
    if (!client) return false;
    try {
      await client.del(key);
      return true;
    } catch (error) {
      this.markDegraded('del_failed', error);
      return false;
    }
  }

  async mget(keys: string[]): Promise<Array<string | null> | null> {
    const client = this.readyClient();
    if (!client) return null;
    try {
      return await client.mget(keys);
    } catch (error) {
      this.markDegraded('mget_failed', error);
      return null;
    }
  }

  async incr(key: string): Promise<number | null> {
    const client = this.client;
    if (!client) return null;
    if (client.status !== 'ready') {
      this.markDegraded('not_ready');
      return null;
    }
    try {
      return await client.incr(key);
    } catch (error) {
      this.markDegraded('incr_failed', error);
      return null;
    }
  }

  private readyClient(): Redis | null {
    if (!this.client || this.client.status !== 'ready') return null;
    return this.client;
  }

  private async handleReady(): Promise<void> {
    const wasReady = this.status === 'ready';
    this.status = 'ready';
    if (!this.needsEpochBump) {
      if (!wasReady) {
        this.logger.log(
          `Redis cache connected (prefix=${this.settings.keyPrefix}).`,
        );
      }
      return;
    }

    this.needsEpochBump = false;
    const client = this.client;
    if (!client) return;
    try {
      await client.incr(`${this.settings.keyPrefix}:v1:epoch`);
      this.logger.log(
        'Redis cache recovered; bumped cache epoch to discard entries invalidated during the outage.',
      );
    } catch (error) {
      this.needsEpochBump = true;
      this.markDegraded('epoch_bump_failed', error);
    }
  }

  private markDegraded(reason: string, error?: unknown): void {
    if (this.status === 'disabled') return;
    this.needsEpochBump = true;
    this.status = 'degraded';
    const detail =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : null;
    this.lastError = detail ? `${reason}: ${detail}` : reason;
    this.lastErrorAt = new Date().toISOString();
    const now = Date.now();
    if (now - this.lastLogAt >= 30_000) {
      this.lastLogAt = now;
      this.logger.warn(
        `Redis cache degraded (${this.lastError}); falling back to PostgreSQL.`,
      );
    }
  }
}
