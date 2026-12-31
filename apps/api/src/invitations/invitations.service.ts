import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { hasScopeAccess } from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { resolveTrustedAppUrl } from '../common/origin.util.js';
import { captureServiceError } from '../common/sentry.js';
import { buildSupabaseAdminHeaders } from '../common/supabase-admin.util.js';
import type {
  AccessLevel,
  AppModuleKey,
  MemberRole,
  OrganizationInvitation,
  ScopeType,
} from '../common/types.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { PlatformAccessService } from '../platform-access/platform-access.service.js';
import { QuotasService } from '../quotas/quotas.service.js';
import type {
  AcceptInvitationDto,
  CreateInvitationDto,
  InviteRoleTemplate,
} from './dto/create-invitation.dto.js';

interface ScopeInput {
  module: AppModuleKey;
  scopeType: ScopeType;
  scopeId: string | null;
  accessLevel: AccessLevel;
}

interface InvitationRow {
  id: string;
  organizationId: string;
  organizationName?: string;
  email: string;
  invitedRole: MemberRole;
  roleTemplate: string | null;
  scopesJson: ScopeInput[];
  status: OrganizationInvitation['status'];
  expiresAt: string | Date;
  invitedBy: string;
  acceptedBy: string | null;
  acceptedAt: string | Date | null;
  createdAt: string | Date;
}

function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible =
    local.length <= 2 ? (local[0] ?? '*') : `${local.slice(0, 2)}***`;
  return `${visible}@${domain}`;
}

// Kept re-exported from this module so existing imports stay stable.
export {
  buildSupabaseAdminHeaders,
  isOpaqueSupabaseApiKey,
} from '../common/supabase-admin.util.js';

@Injectable()
export class InvitationsService {
  private readonly logger = new Logger(InvitationsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly platformAccess: PlatformAccessService,
    private readonly quotas: QuotasService,
    private readonly audit: AuditService,
  ) {}

  private mapRow(row: InvitationRow): OrganizationInvitation {
    return {
      id: row.id,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      email: row.email,
      invitedRole: row.invitedRole,
      roleTemplate: row.roleTemplate,
      scopes: Array.isArray(row.scopesJson) ? row.scopesJson : [],
      status: row.status,
      expiresAt:
        row.expiresAt instanceof Date
          ? row.expiresAt.toISOString()
          : String(row.expiresAt),
      invitedBy: row.invitedBy,
      acceptedBy: row.acceptedBy,
      acceptedAt:
        row.acceptedAt instanceof Date
          ? row.acceptedAt.toISOString()
          : row.acceptedAt
            ? String(row.acceptedAt)
            : null,
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : String(row.createdAt),
    };
  }

