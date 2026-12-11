import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../config/configuration.js';
import {
  MAX_THROTTLE_BUCKETS,
  SKIP_THROTTLE_KEY,
  ThrottlerGuard,
} from './throttle.guard.js';

function createContext(
  ip: string,
  handlerName = 'handle',
  headers: Record<string, string> = {},
) {
  const responseHeaders: Record<string, number | string> = {};
  const handler = { name: handlerName };
  class TestController {}

  const ctx = {
    getHandler: () => handler,
    getClass: () => TestController,
    switchToHttp: () => ({
      getRequest: () => ({ ip, headers }),
      getResponse: () => ({
        setHeader: (name: string, value: number | string) => {
          responseHeaders[name] = value;
        },
      }),
    }),
  } as unknown as ExecutionContext;

  return { ctx, responseHeaders };
}

function createGuard(opts: {
  enabled?: boolean;
  ttlMs?: number;
  limit?: number;
  skip?: boolean;
}) {
  const reflector = {
    getAllAndOverride: vi.fn((key: string) =>
      key === SKIP_THROTTLE_KEY ? (opts.skip ?? false) : undefined,
    ),
  } as unknown as Reflector;

  const config = {
    get: vi.fn(() => ({
      enabled: opts.enabled ?? true,
      ttlMs: opts.ttlMs ?? 60_000,
      limit: opts.limit ?? 2,
    })),
  } as unknown as AppConfigService;

  return new ThrottlerGuard(reflector, config);
}

describe('ThrottlerGuard', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows requests within limit, sets rate limit headers, and returns 429 once exceeded', () => {
    const guard = createGuard({ limit: 2, ttlMs: 60_000 });
    const first = createContext('203.0.113.10');
    const second = createContext('203.0.113.10');
    const third = createContext('203.0.113.10');

    expect(guard.canActivate(first.ctx)).toBe(true);
    expect(first.responseHeaders['X-RateLimit-Limit']).toBe(2);
    expect(first.responseHeaders['X-RateLimit-Remaining']).toBe(1);

    expect(guard.canActivate(second.ctx)).toBe(true);
    expect(second.responseHeaders['X-RateLimit-Remaining']).toBe(0);

    expect(() => guard.canActivate(third.ctx)).toThrowError(HttpException);
    try {
      guard.canActivate(createContext('203.0.113.10').ctx);
    } catch (err) {
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    expect(third.responseHeaders['Retry-After']).toBeGreaterThanOrEqual(1);
  });

  it('resets the counter once the ttl window expires', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T00:00:00.000Z'));

    const guard = createGuard({ limit: 1, ttlMs: 1000 });
    expect(guard.canActivate(createContext('203.0.113.11').ctx)).toBe(true);
    expect(() => guard.canActivate(createContext('203.0.113.11').ctx)).toThrow(
      HttpException,
    );

    vi.advanceTimersByTime(1001);
    expect(guard.canActivate(createContext('203.0.113.11').ctx)).toBe(true);
  });

  it('bypasses rate limiting when disabled or marked with @SkipThrottle', () => {
    const disabledGuard = createGuard({ enabled: false, limit: 1 });
    expect(disabledGuard.canActivate(createContext('203.0.113.12').ctx)).toBe(
      true,
    );
    expect(disabledGuard.canActivate(createContext('203.0.113.12').ctx)).toBe(
      true,
    );

    const skippedGuard = createGuard({ skip: true, limit: 1 });
    expect(skippedGuard.canActivate(createContext('203.0.113.12').ctx)).toBe(
      true,
    );
    expect(skippedGuard.canActivate(createContext('203.0.113.12').ctx)).toBe(
      true,
    );
  });

  it('isolates rate limit buckets across client IPs', () => {
    const guard = createGuard({ limit: 1 });
    expect(guard.canActivate(createContext('203.0.113.1').ctx)).toBe(true);
    expect(guard.canActivate(createContext('203.0.113.2').ctx)).toBe(true);
  });

  it('ignores client-supplied forwarding headers when req.ip is known', () => {
    const guard = createGuard({ limit: 1 });
    expect(
      guard.canActivate(
        createContext('203.0.113.20', 'handle', {
          'x-forwarded-for': '198.51.100.1',
        }).ctx,
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        createContext('203.0.113.20', 'handle', {
          'x-forwarded-for': '198.51.100.2',
        }).ctx,
      ),
    ).toThrow(HttpException);
  });

  it('shares the rate limit across addresses inside one IPv6 /64', () => {
    const guard = createGuard({ limit: 1 });
    expect(guard.canActivate(createContext('2001:db8:1:2:aaaa::1').ctx)).toBe(
      true,
    );
    expect(() =>
      guard.canActivate(createContext('2001:db8:1:2:bbbb::2').ctx),
    ).toThrow(HttpException);
    expect(guard.canActivate(createContext('2001:db8:1:3::1').ctx)).toBe(true);
  });

  it('does not evict live buckets to make room for new keys', () => {
    const guard = createGuard({ limit: 1, ttlMs: 60_000 });
    expect(guard.canActivate(createContext('203.0.113.50').ctx)).toBe(true);

    fillBucketMap(guard);

    expect(() => guard.canActivate(createContext('203.0.113.50').ctx)).toThrow(
      HttpException,
    );
  });

  it('fails closed for untracked clients once the bucket map is full', () => {
    const guard = createGuard({ limit: 2, ttlMs: 60_000 });
    fillBucketMap(guard);

    expect(guard.canActivate(createContext('192.0.2.1').ctx)).toBe(true);
    expect(guard.canActivate(createContext('192.0.2.2').ctx)).toBe(true);
    expect(() => guard.canActivate(createContext('192.0.2.3').ctx)).toThrow(
      HttpException,
    );
  });

  it('reclaims expired buckets instead of failing closed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T00:00:00.000Z'));

    const guard = createGuard({ limit: 1, ttlMs: 1000 });
    fillBucketMap(guard);

    vi.advanceTimersByTime(1001);
    expect(guard.canActivate(createContext('192.0.2.9').ctx)).toBe(true);
  });
});

function fillBucketMap(guard: ThrottlerGuard): void {
  for (let i = 0; i < MAX_THROTTLE_BUCKETS; i += 1) {
    const ip = `10.${(i >> 16) & 0xff}.${(i >> 8) & 0xff}.${i & 0xff}`;
    try {
      guard.canActivate(createContext(ip).ctx);
    } catch {
      // The overflow budget rejects some of these once the map is full.
    }
  }
}
