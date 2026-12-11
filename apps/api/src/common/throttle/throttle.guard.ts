import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleDestroy,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppConfigService } from '../../config/configuration.js';
import { normalizeClientIp, resolveClientIp } from '../client-ip.js';

export const SKIP_THROTTLE_KEY = 'skipThrottle';

/** Exempts a controller or route handler from global rate limiting. */
export const SkipThrottle = () => SetMetadata(SKIP_THROTTLE_KEY, true);

interface ThrottleBucket {
  count: number;
  expiresAt: number;
}

interface HttpRequestLike {
  ip?: string;
  socket?: { remoteAddress?: string };
}

interface HttpResponseLike {
  header?: (name: string, value: number | string) => unknown;
  setHeader?: (name: string, value: number | string) => void;
}

function setResponseHeader(
  res: HttpResponseLike,
  name: string,
  value: number | string,
): void {
  if (typeof res.header === 'function') {
    res.header(name, value);
    return;
  }
  res.setHeader?.(name, value);
}

export const MAX_THROTTLE_BUCKETS = 10_000;

/**
 * Pure-ESM in-memory fixed-window rate limiter guard.
 * Replaces `@nestjs/throttler` (CommonJS) which triggers `ERR_REQUIRE_ESM` on
 * Vercel when requiring ESM `@nestjs/common` v12.
 *
 * Buckets live in this process, so on a multi-instance or serverless
 * deployment each instance enforces its own window. Treat this as a
 * best-effort floor alongside edge/WAF limits, not a global quota.
 */
@Injectable()
export class ThrottlerGuard implements CanActivate, OnModuleDestroy {
  private readonly buckets = new Map<string, ThrottleBucket>();
  private overflowBucket: ThrottleBucket | null = null;

  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfigService,
  ) {}

  onModuleDestroy(): void {
    this.buckets.clear();
    this.overflowBucket = null;
  }

  canActivate(context: ExecutionContext): boolean {
    const throttle = this.config.get('throttle', { infer: true });
    if (!throttle.enabled) {
      return true;
    }

    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_THROTTLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<HttpRequestLike>();
    const res = http.getResponse<HttpResponseLike>();

    const now = Date.now();
    const clientIp = normalizeClientIp(resolveClientIp(req));
    const key = `${context.getClass().name}:${context.getHandler().name}:${clientIp}`;

    const bucket = this.acquireBucket(key, now, throttle.ttlMs);
    bucket.count += 1;
    const resetSeconds = Math.max(
      1,
      Math.ceil((bucket.expiresAt - now) / 1000),
    );
    const remaining = Math.max(0, throttle.limit - bucket.count);

    setResponseHeader(res, 'X-RateLimit-Limit', throttle.limit);
    setResponseHeader(res, 'X-RateLimit-Remaining', remaining);
    setResponseHeader(res, 'X-RateLimit-Reset', resetSeconds);

    if (bucket.count > throttle.limit) {
      setResponseHeader(res, 'Retry-After', resetSeconds);
      throw new HttpException(
        'ThrottlerException: Too Many Requests',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  private acquireBucket(
    key: string,
    now: number,
    ttlMs: number,
  ): ThrottleBucket {
    const existing = this.buckets.get(key);
    if (existing) {
      if (existing.expiresAt <= now) {
        existing.count = 0;
        existing.expiresAt = now + ttlMs;
      }
      return existing;
    }

    if (this.buckets.size >= MAX_THROTTLE_BUCKETS) {
      this.evictExpired(now);
    }

    if (this.buckets.size < MAX_THROTTLE_BUCKETS) {
      const bucket: ThrottleBucket = { count: 0, expiresAt: now + ttlMs };
      this.buckets.set(key, bucket);
      return bucket;
    }

    // Fail closed for untracked clients instead of evicting a live bucket.
    // Eviction would let a flood of new keys reset an attacker's counter and
    // bypass the limit entirely.
    if (!this.overflowBucket || this.overflowBucket.expiresAt <= now) {
      this.overflowBucket = { count: 0, expiresAt: now + ttlMs };
    }
    return this.overflowBucket;
  }

  private evictExpired(now: number): void {
    for (const [entryKey, entry] of this.buckets) {
      if (entry.expiresAt <= now) {
        this.buckets.delete(entryKey);
      }
    }
  }
}
