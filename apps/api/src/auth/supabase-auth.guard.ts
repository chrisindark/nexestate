import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppConfigService } from '../config/configuration.js';
import { ImpersonationService } from '../impersonation/impersonation.service.js';
import { IMPERSONATION_HEADER } from '../impersonation/impersonation.constants.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { PlatformAccessService } from '../platform-access/platform-access.service.js';
import {
  IS_PUBLIC_KEY,
  REQUIRE_AUTH_KEY,
  SKIP_ORG_PROVISION_KEY,
} from './auth.decorators.js';
import type { AuthenticatedUser } from './auth.types.js';
import { SupabaseAuthService } from './supabase-auth.service.js';
import { SessionsService } from './sessions.service.js';
import {
  updateRequestContext,
  type RequestWithContext,
} from '../common/request-context.js';

interface RequestWithAuth extends RequestWithContext {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseAuthGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly authService: SupabaseAuthService,
    private readonly organizations: OrganizationsService,
    private readonly config: AppConfigService,
    private readonly platformAccess: PlatformAccessService,
    private readonly impersonation: ImpersonationService,
    @Optional() private readonly sessions?: SessionsService,
  ) {
    if (!this.sessions) {
      // Fail loud: without SessionsService, per-device tracking and
      // revocation enforcement silently no-op (see P1.7 wiring).
      this.logger.warn(
        'SessionsService not injected into SupabaseAuthGuard; per-device session tracking/revocation is DISABLED.',
      );
    }
  }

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

  private extractRequestedOrgId(request: RequestWithAuth): string | null {
    const raw = request.headers['x-organization-id'];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed.slice(0, 36) : null;
  }

  private async resolveWorkspaceForRequest(
    request: RequestWithAuth,
    user: AuthenticatedUser,
    skipProvision: boolean,
    organizationIdOverride?: string,
  ): Promise<void> {
    const requestedOrgId =
      organizationIdOverride ?? this.extractRequestedOrgId(request);

    try {
      // Support legacy unit mocks that only stub ensureOwnerMember.
      if (typeof this.organizations.resolveUserWorkspace !== 'function') {
        if (!skipProvision) {
          const label = user.fullName
            ? `${user.fullName}'s Portfolio`
            : user.email
              ? `${user.email.split('@')[0]}'s Portfolio`
              : 'My Property Portfolio';
          await this.organizations.ensureOwnerMember({
            organizationId: user.organizationId,
            organizationName: label,
            userId: user.userId,
            email: user.email,
            fullName: user.fullName,
          });
        }
        return;
      }

      const workspace = await this.organizations.resolveUserWorkspace({
        userId: user.userId,
        email: user.email,
        fullName: user.fullName,
        fallbackOrgId: user.organizationId,
        requestedOrgId,
        skipProvision,
      });

      if (workspace) {
        user.organizationId = workspace.organizationId;
        user.memberRole = workspace.role;
        user.isPrimaryOwner = workspace.isPrimaryOwner;
        user.enabledModules = workspace.enabledModules;
        user.hideCostProfit =
          workspace.role === 'owner'
            ? false
            : Boolean(workspace.hideCostProfit);
        user.scopes = workspace.scopes;
      }
    } catch (error) {
      if (error instanceof ForbiddenException) {
        throw error;
      }
      // Fail closed: a request that cannot establish its tenant boundary must
      // not fall through to queries that silently return no data.
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Organization resolution failed for ${user.userId}: ${message}`,
      );
      throw new ServiceUnavailableException(
        'Unable to resolve workspace membership.',
      );
    }
  }

  private extractImpersonationId(request: RequestWithAuth): string | null {
    const raw = request.headers[IMPERSONATION_HEADER];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed.slice(0, 64) : null;
  }

  /**
   * Scoped view-as: the admin's JWT stays authoritative, but the effective
   * identity and workspace for this request become the customer's. No new
   * credentials are minted and workspace provisioning is never triggered.
   */
  private async applyImpersonation(
    request: RequestWithAuth,
    admin: AuthenticatedUser,
  ): Promise<AuthenticatedUser> {
    const id = this.extractImpersonationId(request);
    if (!id) return admin;

    const session = await this.impersonation.resolveActive(id, admin.userId);
    if (!session) {
      throw new ForbiddenException(
        'Impersonation session is invalid or expired.',
      );
    }

    // Ticket-linked sessions are consent-scoped to the ticket workspace:
    // force that workspace here instead of trusting (or merely rejecting a
    // mismatch on) the client-sent x-organization-id header. Forcing also
    // keeps the profile refresh right after start working — it still
    // carries the admin's previously stored org header.
    const ticketOrganizationId = session.support_ticket_id
      ? (session.subject_organization_id ?? null)
      : null;
    if (session.support_ticket_id && !ticketOrganizationId) {
      throw new ForbiddenException(
        'Impersonation session is scoped to the support ticket workspace.',
      );
    }

    const effective: AuthenticatedUser = {
      userId: session.subject_user_id,
      organizationId:
        session.subject_organization_id ?? session.subject_user_id.slice(0, 36),
      email: session.subject_email,
      fullName: session.subject_full_name,
      role: null,
      impersonation: {
        id: session.id,
        actorUserId: admin.userId,
        subjectUserId: session.subject_user_id,
        supportTicketId: session.support_ticket_id ?? null,
      },
    };

    await this.resolveWorkspaceForRequest(
      request,
      effective,
      true,
      ticketOrganizationId ?? undefined,
    );
    if (!effective.memberRole) {
      throw new ForbiddenException(
        'Impersonated workspace membership not found.',
      );
    }
    if (
      ticketOrganizationId &&
      effective.organizationId !== ticketOrganizationId
    ) {
      throw new ForbiddenException(
        'Impersonation session is scoped to the support ticket workspace.',
      );
    }
    return effective;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requireAuth = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_AUTH_KEY,
      [context.getHandler(), context.getClass()],
    );
    const skipProvision =
      this.reflector.getAllAndOverride<boolean>(SKIP_ORG_PROVISION_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const token = this.extractBearerToken(request);
    const authEnabled = this.authService.isEnabled();

    if (!authEnabled && !requireAuth) {
      const isProduction = this.config.get('app.isProduction', { infer: true });
      const explicitlyDisabled = this.config.get('auth.explicitlyDisabled', {
        infer: true,
      });
      if (isProduction && !explicitlyDisabled) {
        throw new UnauthorizedException(
          'Authentication is required in production (configure SUPABASE_URL or SUPABASE_JWKS_URL).',
        );
      }

      if (
        token &&
        token.split('.').length === 3 &&
        this.authService.resolveJwksUrl()
      ) {
        try {
          const user = await this.authService.verifyToken(token);
          await this.resolveWorkspaceForRequest(request, user, skipProvision);
          request.user = user;
          updateRequestContext(
            {
              userId: user.userId,
              organizationId: user.organizationId,
              memberRole: user.memberRole,
              actorUserId: user.impersonation?.actorUserId,
            },
            request,
          );
        } catch (error) {
          if (error instanceof ForbiddenException) throw error;
          this.logger.debug(
            `Ignoring invalid optional token: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      return true;
    }

    if (!token) {
      throw new UnauthorizedException(
        'Authorization Bearer token is required.',
      );
    }

    const admin = await this.authService.verifyToken(token);
    if (this.sessions && admin.sessionId) {
      await this.sessions.trackAndAssertActive(admin);
    }
    await this.platformAccess.enforce(admin, skipProvision);
    const user = await this.applyImpersonation(request, admin);
    if (user === admin) {
      await this.resolveWorkspaceForRequest(request, user, skipProvision);
    }
    request.user = user;
    updateRequestContext(
      {
        userId: user.userId,
        organizationId: user.organizationId,
        memberRole: user.memberRole,
        actorUserId: user.impersonation?.actorUserId,
        impersonationId: user.impersonation?.id,
      },
      request,
    );
    return true;
  }
}
