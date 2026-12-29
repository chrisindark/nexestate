import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AppConfigService,
  AppConfiguration,
} from '../config/configuration.js';
import { RedisCacheService } from './redis-cache.service.js';

const mocks = vi.hoisted(() => {
  const instances: any[] = [];
  class MockRedis {
    static instances = instances;
    static failConnect = false;
    status = 'wait';
    private handlers = new Map<string, Array<(...args: any[]) => void>>();

    connect = vi.fn(async () => {
      if (MockRedis.failConnect) {
        throw new Error('ECONNREFUSED');
      }
      this.status = 'ready';
      this.emit('ready');
    });
    on = vi.fn((event: string, handler: (...args: any[]) => void) => {
      const list = this.handlers.get(event) ?? [];
      list.push(handler);
      this.handlers.set(event, list);
      return this;
    });
    ping = vi.fn(async () => 'PONG');
    get = vi.fn(async () => null as string | null);
    set = vi.fn(async () => 'OK');
    del = vi.fn(async () => 1);
    mget = vi.fn(async () => [null, null, null] as Array<string | null>);
    incr = vi.fn(async () => 1);
    quit = vi.fn(async () => 'OK');
    disconnect = vi.fn();

    constructor(
      public readonly url: string,
      public readonly options: Record<string, unknown>,
    ) {
      instances.push(this);
    }

    emit(event: string, ...args: any[]): void {
      for (const handler of this.handlers.get(event) ?? []) handler(...args);
    }
  }
  return { instances, MockRedis };
});

vi.mock('ioredis', () => ({ Redis: mocks.MockRedis }));

function cacheConfig(
  overrides: Partial<AppConfiguration['cache']> = {},
): AppConfiguration['cache'] {
  return {
    enabled: true,
    url: 'redis://localhost:6379/0',
    keyPrefix: 'nexestate',
    defaultTtlSeconds: 60,
    connectTimeoutMs: 1500,
    commandTimeoutMs: 200,
    ...overrides,
  };
}

function makeConfig(overrides: Partial<AppConfiguration['cache']> = {}) {
  const cache = cacheConfig(overrides);
  return {
    get: vi.fn((key: string) => (key === 'cache' ? cache : undefined)),
  } as unknown as AppConfigService;
}

function setup(overrides: Partial<AppConfiguration['cache']> = {}) {
  mocks.instances.length = 0;
  const service = new RedisCacheService(makeConfig(overrides));
  service.onModuleInit();
  const client = mocks.instances[0];
  return { service, client };
}

describe('RedisCacheService disabled mode', () => {
  it('does nothing when REDIS_URL is unset and reports disabled health', async () => {
    const { service, client } = setup({ enabled: false, url: '' });

    expect(client).toBeUndefined();
    expect(service.isEnabled()).toBe(false);
    expect(service.isReady()).toBe(false);
    await expect(service.get('key')).resolves.toBeNull();
    await expect(service.set('key', 'value', 60)).resolves.toBe(false);
    await expect(service.del('key')).resolves.toBe(false);
    await expect(service.mget(['a'])).resolves.toBeNull();
    await expect(service.incr('key')).resolves.toBeNull();
    await expect(service.ping()).resolves.toBeNull();
    await expect(service.getHealth()).resolves.toMatchObject({
      enabled: false,
      status: 'disabled',
      reachable: null,
    });
  });

  it('stays disabled when REDIS_ENABLED=false even though a URL is set', () => {
    const { service, client } = setup({ enabled: false });
    expect(client).toBeUndefined();
    expect(service.isEnabled()).toBe(false);
  });
});

describe('RedisCacheService enabled mode', () => {
  beforeEach(() => {
    mocks.instances.length = 0;
  });

  it('connects lazily with fail-open options and reports ready', async () => {
    const { service, client } = setup();

    expect(client.url).toBe('redis://localhost:6379/0');
    expect(client.options).toMatchObject({
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      commandTimeout: 200,
      enableReadyCheck: true,
    });
    expect(service.isEnabled()).toBe(true);
    expect(service.isReady()).toBe(true);
    await expect(service.getHealth()).resolves.toMatchObject({
      enabled: true,
      status: 'ready',
      reachable: true,
    });
  });

  it('round-trips values with the requested TTL', async () => {
    const { service, client } = setup();
    client.get.mockResolvedValue('cached-body');

    await expect(service.set('entry', 'cached-body', 300)).resolves.toBe(true);
    expect(client.set).toHaveBeenCalledWith('entry', 'cached-body', 'EX', 300);

    await expect(service.get('entry')).resolves.toBe('cached-body');
  });

  it('falls back to the default TTL when none is supplied', async () => {
    const { service, client } = setup({ defaultTtlSeconds: 120 });
    await service.set('entry', 'value', 0);
    expect(client.set).toHaveBeenCalledWith('entry', 'value', 'EX', 120);
  });

  it('swallows command failures, marks degraded, and bumps epoch on recovery', async () => {
    const { service, client } = setup();
    client.get.mockRejectedValue(new Error('boom'));
    client.incr.mockClear();

    await expect(service.get('entry')).resolves.toBeNull();
    expect((await service.getHealth()).status).toBe('degraded');
    expect(service.isReady()).toBe(true);

    client.emit('ready');
    await Promise.resolve();

    expect(client.incr).toHaveBeenCalledWith('nexestate:v1:epoch');
    expect((await service.getHealth()).status).toBe('ready');
  });

  it('skips reads when not ready and marks degraded on invalidation attempts', async () => {
    const { service, client } = setup();
    client.status = 'reconnecting';
    client.incr.mockClear();

    await expect(service.get('entry')).resolves.toBeNull();
    expect(client.get).not.toHaveBeenCalled();

    await expect(
      service.incr('nexestate:v1:org:org-1:ver'),
    ).resolves.toBeNull();
    expect(client.incr).not.toHaveBeenCalled();
    expect((await service.getHealth()).status).toBe('degraded');

    client.status = 'ready';
    client.incr.mockResolvedValue(1);
    client.emit('ready');
    await Promise.resolve();
    expect(client.incr).toHaveBeenCalledWith('nexestate:v1:epoch');
  });

  it('ping returns false when disconnected', async () => {
    const { service, client } = setup();
    client.status = 'reconnecting';
    await expect(service.ping()).resolves.toBe(false);
  });

  it('quits the client on shutdown when ready', async () => {
    const { service, client } = setup();
    await service.onModuleDestroy();
    expect(client.quit).toHaveBeenCalledTimes(1);
    expect(service.isEnabled()).toBe(false);
  });

  it('stays fail-open when the initial connection is refused', async () => {
    mocks.instances.length = 0;
    mocks.MockRedis.failConnect = true;
    try {
      const service = new RedisCacheService(makeConfig());
      service.onModuleInit();
      const client = mocks.instances[0];
      client.emit('error', new Error('ECONNREFUSED'));
      await Promise.resolve();

      expect(service.isReady()).toBe(false);
      await expect(service.get('entry')).resolves.toBeNull();
      await expect(service.set('entry', 'value', 60)).resolves.toBe(false);
      await expect(service.mget(['a'])).resolves.toBeNull();
      expect((await service.getHealth()).status).toBe('degraded');
    } finally {
      mocks.MockRedis.failConnect = false;
    }
  });

  it('disconnects without quitting when not ready', async () => {
    const { service, client } = setup();
    client.status = 'reconnecting';
    await service.onModuleDestroy();
    expect(client.disconnect).toHaveBeenCalledTimes(1);
  });
});
