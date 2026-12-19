import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { normalizeEnabledModules } from '../auth/access-control.util.js';
import {
  ALL_APP_MODULES,
  type AccessLevel,
  type AppModuleKey,
  type MemberRole,
  type MemberScope,
  type OnboardingPreset,
  type OrganizationTaxProfile,
  type ScopeType,
  type WorkspaceMembership,
} from '../common/types.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';

export interface EnsureOwnerMemberParams {
  organizationId: string;
  organizationName: string;
  userId: string;
  email?: string | null;
  fullName?: string | null;
}

export interface MembershipProfile {
  organizationName: string;
  memberRole: string | null;
}

export interface ResolveWorkspaceParams {
  userId: string;
  email?: string | null;
  fullName?: string | null;
  fallbackOrgId: string;
  requestedOrgId?: string | null;
  skipProvision?: boolean;
}

interface WorkspaceRow {
  memberId: string;
  organizationId: string;
  organizationName: string;
  role: MemberRole;
  isPrimaryOwner: boolean;
  enabledModules: unknown;
  onboardingPreset: OnboardingPreset | null;
  onboardingCompleted: boolean;
}

interface ScopeRow {
  id: string;
  memberId: string;
  module: AppModuleKey;
  scopeType: ScopeType;
  scopeId: string | null;
  accessLevel: AccessLevel;
}

/**
 * Owns organizations, organization_members, and member_scopes.
 */