  private resolveTemplate(dto: CreateInvitationDto): {
    role: MemberRole;
    roleTemplate: InviteRoleTemplate;
    scopes: ScopeInput[];
  } {
    const template: InviteRoleTemplate = dto.roleTemplate ?? 'custom';
    const businessIds = Array.from(new Set(dto.businessIds ?? []));
    const propertyIds = Array.from(new Set(dto.propertyIds ?? []));

    if (dto.scopes && dto.scopes.length > 0) {
      const normalized = dto.scopes.map((s) => ({
        module: s.module,
        scopeType: s.scopeType,
        scopeId: s.scopeType === 'organization' ? null : (s.scopeId ?? null),
        accessLevel: s.accessLevel,
      }));
      const role: MemberRole =
        dto.invitedRole ??
        (template === 'co_owner'
          ? 'owner'
          : template === 'business_partner'
            ? 'partner'
            : template === 'rental_manager'
              ? 'manager'
              : template === 'accountant'
                ? 'accountant'
                : 'staff');
      return { role, roleTemplate: template, scopes: normalized };
    }

    switch (template) {
      case 'co_owner':
        return {
          role: dto.invitedRole ?? 'owner',
          roleTemplate: template,
          scopes: [],
        };

      case 'business_partner': {
        if (businessIds.length === 0 && propertyIds.length === 0) {
          throw new BadRequestException(
            'Select at least one business or property for a partner invitation.',
          );
        }
        const scopes: ScopeInput[] = [];
        for (const bizId of businessIds) {
          scopes.push(
            {
              module: 'pos',
              scopeType: 'business',
              scopeId: bizId,
              accessLevel: 'manage',
            },
            {
              module: 'lodge',
              scopeType: 'business',
              scopeId: bizId,
              accessLevel: 'manage',
            },
            {
              module: 'dormitory',
              scopeType: 'business',
              scopeId: bizId,
              accessLevel: 'manage',
            },
            {
              module: 'hotel',
              scopeType: 'business',
              scopeId: bizId,
              accessLevel: 'manage',
            },
            {
              module: 'finance',
              scopeType: 'business',
              scopeId: bizId,
              accessLevel: 'manage',
            },
          );
        }
        for (const propId of propertyIds) {
          scopes.push(
            {
              module: 'properties',
              scopeType: 'property',
              scopeId: propId,
              accessLevel: 'manage',
            },
            {
              module: 'tenancy',
              scopeType: 'property',
              scopeId: propId,
              accessLevel: 'manage',
            },
            {
              module: 'finance',
              scopeType: 'property',
              scopeId: propId,
              accessLevel: 'manage',
            },
          );
        }
        return {
          role: dto.invitedRole ?? 'partner',
          roleTemplate: template,
          scopes,
        };
      }

      case 'pos_cashier': {
        if (businessIds.length === 0) {
          throw new BadRequestException(
            'Select at least one business for a POS Cashier.',
          );
        }
        return {
          role: dto.invitedRole ?? 'staff',
          roleTemplate: template,
          scopes: businessIds.map((bizId) => ({
            module: 'pos',
            scopeType: 'business',
            scopeId: bizId,
            accessLevel: 'operate',
          })),
        };
      }

      case 'lodge_desk': {
        const scopes: ScopeInput[] =
          businessIds.length > 0
            ? businessIds.map((id) => ({
                module: 'lodge',
                scopeType: 'business',
                scopeId: id,
                accessLevel: 'operate',
              }))
            : propertyIds.length > 0
              ? propertyIds.map((id) => ({
                  module: 'lodge',
                  scopeType: 'property',
                  scopeId: id,
                  accessLevel: 'operate',
                }))
              : [
                  {
                    module: 'lodge',
                    scopeType: 'organization',
                    scopeId: null,
                    accessLevel: 'operate',
                  },
                ];
        return {
          role: dto.invitedRole ?? 'staff',
          roleTemplate: template,
          scopes,
        };
      }

      case 'dorm_desk': {
        const scopes: ScopeInput[] =
          businessIds.length > 0
            ? businessIds.map((id) => ({
                module: 'dormitory',
                scopeType: 'business',
                scopeId: id,
                accessLevel: 'operate',
              }))
            : propertyIds.length > 0
              ? propertyIds.map((id) => ({
                  module: 'dormitory',
                  scopeType: 'property',
                  scopeId: id,
                  accessLevel: 'operate',
                }))
              : [
                  {
                    module: 'dormitory',
                    scopeType: 'organization',
                    scopeId: null,
                    accessLevel: 'operate',
                  },
                ];
        return {
          role: dto.invitedRole ?? 'staff',
          roleTemplate: template,
          scopes,
        };
      }

      case 'hotel_front_desk':
      case 'hotel_housekeeping': {
        const scopes: ScopeInput[] =
          businessIds.length > 0
            ? businessIds.map((id) => ({
                module: 'hotel',
                scopeType: 'business',
                scopeId: id,
                accessLevel: 'operate',
              }))
            : propertyIds.length > 0
              ? propertyIds.map((id) => ({
                  module: 'hotel',
                  scopeType: 'property',
                  scopeId: id,
                  accessLevel: 'operate',
                }))
              : [
                  {
                    module: 'hotel',
                    scopeType: 'organization',
                    scopeId: null,
                    accessLevel: 'operate',
                  },
                ];
        return {
          role: dto.invitedRole ?? 'staff',
          roleTemplate: template,
          scopes,
        };
      }

      case 'hotel_night_auditor': {
        const scopes: ScopeInput[] =
          businessIds.length > 0
            ? businessIds.flatMap((id) => [
                {
                  module: 'hotel' as const,
                  scopeType: 'business' as const,
                  scopeId: id,
                  accessLevel: 'operate' as const,
                },
                {
                  module: 'finance' as const,
                  scopeType: 'business' as const,
                  scopeId: id,
                  accessLevel: 'read' as const,
                },
              ])
            : propertyIds.length > 0
              ? propertyIds.flatMap((id) => [
                  {
                    module: 'hotel' as const,
                    scopeType: 'property' as const,
                    scopeId: id,
                    accessLevel: 'operate' as const,
                  },
                  {
                    module: 'finance' as const,
                    scopeType: 'property' as const,
                    scopeId: id,
                    accessLevel: 'read' as const,
                  },
                ])
              : [
                  {
                    module: 'hotel',
                    scopeType: 'organization',
                    scopeId: null,
                    accessLevel: 'operate',
                  },
                  {
                    module: 'finance',
                    scopeType: 'organization',
                    scopeId: null,
                    accessLevel: 'read',
                  },
                ];
        return {
          role: dto.invitedRole ?? 'staff',
          roleTemplate: template,
          scopes,
        };
      }

      case 'rental_manager': {
        const scopes: ScopeInput[] =
          propertyIds.length > 0
            ? propertyIds.flatMap((id) => [
                {
                  module: 'properties' as const,
                  scopeType: 'property' as const,
                  scopeId: id,
                  accessLevel: 'manage' as const,
                },
                {
                  module: 'tenancy' as const,
                  scopeType: 'property' as const,
                  scopeId: id,
                  accessLevel: 'manage' as const,
                },
              ])
            : [
                {
                  module: 'properties',
                  scopeType: 'organization',
                  scopeId: null,
                  accessLevel: 'manage',
                },
                {
                  module: 'tenancy',
                  scopeType: 'organization',
                  scopeId: null,
                  accessLevel: 'manage',
                },
              ];
        return {
          role: dto.invitedRole ?? 'manager',
          roleTemplate: template,
          scopes,
        };
      }

      case 'accountant':
        return {
          role: dto.invitedRole ?? 'accountant',
          roleTemplate: template,
          scopes: [
            {
              module: 'finance',
              scopeType: 'organization',
              scopeId: null,
              accessLevel: 'read',
            },
            {
              module: 'tenancy',
              scopeType: 'organization',
              scopeId: null,
              accessLevel: 'read',
            },
            {
              module: 'pos',
              scopeType: 'organization',
              scopeId: null,
              accessLevel: 'read',
            },
            {
              module: 'lodge',
              scopeType: 'organization',
              scopeId: null,
              accessLevel: 'read',
            },
            {
              module: 'dormitory',
              scopeType: 'organization',
              scopeId: null,
              accessLevel: 'read',
            },
          ],
        };

      case 'custom': {
        const role = dto.invitedRole ?? 'staff';
        if (role !== 'owner') {
          throw new BadRequestException(
            'Custom non-owner invitations must provide at least one scope entry.',
          );
        }
        return { role, roleTemplate: 'custom', scopes: [] };
      }
    }
  }

