import { createHash, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseAuthService } from '../auth/supabase-auth.service.js';
import { AppConfigService } from '../config/configuration.js';
import { PlatformAccessService } from '../platform-access/platform-access.service.js';

interface InternalRequest {
  headers: Record<string, string | string[] | undefined>;
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const raw = headers[name.toLowerCase()];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractBearer(
  headers: Record<string, string | string[] | undefined>,
): string | undefined {
  const raw = readHeader(headers, 'authorization');
  if (!raw) return undefined;
  const spaceIdx = raw.indexOf(' ');
  if (spaceIdx <= 0) return undefined;
  const scheme = raw.slice(0, spaceIdx).toLowerCase();
  const token = raw.slice(spaceIdx + 1).trim();
  return scheme === 'bearer' && token ? token : undefined;
}

function constantTimeMatch(expected: string, actual: string): boolean {
  const digestExpected = createHash('sha256').update(expected, 'utf8').digest();
  const digestActual = createHash('sha256').update(actual, 'utf8').digest();
  return timingSafeEqual(digestExpected, digestActual);
}

/**
 * Authorizes internal job triggers via either:
 *   1. `CRON_SECRET` matched in constant time against `x-cron-secret` or
 *      `Authorization: Bearer <secret>` (works for Vercel Cron + launchd/curl).
 *   2. A verified Supabase JWT belonging to an allowlisted platform admin.
 */
@Injectable()
export class InternalJobGuard implements CanActivate {
  constructor(
    private readonly config: AppConfigService,
    private readonly authService: SupabaseAuthService,
    private readonly platformAccess: PlatformAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<InternalRequest>();
    const cronSecret = this.config.get('jobs.cronSecret', { infer: true });

    const headerSecret = readHeader(request.headers, 'x-cron-secret');
    const bearer = extractBearer(request.headers);

    if (cronSecret) {
      if (headerSecret && constantTimeMatch(cronSecret, headerSecret)) {
        return true;
      }
      if (bearer && constantTimeMatch(cronSecret, bearer)) {
        return true;
      }
    }

    if (
      bearer &&
      bearer.split('.').length === 3 &&
      this.authService.isEnabled()
    ) {
      const user = await this.authService.verifyToken(bearer);
      if (await this.platformAccess.isPlatformAdmin(user)) {
        return true;
      }
      throw new ForbiddenException('Platform administrator access required.');
    }

    throw new UnauthorizedException(
      'Valid CRON_SECRET or platform administrator token is required.',
    );
  }
}