@Injectable()
export class OrganizationsService implements OnModuleInit {
  private readonly logger = new Logger(OrganizationsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Only auth-disabled local development needs a shared default org.
    const cfg = this.config.get('app', { infer: true });
    if (cfg.isProduction || this.config.get('auth.enabled', { infer: true }))
      return;

    try {
      await this.ensureOrganization('org-default', 'My Property Portfolio');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Could not seed the local default organization: ${message}`,
      );
    }
  }

  async ensureOrganization(
    organizationId: string,
    organizationName = 'My Property Portfolio',
  ): Promise<void> {
    await this.db.tenantQuery(
      organizationId,
      `INSERT INTO organizations (id, name, default_currency, timezone)
       VALUES ($1, $2, 'INR', 'Asia/Kolkata')
       ON CONFLICT (id) DO NOTHING;`,
      [organizationId, organizationName],
    );
  }

  async ensureOwnerMember(params: EnsureOwnerMemberParams): Promise<void> {
    await this.db.tenantTransaction(params.organizationId, async (client) => {
      await client.query(
        `INSERT INTO organizations (id, name, default_currency, timezone)
         VALUES ($1, $2, 'INR', 'Asia/Kolkata')
         ON CONFLICT (id) DO NOTHING;`,
        [params.organizationId, params.organizationName],
      );

      const primaryCheck = await client.query<{ id: string }>(
        `SELECT id FROM organization_members
         WHERE organization_id = $1 AND is_primary_owner = TRUE
         LIMIT 1;`,
        [params.organizationId],
      );
      const isPrimaryOwner = primaryCheck.rows.length === 0;

      await client.query(
        `INSERT INTO organization_members (
           id, organization_id, user_id, email, full_name, role, is_primary_owner, status
         )
         VALUES ($1, $2, $3, $4, $5, 'owner', $6, 'active')
         ON CONFLICT (organization_id, user_id) DO UPDATE SET
           email = COALESCE(EXCLUDED.email, organization_members.email),
           full_name = COALESCE(EXCLUDED.full_name, organization_members.full_name),
           updated_at = CURRENT_TIMESTAMP;`,
        [
          crypto.randomUUID(),
          params.organizationId,
          params.userId,
          params.email ?? null,
          params.fullName ?? null,
          isPrimaryOwner,
        ],
      );
    });
  }

  async listUserWorkspaces(
    userId: string,
    email?: string | null,
  ): Promise<WorkspaceMembership[]> {
    const memberRes = await this.db.userContextQuery<WorkspaceRow>(
      { userId, email },
      `SELECT
        m.id AS "memberId",
        o.id AS "organizationId",
        o.name AS "organizationName",
        m.role,
        m.is_primary_owner AS "isPrimaryOwner",
        o.enabled_modules AS "enabledModules",
        o.onboarding_preset AS "onboardingPreset",
        o.onboarding_completed AS "onboardingCompleted"
      FROM organization_members m
      JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.status = 'active'
      ORDER BY m.is_primary_owner DESC, m.created_at DESC;`,
      [userId],
    );

    if (memberRes.rows.length === 0) {
      return [];
    }

    const memberIds = memberRes.rows.map((r) => r.memberId);
    const scopeRes = await this.db.userContextQuery<ScopeRow>(
      { userId, email },
      `SELECT
        id,
        member_id AS "memberId",
        module,
        scope_type AS "scopeType",
        scope_id AS "scopeId",
        access_level AS "accessLevel"
      FROM member_scopes
      WHERE member_id = ANY($1::varchar[])
      ORDER BY created_at ASC;`,
      [memberIds],
    );

    const scopesByMember = new Map<string, MemberScope[]>();
    for (const s of scopeRes.rows) {
      const list = scopesByMember.get(s.memberId) ?? [];
      list.push({
        id: s.id,
        module: s.module,
        scopeType: s.scopeType,
        scopeId: s.scopeId,
        accessLevel: s.accessLevel,
      });
      scopesByMember.set(s.memberId, list);
    }

    return memberRes.rows.map((row) => ({
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      role: row.role,
      isPrimaryOwner: Boolean(row.isPrimaryOwner),
      enabledModules: normalizeEnabledModules(row.enabledModules),
      onboardingPreset: row.onboardingPreset,
      onboardingCompleted: Boolean(row.onboardingCompleted),
      scopes: scopesByMember.get(row.memberId) ?? [],
    }));
  }

  /** A user waiting on an invite must not be auto-provisioned a personal workspace. */
  private async hasPendingInvitationForEmail(email: string): Promise<boolean> {
    const res = await this.db.userContextQuery<{ id: string }>(
      { email },
      `SELECT id FROM organization_invitations
       WHERE lower(email) = lower($1)
         AND status = 'pending'
         AND expires_at > CURRENT_TIMESTAMP
       LIMIT 1;`,
      [email],
    );
    return res.rows.length > 0;
  }

  async resolveUserWorkspace(
    params: ResolveWorkspaceParams,
  ): Promise<WorkspaceMembership | undefined> {
    let workspaces = await this.listUserWorkspaces(params.userId, params.email);

    if (workspaces.length === 0) {
      if (params.skipProvision) {
        return undefined;
      }

      if (
        params.requestedOrgId &&
        params.requestedOrgId !== params.fallbackOrgId
      ) {
        throw new ForbiddenException(
          'You do not have access to the requested workspace.',
        );
      }

      if (
        params.email &&
        (await this.hasPendingInvitationForEmail(params.email))
      ) {
        return undefined;
      }

      const label = params.fullName
        ? `${params.fullName}'s Portfolio`
        : params.email
          ? `${params.email.split('@')[0]}'s Portfolio`
          : 'My Property Portfolio';

      await this.ensureOwnerMember({
        organizationId: params.fallbackOrgId,
        organizationName: label,
        userId: params.userId,
        email: params.email,
        fullName: params.fullName,
      });

      workspaces = await this.listUserWorkspaces(params.userId, params.email);
    }

    if (params.requestedOrgId) {
      const match = workspaces.find(
        (w) => w.organizationId === params.requestedOrgId,
      );
      if (!match) {
        throw new ForbiddenException(
          'You do not have access to the requested workspace.',
        );
      }
      return match;
    }

    return (
      workspaces.find((w) => w.organizationId === params.fallbackOrgId) ??
      workspaces[0]
    );
  }