  private assertInviterAllowed(
    user: AuthenticatedUser | undefined,
    role: MemberRole,
    scopes: ScopeInput[],
  ): void {
    if (!user?.memberRole || user.memberRole === 'owner') {
      return;
    }
    if (user.memberRole !== 'partner') {
      throw new ForbiddenException(
        'Only organization owners or entity partners can invite users.',
      );
    }
    if (role === 'owner') {
      throw new ForbiddenException(
        'Only organization owners can invite co-owners.',
      );
    }
    if (scopes.length === 0) {
      throw new ForbiddenException(
        'Partners must specify scoped entity permissions.',
      );
    }
    for (const s of scopes) {
      if (s.scopeType === 'organization' || !s.scopeId) {
        throw new ForbiddenException(
          'Partners cannot grant organization-wide scopes.',
        );
      }
      const target =
        s.scopeType === 'business'
          ? { businessId: s.scopeId }
          : { propertyId: s.scopeId };
      if (!hasScopeAccess(user, s.module, 'manage', target)) {
        throw new ForbiddenException(
          `You cannot grant '${s.module}' access to an entity you do not manage.`,
        );
      }
    }
  }

  private async trySendSupabaseInviteEmail(
    email: string,
    inviteUrl: string,
    appUrl: string,
    organizationName: string,
    invitedRole: MemberRole,
  ): Promise<{ emailSent: boolean; emailNote: string }> {
    const authCfg = this.config.get('auth', { infer: true });
    if (!authCfg.supabaseUrl || !authCfg.secretKey) {
      return {
        emailSent: false,
        emailNote:
          'Supabase email invite skipped (SUPABASE_SECRET_KEY not configured). Share the invite link directly.',
      };
    }

    const parsedInvite = new URL(inviteUrl);
    const redirectTo = `${appUrl}/auth/callback?next=${encodeURIComponent(
      parsedInvite.pathname + parsedInvite.search,
    )}`;

    const endpoint = new URL(`${authCfg.supabaseUrl}/auth/v1/invite`);
    endpoint.searchParams.set('redirect_to', redirectTo);

    try {
      const response = await fetch(endpoint.toString(), {
        method: 'POST',
        headers: buildSupabaseAdminHeaders(authCfg.secretKey),
        body: JSON.stringify({
          email,
          data: {
            invited_organization: organizationName,
            invited_role: invitedRole,
          },
        }),
      });

      if (response.ok) {
        return {
          emailSent: true,
          emailNote: `Invite email dispatched to ${email} via Supabase.`,
        };
      }

      const body = (await response.json().catch(() => ({}))) as {
        msg?: string;
        message?: string;
      };
      const msg = body.msg || body.message || `HTTP ${response.status}`;
      return {
        emailSent: false,
        emailNote: `Supabase email not sent (${msg}). Share the copyable link directly.`,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      captureServiceError(error, {
        service: 'InvitationsService',
        operation: 'trySendSupabaseInviteEmail',
      });
      this.logger.warn(`Supabase invite email request failed: ${msg}`);
      return {
        emailSent: false,
        emailNote:
          'Email service unavailable; share the copyable invite link directly.',
      };
    }
  }

  async listInvitations(orgId: string): Promise<OrganizationInvitation[]> {
    const res = await this.db.tenantQuery<InvitationRow>(
      orgId,
      `SELECT
        id,
        organization_id AS "organizationId",
        email,
        invited_role AS "invitedRole",
        role_template AS "roleTemplate",
        scopes_json AS "scopesJson",
        status,
        expires_at AS "expiresAt",
        invited_by AS "invitedBy",
        accepted_by AS "acceptedBy",
        accepted_at AS "acceptedAt",
        created_at AS "createdAt"
       FROM organization_invitations
       WHERE organization_id = $1
       ORDER BY created_at DESC;`,
      [orgId],
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  async createInvitation(
    orgId: string,
    user: AuthenticatedUser | undefined,
    dto: CreateInvitationDto,
    originHeader?: string | string[],
  ) {
    const { role, roleTemplate, scopes } = this.resolveTemplate(dto);
    this.assertInviterAllowed(user, role, scopes);

    for (const s of scopes) {
      if (s.scopeType === 'organization' && s.scopeId) {
        throw new BadRequestException(
          'organization scopeType must not specify scopeId.',
        );
      }
      if (s.scopeType !== 'organization' && !s.scopeId) {
        throw new BadRequestException(
          `${s.scopeType} scopeType requires a scopeId.`,
        );
      }
    }

    const email = dto.email.trim().toLowerCase();
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashInviteToken(rawToken);
    const expiresDays = dto.expiresInDays ?? 7;
    const expiresAt = new Date(
      Date.now() + expiresDays * 86_400_000,
    ).toISOString();
    const id = `inv-${crypto.randomUUID().slice(0, 12)}`;

    let organizationName = 'Nexestate Workspace';

    await this.db.tenantTransaction(orgId, async (client) => {
      const orgRes = await client.query<{ name: string }>(
        `SELECT name FROM organizations WHERE id = $1 LIMIT 1;`,
        [orgId],
      );
      if (orgRes.rows[0]?.name) {
        organizationName = orgRes.rows[0].name;
      }

      // Revoke any previous pending invite for the same email in this org
      await client.query(
        `UPDATE organization_invitations
         SET status = 'revoked', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND lower(email) = $2 AND status = 'pending';`,
        [orgId, email],
      );

      await this.quotas.lockQuotaSlot(client, orgId, 'seats');
      await this.quotas.assertCanCreate(orgId, 'seats', client, {
        includePendingInvites: true,
      });

      await client.query(
        `INSERT INTO organization_invitations (
          id, organization_id, email, invited_role, role_template,
          scopes_json, token_hash, status, expires_at, invited_by
        )
        VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, 'pending', $8, $9);`,
        [
          id,
          orgId,
          email,
          role,
          roleTemplate,
          JSON.stringify(scopes),
          tokenHash,
          expiresAt,
          user?.userId ?? 'system',
        ],
      );

      await this.audit.record({
        client,
        category: 'member',
        action: 'member.invited',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'organization_invitation',
        resourceId: id,
        metadata: {
          invitedEmail: maskEmail(email),
          invitedRole: role,
          roleTemplate,
          scopesCount: scopes.length,
        },
      });
    });

    const configuredAppUrl = this.config.get('app.appUrl', { infer: true });
    const allowedOrigins = this.config.get('cors.origins', { infer: true });
    const appUrl = resolveTrustedAppUrl(
      originHeader,
      allowedOrigins,
      configuredAppUrl,
    );
    if (
      this.config.get('app.isProduction', { infer: true }) &&
      appUrl === configuredAppUrl &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(appUrl)
    ) {
      this.logger.warn(
        'APP_URL is still localhost in production; set it to the public web origin so emails sent without a browser Origin header are correct.',
      );
    }
    const inviteUrl = `${appUrl}/invite?token=${encodeURIComponent(rawToken)}`;
    const whatsappText = `You've been invited to ${organizationName} on Nexestate (${roleTemplate.replace('_', ' ')}). Open this link to join: ${inviteUrl}`;
    const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;

    const emailResult =
      dto.sendEmail !== false
        ? await this.trySendSupabaseInviteEmail(
            email,
            inviteUrl,
            appUrl,
            organizationName,
            role,
          )
        : {
            emailSent: false,
            emailNote: 'Email sending skipped; share the invite link directly.',
          };

    const list = await this.listInvitations(orgId);
    const invitation = list.find((i) => i.id === id);

    return {
      invitation,
      inviteUrl,
      whatsappShareUrl,
      ...emailResult,
    };
  }

  async revokeInvitation(
    orgId: string,
    invitationId: string,
    actorUserId?: string,
  ): Promise<void> {
    await this.db.tenantTransaction(orgId, async (client) => {
      const res = await client.query(
        `UPDATE organization_invitations
         SET status = 'revoked', updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2 AND status = 'pending'
         RETURNING id;`,
        [orgId, invitationId],
      );
      if (res.rows.length === 0) {
        throw new NotFoundException(
          `Pending invitation '${invitationId}' not found.`,
        );
      }

      await this.audit.record({
        client,
        category: 'member',
        action: 'member.invitation_revoked',
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        resourceType: 'organization_invitation',
        resourceId: invitationId,
      });
    });
  }

  async previewInvitation(rawToken: string) {
    if (!rawToken?.trim()) {
      throw new BadRequestException('Invitation token is required.');
    }
    const tokenHash = hashInviteToken(rawToken.trim());

    const res = await this.db.userContextQuery<InvitationRow>(
      { inviteTokenHash: tokenHash },
      `SELECT
        i.id,
        i.organization_id AS "organizationId",
        i.email,
        i.invited_role AS "invitedRole",
        i.role_template AS "roleTemplate",
        i.scopes_json AS "scopesJson",
        i.status,
        i.expires_at AS "expiresAt",
        i.invited_by AS "invitedBy",
        i.accepted_by AS "acceptedBy",
        i.accepted_at AS "acceptedAt",
        i.created_at AS "createdAt"
       FROM organization_invitations i
       WHERE i.token_hash = $1
       LIMIT 1;`,
      [tokenHash],
    );

    if (res.rows.length === 0) {
      throw new NotFoundException('Invitation not found or invalid.');
    }
    const inv = res.rows[0];
    const orgRes = await this.db.tenantQuery<{ name: string }>(
      inv.organizationId,
      `SELECT name FROM organizations WHERE id = $1 LIMIT 1;`,
      [inv.organizationId],
    );
    const expiresAtIso =
      inv.expiresAt instanceof Date
        ? inv.expiresAt.toISOString()
        : String(inv.expiresAt);
    const expired = new Date(expiresAtIso).getTime() <= Date.now();

    return {
      id: inv.id,
      organizationId: inv.organizationId,
      organizationName: orgRes.rows[0]?.name ?? 'Nexestate Workspace',
      maskedEmail: maskEmail(inv.email),
      invitedRole: inv.invitedRole,
      roleTemplate: inv.roleTemplate,
      status: expired && inv.status === 'pending' ? 'expired' : inv.status,
      expiresAt: expiresAtIso,
    };
  }

  async listPendingForUser(
    user: AuthenticatedUser,
  ): Promise<OrganizationInvitation[]> {
    if (!user.email) return [];
    const res = await this.db.userContextQuery<InvitationRow>(
      { userId: user.userId, email: user.email },
      `SELECT
        i.id,
        i.organization_id AS "organizationId",
        i.email,
        i.invited_role AS "invitedRole",
        i.role_template AS "roleTemplate",
        i.scopes_json AS "scopesJson",
        i.status,
        i.expires_at AS "expiresAt",
        i.invited_by AS "invitedBy",
        i.accepted_by AS "acceptedBy",
        i.accepted_at AS "acceptedAt",
        i.created_at AS "createdAt"
       FROM organization_invitations i
       WHERE lower(i.email) = lower($1)
         AND i.status = 'pending'
         AND i.expires_at > CURRENT_TIMESTAMP
       ORDER BY i.created_at DESC;`,
      [user.email],
    );
    const orgNames = new Map<string, string>();
    const uniqueOrgIds = Array.from(
      new Set(res.rows.map((r) => r.organizationId)),
    );
    await Promise.all(
      uniqueOrgIds.map(async (orgId) => {
        const orgRes = await this.db.tenantQuery<{ name: string }>(
          orgId,
          `SELECT name FROM organizations WHERE id = $1 LIMIT 1;`,
          [orgId],
        );
        if (orgRes.rows[0]?.name) {
          orgNames.set(orgId, orgRes.rows[0].name);
        }
      }),
    );
    return res.rows.map((r) =>
      this.mapRow({
        ...r,
        organizationName:
          orgNames.get(r.organizationId) ?? 'Nexestate Workspace',
      }),
    );
  }

  async acceptInvitation(user: AuthenticatedUser, dto: AcceptInvitationDto) {
    const rawToken = dto.token?.trim();
    const invitationId = dto.invitationId?.trim();
    if (!rawToken && !invitationId) {
      throw new BadRequestException(
        'Provide either an invitation token or invitationId.',
      );
    }

    const tokenHash = rawToken ? hashInviteToken(rawToken) : null;

    const lookupRes = await this.db.userContextQuery<InvitationRow>(
      {
        userId: user.userId,
        email: user.email,
        inviteTokenHash: tokenHash,
      },
      rawToken
        ? `SELECT
            id,
            organization_id AS "organizationId",
            email,
            invited_role AS "invitedRole",
            role_template AS "roleTemplate",
            scopes_json AS "scopesJson",
            status,
            expires_at AS "expiresAt"
           FROM organization_invitations
           WHERE token_hash = $1
           LIMIT 1;`
        : `SELECT
            id,
            organization_id AS "organizationId",
            email,
            invited_role AS "invitedRole",
            role_template AS "roleTemplate",
            scopes_json AS "scopesJson",
            status,
            expires_at AS "expiresAt"
           FROM organization_invitations
           WHERE id = $1 AND lower(email) = lower($2)
           LIMIT 1;`,
      rawToken ? [tokenHash] : [invitationId, user.email ?? ''],
    );

    if (lookupRes.rows.length === 0) {
      throw new NotFoundException('Invitation not found or not accessible.');
    }
    const invite = lookupRes.rows[0];

    if (invite.status !== 'pending') {
      throw new ConflictException(
        `Invitation has already been ${invite.status}.`,
      );
    }
    const expiresMs =
      invite.expiresAt instanceof Date
        ? invite.expiresAt.getTime()
        : new Date(String(invite.expiresAt)).getTime();
    if (expiresMs <= Date.now()) {
      throw new ConflictException(
        'Invitation has expired. Ask the owner to send a new invite.',
      );
    }

    if (
      user.email &&
      user.email.trim().toLowerCase() !== invite.email.toLowerCase()
    ) {
      throw new ForbiddenException(
        `This invitation was issued for ${maskEmail(invite.email)}. Sign in with that email to accept.`,
      );
    }

    const memberId = await this.db.tenantTransaction(
      invite.organizationId,
      async (client) => {
        // Lock invitation row inside transaction to avoid double-accept race
        const lockedInv = await client.query<{ status: string }>(
          `SELECT status FROM organization_invitations
         WHERE organization_id = $1 AND id = $2
         FOR UPDATE;`,
          [invite.organizationId, invite.id],
        );
        if (lockedInv.rows[0]?.status !== 'pending') {
          throw new ConflictException('Invitation is no longer pending.');
        }

        const existingMember = await client.query<{
          id: string;
          is_primary_owner: boolean;
          status: string;
        }>(
          `SELECT id, is_primary_owner, status FROM organization_members
         WHERE organization_id = $1 AND user_id = $2
         FOR UPDATE;`,
          [invite.organizationId, user.userId],
        );

        // A brand-new member (or reactivating a non-active one) consumes
        // a seat; re-accepting while already active does not.
        const consumesSeat =
          existingMember.rows.length === 0 ||
          existingMember.rows[0].status !== 'active';
        if (consumesSeat) {
          await this.quotas.lockQuotaSlot(
            client,
            invite.organizationId,
            'seats',
          );
          await this.quotas.assertCanCreate(
            invite.organizationId,
            'seats',
            client,
          );
        }

        let resolvedMemberId: string;
        if (existingMember.rows.length > 0) {
          resolvedMemberId = existingMember.rows[0].id;
          if (!existingMember.rows[0].is_primary_owner) {
            await client.query(
              `UPDATE organization_members
             SET role = $1,
                 status = 'active',
                 email = COALESCE($2, email),
                 full_name = COALESCE($3, full_name),
                 updated_at = CURRENT_TIMESTAMP
             WHERE organization_id = $4 AND id = $5;`,
              [
                invite.invitedRole,
                user.email,
                user.fullName,
                invite.organizationId,
                resolvedMemberId,
              ],
            );
          }
        } else {
          resolvedMemberId = `mem-${crypto.randomUUID().slice(0, 12)}`;
          await client.query(
            `INSERT INTO organization_members (
            id, organization_id, user_id, email, full_name, role, is_primary_owner, status
          ) VALUES ($1, $2, $3, $4, $5, $6, FALSE, 'active');`,
            [
              resolvedMemberId,
              invite.organizationId,
              user.userId,
              user.email ?? invite.email,
              user.fullName ?? null,
              invite.invitedRole,
            ],
          );
        }

        await client.query(
          `DELETE FROM member_scopes WHERE organization_id = $1 AND member_id = $2;`,
          [invite.organizationId, resolvedMemberId],
        );

        const scopes = Array.isArray(invite.scopesJson)
          ? invite.scopesJson
          : [];
        if (invite.invitedRole !== 'owner') {
          for (const s of scopes) {
            await client.query(
              `INSERT INTO member_scopes (
              id, organization_id, member_id, module, scope_type, scope_id, access_level
            ) VALUES ($1, $2, $3, $4, $5, $6, $7);`,
              [
                `msc-${crypto.randomUUID().slice(0, 12)}`,
                invite.organizationId,
                resolvedMemberId,
                s.module,
                s.scopeType,
                s.scopeType === 'organization' ? null : (s.scopeId ?? null),
                s.accessLevel,
              ],
            );
          }
        }

        await client.query(
          `UPDATE organization_invitations
         SET status = 'accepted',
             accepted_by = $1,
             accepted_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $2 AND id = $3;`,
          [user.userId, invite.organizationId, invite.id],
        );

        await this.audit.record({
          client,
          category: 'member',
          action: 'member.invitation_accepted',
          organizationId: invite.organizationId,
          user,
          resourceType: 'organization_member',
          resourceId: resolvedMemberId,
          metadata: {
            invitationId: invite.id,
            role: invite.invitedRole,
            roleTemplate: invite.roleTemplate,
          },
        });

        return resolvedMemberId;
      },
    );

    // An accepted invitation vouches for the user at the platform gate too.
    await this.platformAccess.approveInvitedUser(user);

    return {
      accepted: true,
      organizationId: invite.organizationId,
      memberId,
      role: invite.invitedRole,
    };
  }
}
