import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { createClient } from '@supabase/supabase-js';
import type { PaginatedResult } from '../common/types.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import {
  limitsForDualPlans,
  resolveAuditRetentionPolicy,
  resolveOrgPlan,
  type EffectiveAuditRetention,
  type OrgPlan,
  type PlanLimits,
} from '../quotas/quota.constants.js';
import { TwoFactorService } from '../two-factor/two-factor.service.js';
import type {
  PurgeOrganizationDto,
  UpdateOrganizationQuotaDto,
} from './dto/admin-organizations.dto.js';

export interface PurgeOrganizationResult {
  purgedOrganizationId: string;
  purgedOrganizationName: string;
  storageObjectsAttempted: number;
  storageObjectsDeleted: number;
  storageWarnings: string[];
  orphanUserIdsCount: number;
  authUsersDeleted: number;
  authUserWarnings: string[];
}

interface PurgeStorageRef {
  bucketName: string;
  objectPath: string;
}

const SUPABASE_ADMIN_TIMEOUT_MS = 15_000;

function encodeStoragePath(objectPath: string): string {
  return objectPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export interface AdminOrganization {
  id: string;
  name: string;
  plan: OrgPlan;
  propertyPlan: OrgPlan;
  posPlan: OrgPlan;
  billingExempt: boolean;
  auditRetention: EffectiveAuditRetention;
  limits: PlanLimits;
  usage: {
    properties: number;
    spaces: number;
    seats: number;
    posOrdersPerMonth: number;
  };
  createdAt: string;
  /** Latest recorded record change (property/space update or POS order), if any. */
  lastActiveAt: string | null;
}

export interface AdminOrganizationRow {
  id: string;
  name: string;
  plan: string | null;
  propertyPlan?: string | null;
  posPlan?: string | null;
  billingExempt: boolean | null;
  auditRetentionDays?: number | null;
  createdAt: string | Date;
  lastActiveAt: string | Date | null;
  propertyCount: number;
  spaceCount: number;
  seatCount: number;
  posOrderCount: number;
}

/** Asia/Kolkata calendar-month window; mirrors QuotasService POS counting. */
const POS_MONTH_WINDOW = `(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
const POS_MONTH_NEXT = `((date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month') AT TIME ZONE 'Asia/Kolkata')`;

export const ADMIN_ORG_SELECT = `
  SELECT
    o.id,
    o.name,
    o.plan,
    o.property_plan AS "propertyPlan",
    o.pos_plan AS "posPlan",
    o.billing_exempt AS "billingExempt",
    o.audit_retention_days AS "auditRetentionDays",
    o.created_at AS "createdAt",
    (SELECT MAX(ts) FROM (
      (SELECT MAX(p.updated_at) AS ts FROM properties p WHERE p.organization_id = o.id)
      UNION ALL (SELECT MAX(s.updated_at) AS ts FROM spaces s WHERE s.organization_id = o.id)
      UNION ALL (SELECT MAX(so.created_at) AS ts FROM sales_orders so WHERE so.organization_id = o.id)
    ) latest_activity) AS "lastActiveAt",
    (SELECT COUNT(*)::int FROM properties p
      WHERE p.organization_id = o.id AND p.status != 'inactive') AS "propertyCount",
    (SELECT COUNT(*)::int FROM spaces s
      WHERE s.organization_id = o.id AND s.status != 'inactive') AS "spaceCount",
    (SELECT COUNT(*)::int FROM organization_members m
      WHERE m.organization_id = o.id AND m.status = 'active') AS "seatCount",
    (SELECT COUNT(*)::int FROM sales_orders so
      WHERE so.organization_id = o.id AND so.status = 'COMPLETED'
        AND so.created_at >= ${POS_MONTH_WINDOW}
        AND so.created_at < ${POS_MONTH_NEXT}) AS "posOrderCount"
  FROM organizations o`;

/**
 * Platform-admin organization & quota console queries (P1.4 partial).
 * Every query runs under the platform-admin RLS context; controllers
 * gate this service with PlatformAdminGuard, so workspace users can
 * never read other organizations or change plan/exempt flags.
 */
@Injectable()
export class AdminOrganizationsService {
  private readonly logger = new Logger(AdminOrganizationsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly twoFactor: TwoFactorService,
    @Optional() private readonly config?: AppConfigService,
  ) {}

  private mapRow(row: AdminOrganizationRow): AdminOrganization {
    const propertyPlan = resolveOrgPlan(row.propertyPlan ?? row.plan);
    const posPlan = resolveOrgPlan(row.posPlan ?? row.plan);
    const plan = resolveOrgPlan(row.plan ?? propertyPlan);
    const billingExempt = row.billingExempt === true;
    const globalMaxDays =
      this.config?.get('audit', { infer: true })?.globalMaxRetentionDays ?? 365;
    const auditRetention = resolveAuditRetentionPolicy({
      propertyPlan,
      posPlan,
      billingExempt,
      configuredDays:
        row.auditRetentionDays !== null && row.auditRetentionDays !== undefined
          ? Number(row.auditRetentionDays)
          : null,
      globalMaxDays,
    });
    return {
      id: row.id,
      name: row.name,
      plan,
      propertyPlan,
      posPlan,
      billingExempt,
      auditRetention,
      limits: limitsForDualPlans(propertyPlan, posPlan, billingExempt),
      usage: {
        properties: row.propertyCount,
        spaces: row.spaceCount,
        seats: row.seatCount,
        posOrdersPerMonth: row.posOrderCount,
      },
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : String(row.createdAt),
      lastActiveAt:
        row.lastActiveAt instanceof Date
          ? row.lastActiveAt.toISOString()
          : row.lastActiveAt
            ? String(row.lastActiveAt)
            : null,
    };
  }

  async listOrganizations(options: {
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<AdminOrganization>> {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    const requestedPage = Math.max(options.page ?? 1, 1);
    const params: unknown[] = [];
    const where = options.search
      ? 'WHERE o.name ILIKE $1 OR o.id ILIKE $1'
      : '';
    if (options.search) params.push(`%${options.search}%`);

    const countRes = await this.db.userContextQuery<{ total: number }>(
      { platformAdmin: true },
      `SELECT COUNT(*)::int AS total FROM organizations o ${where};`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * limit;

    const res = await this.db.userContextQuery<AdminOrganizationRow>(
      { platformAdmin: true },
      `${ADMIN_ORG_SELECT} ${where}
       ORDER BY o.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
      [...params, limit, offset],
    );

    return {
      items: res.rows.map((row) => this.mapRow(row)),
      total,
      page,
      limit,
      totalPages,
    };
  }

  async updateQuota(
    orgId: string,
    dto: UpdateOrganizationQuotaDto,
    admin?: AuthenticatedUser,
  ): Promise<AdminOrganization> {
    if (
      dto.plan === undefined &&
      dto.propertyPlan === undefined &&
      dto.posPlan === undefined &&
      dto.billingExempt === undefined &&
      dto.auditRetentionDays === undefined
    ) {
      throw new BadRequestException(
        'Provide at least one of propertyPlan, posPlan, plan, billingExempt, or auditRetentionDays.',
      );
    }

    const globalMaxDays =
      this.config?.get('audit', { infer: true })?.globalMaxRetentionDays ?? 365;
    if (
      dto.auditRetentionDays !== undefined &&
      dto.auditRetentionDays !== null &&
      dto.auditRetentionDays > globalMaxDays
    ) {
      throw new BadRequestException(
        `auditRetentionDays cannot exceed the global ceiling (${globalMaxDays} days).`,
      );
    }

    const sets: string[] = [];
    const params: unknown[] = [orgId];
    const nextPropertyPlan = dto.propertyPlan ?? dto.plan;
    const nextPosPlan = dto.posPlan ?? dto.plan;
    const nextLegacyPlan = dto.plan ?? dto.propertyPlan;

    if (nextLegacyPlan !== undefined) {
      params.push(nextLegacyPlan);
      sets.push(`plan = $${params.length}`);
    }
    if (nextPropertyPlan !== undefined) {
      params.push(nextPropertyPlan);
      sets.push(`property_plan = $${params.length}`);
    }
    if (nextPosPlan !== undefined) {
      params.push(nextPosPlan);
      sets.push(`pos_plan = $${params.length}`);
    }
    if (dto.billingExempt !== undefined) {
      params.push(dto.billingExempt);
      sets.push(`billing_exempt = $${params.length}`);
    }
    if (dto.auditRetentionDays !== undefined) {
      params.push(dto.auditRetentionDays);
      sets.push(`audit_retention_days = $${params.length}`);
    }
    params.push(orgId);

    // Before-read, update, re-read, and audit row commit atomically so the
    // recorded before/after values always describe the change that landed.
    return this.db.userContextTransaction<AdminOrganization>(
      { platformAdmin: true },
      async (client) => {
        const beforeRes = await client.query<{
          plan: string | null;
          propertyPlan: string | null;
          posPlan: string | null;
          billingExempt: boolean | null;
          auditRetentionDays?: number | null;
        }>(
          `SELECT plan, property_plan AS "propertyPlan", pos_plan AS "posPlan",
                  billing_exempt AS "billingExempt",
                  audit_retention_days AS "auditRetentionDays"
           FROM organizations
           WHERE id = $1
           LIMIT 1;`,
          [orgId],
        );
        const beforeRow = beforeRes.rows[0];
        if (!beforeRow) {
          throw new NotFoundException(`Organization '${orgId}' not found.`);
        }

        const updated = await client.query<{ id: string }>(
          `UPDATE organizations SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
           WHERE id = $${params.length}
           RETURNING id;`,
          params,
        );
        if (!updated.rows[0]) {
          throw new NotFoundException(`Organization '${orgId}' not found.`);
        }

        const res = await client.query<AdminOrganizationRow>(
          `${ADMIN_ORG_SELECT} WHERE o.id = $1 LIMIT 1;`,
          [orgId],
        );
        const result = this.mapRow(res.rows[0]);

        const beforeMeta: Record<string, unknown> = {
          plan: resolveOrgPlan(beforeRow.plan ?? beforeRow.propertyPlan),
          propertyPlan: resolveOrgPlan(
            beforeRow.propertyPlan ?? beforeRow.plan,
          ),
          posPlan: resolveOrgPlan(beforeRow.posPlan ?? beforeRow.plan),
          billingExempt: beforeRow.billingExempt === true,
        };
        const afterMeta: Record<string, unknown> = {
          plan: result.plan,
          propertyPlan: result.propertyPlan,
          posPlan: result.posPlan,
          billingExempt: result.billingExempt,
        };
        if (dto.auditRetentionDays !== undefined) {
          beforeMeta.auditRetentionDays = beforeRow.auditRetentionDays ?? null;
          afterMeta.auditRetentionDays = result.auditRetention.configuredDays;
        }

        await this.audit.record({
          category: 'admin',
          action: 'admin.organization.quota_updated',
          organizationId: orgId,
          user: admin ?? null,
          platformAdmin: true,
          client,
          resourceType: 'organization',
          resourceId: orgId,
          metadata: {
            before: beforeMeta,
            after: afterMeta,
          },
        });

        return result;
      },
    );
  }

  async purgeWorkspace(
    orgId: string,
    dto: PurgeOrganizationDto,
    admin?: AuthenticatedUser,
  ): Promise<PurgeOrganizationResult> {
    if (!admin) {
      throw new UnauthorizedException(
        'Platform administrator authentication required.',
      );
    }
    if (admin.impersonation) {
      throw new ForbiddenException(
        'Cannot purge workspaces while impersonating a customer.',
      );
    }
    if (orgId === admin.organizationId) {
      throw new ConflictException(
        'Switch to another workspace before purging this organization.',
      );
    }
    if (dto.confirmOrganizationId.trim() !== orgId) {
      throw new BadRequestException(
        'Confirmation organization ID does not match the target workspace.',
      );
    }

    const reason = dto.reason.trim();
    if (!reason) {
      throw new BadRequestException('A termination/purge reason is required.');
    }

    const orgLookup = await this.db.userContextQuery<{
      id: string;
      name: string;
      billingExempt: boolean | null;
    }>(
      { platformAdmin: true },
      `SELECT id, name, billing_exempt AS "billingExempt"
       FROM public.organizations
       WHERE id = $1
       LIMIT 1;`,
      [orgId],
    );
    const orgRow = orgLookup.rows[0];
    if (!orgRow) {
      throw new NotFoundException(`Organization '${orgId}' not found.`);
    }
    if (orgRow.billingExempt === true && dto.allowBillingExempt !== true) {
      throw new ConflictException(
        'Billing-exempt workspaces require explicit confirmation override to purge.',
      );
    }

    // Require a fresh 6-digit TOTP or recovery code directly on this call.
    const stepUp = await this.twoFactor.verifyStepUpCode(
      admin,
      dto.totpCode,
      dto.recoveryCode,
    );

    const platformCfg = this.config?.get('platform', { infer: true });
    const protectedUserIds = Array.from(
      new Set([admin.userId, ...(platformCfg?.adminUserIds ?? [])]),
    );

    const purged = await this.db.userContextTransaction<{
      deletedName: string;
      orphanUserIds: string[];
      storageObjects: PurgeStorageRef[];
    }>({ platformAdmin: true }, async (client) => {
      const purgeRes = await client.query<{
        deleted_organization_id: string;
        deleted_organization_name: string;
        orphan_user_ids: string[] | null;
        storage_objects: PurgeStorageRef[] | null;
      }>(
        `SELECT
           deleted_organization_id,
           deleted_organization_name,
           orphan_user_ids,
           storage_objects
         FROM public.purge_organization_workspace($1, $2, $3);`,
        [admin.userId, orgId, protectedUserIds],
      );
      const row = purgeRes.rows[0];
      if (!row) {
        throw new NotFoundException(`Organization '${orgId}' not found.`);
      }

      const storageObjects = Array.isArray(row.storage_objects)
        ? row.storage_objects.filter((item): item is PurgeStorageRef =>
            Boolean(item?.bucketName && item?.objectPath),
          )
        : [];
      const orphanUserIds = Array.isArray(row.orphan_user_ids)
        ? row.orphan_user_ids.filter(Boolean)
        : [];

      await this.audit.record({
        client,
        category: 'admin',
        action: 'admin.organization.purged',
        organizationId: null,
        user: admin,
        platformAdmin: true,
        resourceType: 'organization',
        resourceId: orgId,
        metadata: {
          organizationName: row.deleted_organization_name,
          reason,
          billingExempt: orgRow.billingExempt === true,
          twoFactorMethod: stepUp.method,
          storageObjectsCount: storageObjects.length,
          orphanUserIdsCount: orphanUserIds.length,
          deleteOrphanAuthUsers: dto.deleteOrphanAuthUsers === true,
        },
      });

      return {
        deletedName: row.deleted_organization_name,
        orphanUserIds,
        storageObjects,
      };
    });

    const authCfg = this.config?.get('auth', { infer: true });
    const supabaseUrl = authCfg?.supabaseUrl?.replace(/\/+$/, '') ?? '';
    const secretKey = authCfg?.secretKey ?? '';

    let storageObjectsDeleted = 0;
    const storageWarnings: string[] = [];
    if (purged.storageObjects.length > 0) {
      if (!supabaseUrl || !secretKey) {
        storageWarnings.push(
          'SUPABASE_URL / SUPABASE_SECRET_KEY not configured; Storage files were not removed automatically.',
        );
      } else {
        const storage = createClient(supabaseUrl, secretKey, {
          auth: { persistSession: false },
          global: { headers: { apikey: secretKey } },
        }).storage;
        for (const obj of purged.storageObjects) {
          try {
            const controller = new AbortController();
            const timeout = setTimeout(
              () => controller.abort(),
              SUPABASE_ADMIN_TIMEOUT_MS,
            );
            const res = await storage
              .from(obj.bucketName)
              .remove([encodeStoragePath(obj.objectPath)])
              .then(() => ({ error: null }))
              .catch((error) => ({ error }))
              .finally(() => clearTimeout(timeout));
            if (!res.error) {
              storageObjectsDeleted += 1;
            } else {
              storageWarnings.push(
                `${obj.bucketName}/${obj.objectPath}: ${res.error?.message ?? String(res.error)}`,
              );
            }
          } catch (error) {
            storageWarnings.push(
              `${obj.bucketName}/${obj.objectPath}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }
    }

    let authUsersDeleted = 0;
    const authUserWarnings: string[] = [];
    if (dto.deleteOrphanAuthUsers === true && purged.orphanUserIds.length > 0) {
      if (!supabaseUrl || !secretKey) {
        authUserWarnings.push(
          'SUPABASE_URL / SUPABASE_SECRET_KEY not configured; Supabase Auth users were not deleted.',
        );
      } else {
        const auth = createClient(supabaseUrl, secretKey, {
          auth: { persistSession: false },
          global: { headers: { apikey: secretKey } },
        }).auth;
        const protectedSet = new Set(protectedUserIds);
        for (const uid of purged.orphanUserIds) {
          if (protectedSet.has(uid)) continue;
          try {
            const controller = new AbortController();
            const timeout = setTimeout(
              () => controller.abort(),
              SUPABASE_ADMIN_TIMEOUT_MS,
            );
            const res = await auth.admin
              .deleteUser(uid)
              .then(() => ({ error: null }))
              .catch((error) => ({ error }))
              .finally(() => clearTimeout(timeout));
            if (!res.error) {
              authUsersDeleted += 1;
            } else {
              authUserWarnings.push(
                `Auth user ${uid}: ${res.error?.message ?? String(res.error)}`,
              );
            }
          } catch (error) {
            authUserWarnings.push(
              `Auth user ${uid}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }
    }

    if (storageWarnings.length > 0 || authUserWarnings.length > 0) {
      this.logger.warn(
        `Workspace purge ${orgId} completed with cleanup warnings: storage=${storageWarnings.length}, auth=${authUserWarnings.length}`,
      );
    }

    return {
      purgedOrganizationId: orgId,
      purgedOrganizationName: purged.deletedName,
      storageObjectsAttempted: purged.storageObjects.length,
      storageObjectsDeleted,
      storageWarnings,
      orphanUserIdsCount: purged.orphanUserIds.length,
      authUsersDeleted,
      authUserWarnings,
    };
  }
}
