import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DatabaseService } from '../database/database.service.js';
import { IS_PUBLIC_KEY, REQUIRE_AUTH_KEY } from './auth.decorators.js';
import type { AuthenticatedUser } from './auth.types.js';
import { SupabaseAuthService } from './supabase-auth.service.js';

interface RequestWithAuth {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly provisionedOrgs = new Set<string>();

  constructor(
    private readonly reflector: Reflector,
    private readonly authService: SupabaseAuthService,
    private readonly db: DatabaseService,
  ) {}

  private extractBearerToken(request: RequestWithAuth): string | null {
    const rawHeader = request.headers.authorization;
    const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (typeof value !== 'string') return null;

    const trimmed = value.trim();
    const spaceIdx = trimmed.indexOf(' ');
    if (spaceIdx <= 0) return null;

    const scheme = trimmed.slice(0, spaceIdx).toLowerCase();
    const token = trimmed.slice(spaceIdx + 1).trim();
    if (scheme !== 'bearer' || !token) return null;
    return token;
  }

  private async ensureOrgExists(user: AuthenticatedUser): Promise<void> {
    const cacheKey = `${user.organizationId}:${user.userId}`;
    if (this.provisionedOrgs.has(cacheKey)) {
      return;
    }
    try {
      const label = user.fullName
        ? `${user.fullName}'s Portfolio`
        : user.email
          ? `${user.email.split('@')[0]}'s Portfolio`
          : 'My Property Portfolio';
      await this.db.ensureOrganizationAndOwnerMember({
        organizationId: user.organizationId,
        organizationName: label,
        userId: user.userId,
        email: user.email,
        fullName: user.fullName,
      });
      this.provisionedOrgs.add(cacheKey);
    } catch {
      // Allow request to proceed even if DB pool is temporarily offline (e.g. unit/legacy tests)
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requireAuth = this.reflector.getAllAndOverride<boolean>(REQUIRE_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const token = this.extractBearerToken(request);
    const authEnabled = this.authService.isEnabled();

    if (!authEnabled && !requireAuth) {
      const isProd = process.env.NODE_ENV === 'production';
      const explicitlyDisabled = process.env.SUPABASE_AUTH_ENABLED?.trim().toLowerCase() === 'false';
      if (isProd && !explicitlyDisabled) {
        throw new UnauthorizedException(
          'Authentication is required in production (configure SUPABASE_URL or SUPABASE_JWKS_URL).',
        );
      }

      if (token && token.split('.').length === 3 && this.authService.resolveJwksUrl()) {
        try {
          const user = await this.authService.verifyToken(token);
          request.user = user;
          await this.ensureOrgExists(user);
        } catch {
          // Ignore invalid optional token in non-enforced dev mode
        }
      }
      return true;
    }

    if (!token) {
      throw new UnauthorizedException('Authorization Bearer token is required.');
    }

    const user = await this.authService.verifyToken(token);
    request.user = user;
    await this.ensureOrgExists(user);
    return true;
  }
}
