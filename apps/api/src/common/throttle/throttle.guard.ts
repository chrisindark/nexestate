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

export const SKIP_THROTTLE_KEY = 'skipThrottle';

/** Exempts a controller or route handler from global rate limiting. */
export const SkipThrottle = () => SetMetadata(SKIP_THROTTLE_KEY, true);

interface ThrottleBucket {
  count: number;
  expiresAt: number;
}

interface HttpRequestLike {
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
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

const MAX_BUCKETS = 10_000;

function extractClientIp(req: HttpRequestLike): string {
  if (typeof req.ip === 'string' && req.ip.length > 0) {
    return req.ip;
  }
  const forwarded = req.headers?.['x-forwarded-for'];
  const firstHop = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof firstHop === 'string' && firstHop.trim().length > 0) {
    return firstHop.split(',')[0].trim();
  }
  if (
    typeof req.socket?.remoteAddress === 'string' &&
    req.socket.remoteAddress.length > 0
  ) {
    return req.socket.remoteAddress;
  }
  return 'unknown';
}

/**
 * Pure-ESM in-memory fixed-window rate limiter guard.
 * Replaces `@nestjs/throttler` (CommonJS) which triggers `ERR_REQUIRE_ESM` on
 * Vercel when requiring ESM `@nestjs/common` v12.
 */
@Injectable()
export class ThrottlerGuard implements CanActivate, OnModuleDestroy {
  private readonly buckets = new Map<string, ThrottleBucket>();

  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfigService,
  ) {}

  onModuleDestroy(): void {
    this.buckets.clear();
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
    const clientIp = extractClientIp(req);
    const key = `${context.getClass().name}:${context.getHandler().name}:${clientIp}`;

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.expiresAt <= now) {
      this.evictExpiredIfNeeded(now);
      bucket = { count: 0, expiresAt: now + throttle.ttlMs };
      this.buckets.set(key, bucket);
    }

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

  private evictExpiredIfNeeded(now: number): void {
    if (this.buckets.size < MAX_BUCKETS) {
      return;
    }
    for (const [entryKey, entry] of this.buckets) {
      if (entry.expiresAt <= now) {
        this.buckets.delete(entryKey);
      }
    }
    // If still full under sustained unique-IP load, evict the oldest entry.
    if (this.buckets.size >= MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }
}