  async updateOrganizationConfig(
    organizationId: string,
    updates: {
      name?: string;
      enabledModules?: AppModuleKey[];
      onboardingPreset?: OnboardingPreset;
      onboardingCompleted?: boolean;
    },
  ): Promise<void> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (updates.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(updates.name.trim());
    }
    if (updates.enabledModules !== undefined) {
      const valid = updates.enabledModules.filter((m) =>
        ALL_APP_MODULES.includes(m),
      );
      fields.push(`enabled_modules = $${idx++}::jsonb`);
      values.push(JSON.stringify(valid));
    }
    if (updates.onboardingPreset !== undefined) {
      fields.push(`onboarding_preset = $${idx++}`);
      values.push(updates.onboardingPreset);
    }
    if (updates.onboardingCompleted !== undefined) {
      fields.push(`onboarding_completed = $${idx++}`);
      values.push(updates.onboardingCompleted);
    }

    if (fields.length === 0) return;

    fields.push('updated_at = CURRENT_TIMESTAMP');
    values.push(organizationId);

    await this.db.tenantQuery(
      organizationId,
      `UPDATE organizations SET ${fields.join(', ')} WHERE id = $${idx};`,
      values,
    );
  }

  async getTaxProfile(organizationId: string): Promise<OrganizationTaxProfile> {
    const res = await this.db.tenantQuery<{
      organizationId: string;
      organizationName: string;
      taxRegistrationNumber: string | null;
      taxLegalName: string | null;
      taxAddress: string | null;
      taxStateName: string | null;
    }>(
      organizationId,
      `SELECT
        id AS "organizationId",
        name AS "organizationName",
        tax_registration_number AS "taxRegistrationNumber",
        tax_legal_name AS "taxLegalName",
        tax_address AS "taxAddress",
        tax_state_name AS "taxStateName"
       FROM public.organizations
       WHERE id = $1
       LIMIT 1;`,
      [organizationId],
    );
    const row = res.rows[0];
    return {
      organizationId: row?.organizationId ?? organizationId,
      organizationName: row?.organizationName ?? 'Workspace',
      taxRegistrationNumber: row?.taxRegistrationNumber ?? null,
      taxLegalName: row?.taxLegalName ?? null,
      taxAddress: row?.taxAddress ?? null,
      taxStateName: row?.taxStateName ?? null,
    };
  }

  async updateTaxProfile(
    organizationId: string,
    updates: {
      taxRegistrationNumber?: string | null;
      taxLegalName?: string | null;
      taxAddress?: string | null;
      taxStateName?: string | null;
    },
  ): Promise<OrganizationTaxProfile> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (updates.taxRegistrationNumber !== undefined) {
      const normalized =
        updates.taxRegistrationNumber?.trim().toUpperCase() || null;
      if (normalized && !/^[A-Z0-9-]{6,32}$/.test(normalized)) {
        throw new BadRequestException(
          'Tax registration number must be 6-32 uppercase alphanumeric characters.',
        );
      }
      fields.push(`tax_registration_number = $${idx++}`);
      values.push(normalized);
    }
    if (updates.taxLegalName !== undefined) {
      fields.push(`tax_legal_name = $${idx++}`);
      values.push(updates.taxLegalName?.trim() || null);
    }
    if (updates.taxAddress !== undefined) {
      fields.push(`tax_address = $${idx++}`);
      values.push(updates.taxAddress?.trim() || null);
    }
    if (updates.taxStateName !== undefined) {
      fields.push(`tax_state_name = $${idx++}`);
      values.push(updates.taxStateName?.trim() || null);
    }

    if (fields.length > 0) {
      fields.push('updated_at = CURRENT_TIMESTAMP');
      values.push(organizationId);
      await this.db.tenantQuery(
        organizationId,
        `UPDATE public.organizations SET ${fields.join(', ')} WHERE id = $${idx};`,
        values,
      );
    }

    return this.getTaxProfile(organizationId);
  }

  async getMembershipProfile(
    organizationId: string,
    userId: string,
  ): Promise<MembershipProfile | undefined> {
    const res = await this.db.tenantQuery<MembershipProfile>(
      organizationId,
      `SELECT o.name AS "organizationName", m.role AS "memberRole"
       FROM organizations o
       LEFT JOIN organization_members m
         ON m.organization_id = o.id AND m.user_id = $2
       WHERE o.id = $1
       LIMIT 1;`,
      [organizationId, userId],
    );
    return res.rows[0];
  }
}
