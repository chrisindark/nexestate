import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { AuthenticatedUser } from './auth.types.js';

interface SupabaseJwtPayload extends JWTPayload {
  email?: string;
  role?: string;
  user_metadata?: {
    full_name?: string;
    name?: string;
    organization_id?: string;
    tenant_id?: string;
    email?: string;
  };
  app_metadata?: {
    organization_id?: string;
    tenant_id?: string;
  };
}

@Injectable()
export class SupabaseAuthService {
  private readonly logger = new Logger(SupabaseAuthService.name);
  private jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

  resolveJwksUrl(): string {
    const explicit = process.env.SUPABASE_JWKS_URL?.trim();
    if (explicit) {
      return explicit;
    }
    const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
    if (supabaseUrl) {
      return `${supabaseUrl}/auth/v1/.well-known/jwks.json`;
    }
    return '';
  }

  isEnabled(): boolean {
    const flag = process.env.SUPABASE_AUTH_ENABLED?.trim().toLowerCase();
    if (flag === 'false' || flag === '0') {
      return false;
    }
    return this.resolveJwksUrl().length > 0;
  }

  private getAlgorithms(): string[] {
    const raw = process.env.SUPABASE_JWT_ALGORITHMS?.trim();
    if (!raw) return ['ES256', 'RS256'];
    return raw
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
  }

  private getJwks(jwksUrl: string) {
    let jwks = this.jwksCache.get(jwksUrl);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(jwksUrl), {
        timeoutDuration: 5000,
      });
      this.jwksCache.set(jwksUrl, jwks);
    }
    return jwks;
  }

  async verifyToken(token: string): Promise<AuthenticatedUser> {
    const jwksUrl = this.resolveJwksUrl();
    if (!jwksUrl) {
      throw new UnauthorizedException('Supabase authentication is not configured.');
    }

    const audience = process.env.SUPABASE_JWT_AUDIENCE?.trim() || undefined;
    const algorithms = this.getAlgorithms();

    try {
      const { payload } = await jwtVerify<SupabaseJwtPayload>(
        token,
        this.getJwks(jwksUrl),
        {
          algorithms,
          ...(audience ? { audience } : {}),
        },
      );

      if (!payload.sub) {
        throw new UnauthorizedException('Token missing subject claim.');
      }

      const userMeta = payload.user_metadata ?? {};
      const appMeta = payload.app_metadata ?? {};

      // Keep organizationId within VARCHAR(36) to match PostgreSQL schema constraints.
      const rawOrgId =
        userMeta.organization_id ||
        appMeta.organization_id ||
        userMeta.tenant_id ||
        appMeta.tenant_id ||
        payload.sub;

      const organizationId = String(rawOrgId).slice(0, 36);
      const email = payload.email || userMeta.email || null;
      const fullName = userMeta.full_name || userMeta.name || null;

      return {
        userId: String(payload.sub),
        organizationId,
        email: email ? String(email) : null,
        fullName: fullName ? String(fullName) : null,
        role: payload.role ? String(payload.role) : null,
      };
    } catch (err: unknown) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Invalid token';
      this.logger.debug(`Supabase JWT verification failed: ${message}`);
      throw new UnauthorizedException('Invalid or expired authentication token.');
    }
  }
}
