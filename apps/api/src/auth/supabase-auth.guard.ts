import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppConfigService } from '../config/configuration.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { IS_PUBLIC_KEY, REQUIRE_AUTH_KEY } from './auth.decorators.js';
import type { AuthenticatedUser } from './auth.types.js';
import { SupabaseAuthService } from './supabase-auth.service.js';

interface RequestWithAuth {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseAuthGuard.name);
  private readonly provisionedOrgs = new Set<string>();

  constructor(
    private readonly reflector: Reflector,
    private readonly authService: SupabaseAuthService,
    private readonly organizations: OrganizationsService,
    private readonly config: AppConfigService,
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
    if (this.provisionedOrgs.has(cacheKey)) return;

    const label = user.fullName
      ? `${user.fullName}'s Portfolio`
      : user.email
        ? `${user.email.split('@')[0]}'s Portfolio`
        : 'My Property Portfolio';

    try {
      await this.organizations.ensureOwnerMember({
        organizationId: user.organizationId,
        organizationName: label,
        userId: user.userId,
        email: user.email,
        fullName: user.fullName,
      });
      this.provisionedOrgs.add(cacheKey);
    } catch (error) {
      // Fail closed: a request that cannot establish its tenant boundary must
      // not fall through to queries that silently return no data.
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Organization provisioning failed for ${user.userId}: ${message}`);
      throw new ServiceUnavailableException('Unable to provision organization.');
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requireAuth = this.reflector.getAllAndOverride<boolean>(REQUIRE_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const token = this.extractBearerToken(request);
    const authEnabled = this.authService.isEnabled();

    if (!authEnabled && !requireAuth) {
      const isProduction = this.config.get('app.isProduction', { infer: true });
      const explicitlyDisabled = this.config.get('auth.explicitlyDisabled', { infer: true });
      if (isProduction && !explicitlyDisabled) {
        throw new UnauthorizedException(
          'Authentication is required in production (configure SUPABASE_URL or SUPABASE_JWKS_URL).',
        );
      }

      if (token && token.split('.').length === 3 && this.authService.resolveJwksUrl()) {
        try {
          const user = await this.authService.verifyToken(token);
          request.user = user;
          await this.ensureOrgExists(user);
        } catch (error) {
          this.logger.debug(
            `Ignoring invalid optional token: ${error instanceof Error ? error.message : String(error)}`,
          );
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
