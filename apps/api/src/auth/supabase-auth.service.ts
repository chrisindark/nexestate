import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { AppConfigService } from '../config/configuration.js';
import type { AuthenticatedUser } from './auth.types.js';

interface SupabaseJwtPayload extends JWTPayload {
  email?: string;
  role?: string;
  session_id?: string;
  user_metadata?: {
    full_name?: string;
    name?: string;
  };
  app_metadata?: {
    organization_id?: string;
    tenant_id?: string;
  };
}

@Injectable()
export class SupabaseAuthService {
  private readonly logger = new Logger(SupabaseAuthService.name);
  private readonly jwksCache = new Map<
    string,
    ReturnType<typeof createRemoteJWKSet>
  >();

  constructor(private readonly config: AppConfigService) {}

  resolveJwksUrl(): string {
    return this.config.get('auth.jwksUrl', { infer: true });
  }

  isEnabled(): boolean {
    return this.config.get('auth.enabled', { infer: true });
  }

  private getAlgorithms(): string[] {
    return this.config.get('auth.algorithms', { infer: true });
  }

  private getJwks(jwksUrl: string) {
    let jwks = this.jwksCache.get(jwksUrl);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 5000 });
      this.jwksCache.set(jwksUrl, jwks);
    }
    return jwks;
  }

  async verifyToken(token: string): Promise<AuthenticatedUser> {
    const jwksUrl = this.resolveJwksUrl();
    const issuer = this.config.get('auth.issuer', { infer: true });
    if (!jwksUrl || !issuer) {
      throw new UnauthorizedException(
        'Supabase authentication is not configured.',
      );
    }

    const audience = this.config.get('auth.audience', { infer: true });
    const algorithms = this.getAlgorithms();

    try {
      const { payload } = await jwtVerify<SupabaseJwtPayload>(
        token,
        this.getJwks(jwksUrl),
        {
          algorithms,
          ...(audience ? { audience } : {}),
          issuer,
        },
      );

      if (!payload.sub) {
        throw new UnauthorizedException('Token missing subject claim.');
      }

      // user_metadata is user-editable in Supabase and must never be used for
      // authorization. Only app_metadata (admin-controlled) or the verified
      // subject may determine tenant scope. It is fine for display-only data.
      const appMeta = payload.app_metadata ?? {};
      const userMeta = payload.user_metadata ?? {};
      const rawOrgId =
        appMeta.organization_id || appMeta.tenant_id || payload.sub;

      return {
        userId: String(payload.sub),
        // Keep organizationId within VARCHAR(36) to match the schema.
        organizationId: String(rawOrgId).slice(0, 36),
        email: payload.email ? String(payload.email) : null,
        fullName: userMeta.full_name || userMeta.name || null,
        role: payload.role ? String(payload.role) : null,
        sessionId:
          typeof payload.session_id === 'string' && payload.session_id
            ? payload.session_id
            : undefined,
        issuedAt:
          typeof payload.iat === 'number'
            ? new Date(payload.iat * 1000).toISOString()
            : undefined,
        expiresAt:
          typeof payload.exp === 'number'
            ? new Date(payload.exp * 1000).toISOString()
            : undefined,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      const message = error instanceof Error ? error.message : 'Invalid token';
      this.logger.debug(`Supabase JWT verification failed: ${message}`);
      throw new UnauthorizedException(
        'Invalid or expired authentication token.',
      );
    }
  }
}
