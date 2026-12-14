import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PaginatedResult } from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import {
  limitsForDualPlans,
  resolveOrgPlan,
  type OrgPlan,
  type PlanLimits,
} from '../quotas/quota.constants.js';
import type { UpdateOrganizationQuotaDto } from './dto/admin-organizations.dto.js';

export interface AdminOrganization {
  id: string;
  name: string;
  plan: OrgPlan;
  propertyPlan: OrgPlan;
  posPlan: OrgPlan;
  billingExempt: boolean;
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
  constructor(private readonly db: DatabaseService) {}

  private mapRow(row: AdminOrganizationRow): AdminOrganization {
    const propertyPlan = resolveOrgPlan(row.propertyPlan ?? row.plan);
    const posPlan = resolveOrgPlan(row.posPlan ?? row.plan);
    const plan = resolveOrgPlan(row.plan ?? propertyPlan);
    const billingExempt = row.billingExempt === true;
    return {
      id: row.id,
      name: row.name,
      plan,
      propertyPlan,
      posPlan,
      billingExempt,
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
  ): Promise<AdminOrganization> {
    if (
      dto.plan === undefined &&
      dto.propertyPlan === undefined &&
      dto.posPlan === undefined &&
      dto.billingExempt === undefined
    ) {
      throw new BadRequestException(
        'Provide at least one of propertyPlan, posPlan, plan, or billingExempt.',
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
    params.push(orgId);

    const updated = await this.db.userContextQuery<{ id: string }>(
      { platformAdmin: true },
      `UPDATE organizations SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${params.length}
       RETURNING id;`,
      params,
    );
    if (!updated.rows[0]) {
      throw new NotFoundException(`Organization '${orgId}' not found.`);
    }

    const res = await this.db.userContextQuery<AdminOrganizationRow>(
      { platformAdmin: true },
      `${ADMIN_ORG_SELECT} WHERE o.id = $1 LIMIT 1;`,
      [orgId],
    );
    return this.mapRow(res.rows[0]);
  }
}
