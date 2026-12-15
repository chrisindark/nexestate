import { Injectable, Logger } from '@nestjs/common';
import { buildSupabaseAdminHeaders } from '../common/supabase-admin.util.js';
import { AppConfigService } from '../config/configuration.js';

interface AdminUserResponse {
  id?: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
}

interface CacheEntry {
  verified: boolean;
  expiresAt: number;
}

const VERIFIED_TTL_MS = 5 * 60 * 1000;
const UNVERIFIED_TTL_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const REQUEST_TIMEOUT_MS = 5000;

/**
 * A platform-admin allowlist entry that matches only an email address is not
 * proof of ownership: the JWT `email` claim can belong to an unconfirmed
 * Supabase account if the project allows it. In production this service checks
 * the Admin API for the user matching `sub` and requires the *current* address
 * to be confirmed before the email grant is honored.
 *
 * Results are cached per user/email pair. Failures are cached briefly so a
 * flaky Admin API cannot turn every request into an outbound call, and always
 * resolve to "not an admin" (fail closed).
 */
@Injectable()
export class PlatformAdminVerifier {
  private readonly logger = new Logger(PlatformAdminVerifier.name);
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly config: AppConfigService) {}

  async isConfirmedEmail(userId: string, email: string): Promise<boolean> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!userId || !normalizedEmail) return false;

    const cacheKey = `${userId}:${normalizedEmail}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.verified;
    }

    const isProduction = this.config.get('app.isProduction', { infer: true });
    const auth = this.config.get('auth', { infer: true });

    if (!auth.supabaseUrl || !auth.secretKey) {
      // Local development cannot call the Admin API. Production must configure
      // the secret key (enforced at boot) and fails closed here regardless.
      const verified = !isProduction;
      this.remember(cacheKey, verified, UNVERIFIED_TTL_MS);
      if (!verified) {
        this.logger.error(
          'Cannot verify a platform-admin email: SUPABASE_URL or SUPABASE_SECRET_KEY is missing.',
        );
      }
      return verified;
    }

    let verified = false;
    try {
      const response = await fetch(
        `${auth.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
        {
          headers: buildSupabaseAdminHeaders(auth.secretKey),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );

      if (!response.ok) {
        this.logger.warn(
          `Platform-admin email verification failed for user ${userId}: HTTP ${response.status}.`,
        );
      } else {
        const body = (await response.json()) as AdminUserResponse;
        verified =
          typeof body.email === 'string' &&
          body.email.trim().toLowerCase() === normalizedEmail &&
          Boolean(body.email_confirmed_at ?? body.confirmed_at);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Platform-admin email verification request failed for user ${userId}: ${message}`,
      );
    }

    this.remember(
      cacheKey,
      verified,
      verified ? VERIFIED_TTL_MS : UNVERIFIED_TTL_MS,
    );
    return verified;
  }

  private remember(key: string, verified: boolean, ttlMs: number): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      this.evictOldest();
    }
    this.cache.set(key, { verified, expiresAt: Date.now() + ttlMs });
  }

  private evictOldest(): void {
    const oldestKey = this.cache.keys().next().value;
    if (oldestKey !== undefined) {
      this.cache.delete(oldestKey);
    }
  }
}
