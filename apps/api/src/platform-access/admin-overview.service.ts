import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { PaginatedResult } from '../common/types.js';
import type { FunnelEventName } from '../funnel/funnel.types.js';
import {
  limitsForDualPlans,
  resolveOrgPlan,
} from '../quotas/quota.constants.js';
import {
  ADMIN_ORG_SELECT,
  type AdminOrganizationRow,
} from './admin-organizations.service.js';

export interface ActivationFunnelSummary {
  signupApproved: number;
  onboardingCompleted: number;
  demoSeeded: number;
  firstPropertyOrBusiness: number;
  firstCatalogOrLease: number;
  firstRentOrSale: number;
}

export interface AdminFunnelOrganization {
  organizationId: string;
  organizationName: string;
  onboardingPreset: string | null;
  demoSeededAt: string | null;
  createdAt: string;
  milestones: Partial<Record<FunnelEventName, string>>;
}

export interface AdminFunnelResponse {
  generatedAt: string;
  summary: ActivationFunnelSummary;
  organizations: PaginatedResult<AdminFunnelOrganization>;
}

export interface AdminOverview {
  generatedAt: string;
  organizations: {
    total: number;
    byPlan: { free: number; starter: number; pro: number };
    billingExempt: number;
    createdLast30Days: number;
  };
  /** Signup-approval funnel (P1.1 billing will add trial/MRR here). */
  accounts: { pending: number; approved: number; revoked: number };
  platformTotals: {
    properties: number;
    spaces: number;
    activeSeats: number;
    posOrdersThisMonth: number;
    databaseSizeBytes: number;
  };
  /** Organizations with at least one record per operational module. */
  moduleAdoption: {
    rentals: number;
    lodge: number;
    dormitory: number;
    pos: number;
  };
  quotaRisk: {
    organizationsAtLimit: number;
    byResource: {
      properties: number;
      spaces: number;
      seats: number;
      posOrdersPerMonth: number;
    };
  };
  activationFunnel: ActivationFunnelSummary;
}

interface OrgAggregateRow {
  total: number;
  createdLast30Days: number;
  billingExempt: number;
  free: number;
  starter: number;
  pro: number;
}

/** Asia/Kolkata month window; mirrors QuotasService POS counting. */
const POS_MONTH_WINDOW = `(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
const POS_MONTH_NEXT = `((date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month') AT TIME ZONE 'Asia/Kolkata')`;

/**
 * Platform-wide aggregates for the superadmin overview (P1.4).
 * All queries run under the platform-admin RLS context after
 * PlatformAdminGuard. MRR/trial conversion intentionally absent:
 * no billing/subscription data exists until P1.1, so the overview
 * reports plan mix and the approval funnel instead of invented revenue.
 */
@Injectable()
export class AdminOverviewService {
  constructor(private readonly db: DatabaseService) {}

  private async queryAll<T extends object>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const res = await this.db.userContextQuery<T>(
      { platformAdmin: true },
      sql,
      params,
    );
    return res.rows;
  }

  private async getActivationFunnelSummary(): Promise<ActivationFunnelSummary> {
    const rows = await this.queryAll<ActivationFunnelSummary>(
      `SELECT
         COUNT(DISTINCT organization_id) FILTER (WHERE event_name = 'signup_approved')::int AS "signupApproved",
         COUNT(DISTINCT organization_id) FILTER (WHERE event_name = 'onboarding_completed')::int AS "onboardingCompleted",
         COUNT(DISTINCT organization_id) FILTER (WHERE event_name = 'demo_seeded')::int AS "demoSeeded",
         COUNT(DISTINCT organization_id) FILTER (WHERE event_name IN ('first_property_created', 'first_business_created'))::int AS "firstPropertyOrBusiness",
         COUNT(DISTINCT organization_id) FILTER (WHERE event_name IN ('first_tenant_or_lease_created', 'first_pos_product_created'))::int AS "firstCatalogOrLease",
         COUNT(DISTINCT organization_id) FILTER (WHERE event_name IN ('first_rent_payment_recorded', 'first_pos_checkout_completed'))::int AS "firstRentOrSale"
       FROM public.activation_funnel_events;`,
    );
    return (
      rows[0] ?? {
        signupApproved: 0,
        onboardingCompleted: 0,
        demoSeeded: 0,
        firstPropertyOrBusiness: 0,
        firstCatalogOrLease: 0,
        firstRentOrSale: 0,
      }
    );
  }

  async getOverview(): Promise<AdminOverview> {
    const [
      orgAgg,
      accountRows,
      totals,
      adoptionRows,
      dbSizeRows,
      orgRows,
      activationFunnel,
    ] = await Promise.all([
      this.queryAll<OrgAggregateRow>(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS "createdLast30Days",
           COUNT(*) FILTER (WHERE billing_exempt)::int AS "billingExempt",
           COUNT(*) FILTER (WHERE property_plan = 'free')::int AS free,
           COUNT(*) FILTER (WHERE property_plan = 'starter')::int AS starter,
           COUNT(*) FILTER (WHERE property_plan = 'pro')::int AS pro
         FROM organizations;`,
      ),
      this.queryAll<{ status: string; cnt: number }>(
        `SELECT status, COUNT(*)::int AS cnt
         FROM account_approvals GROUP BY status;`,
      ),
      this.queryAll<{
        properties: number;
        spaces: number;
        activeSeats: number;
        posOrdersThisMonth: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM properties WHERE status != 'inactive') AS properties,
           (SELECT COUNT(*)::int FROM spaces WHERE status != 'inactive') AS spaces,
           (SELECT COUNT(*)::int FROM organization_members WHERE status = 'active') AS "activeSeats",
           (SELECT COUNT(*)::int FROM sales_orders
             WHERE status = 'COMPLETED'
               AND created_at >= ${POS_MONTH_WINDOW}
               AND created_at < ${POS_MONTH_NEXT}) AS "posOrdersThisMonth";`,
      ),
      this.queryAll<{
        rentals: number;
        lodge: number;
        dormitory: number;
        pos: number;
      }>(
        `SELECT
           (SELECT COUNT(DISTINCT organization_id)::int FROM tenants) AS rentals,
           (SELECT COUNT(DISTINCT organization_id)::int FROM lodge_reservations) AS lodge,
           (SELECT COUNT(DISTINCT organization_id)::int FROM dorm_allocations) AS dormitory,
           (SELECT COUNT(DISTINCT organization_id)::int FROM sales_orders) AS pos;`,
      ),
      this.queryAll<{ bytes: string }>(
        `SELECT pg_database_size(current_database()) AS bytes;`,
      ),
      this.queryAll<AdminOrganizationRow>(`${ADMIN_ORG_SELECT};`),
      this.getActivationFunnelSummary(),
    ]);

    const org = orgAgg[0];
    const accounts = { pending: 0, approved: 0, revoked: 0 };
    for (const row of accountRows) {
      if (row.status === 'pending') accounts.pending = row.cnt;
      else if (row.status === 'approved') accounts.approved = row.cnt;
      else if (row.status === 'revoked') accounts.revoked = row.cnt;
    }

    const quotaRisk: AdminOverview['quotaRisk'] = {
      organizationsAtLimit: 0,
      byResource: { properties: 0, spaces: 0, seats: 0, posOrdersPerMonth: 0 },
    };
    for (const row of orgRows) {
      const billingExempt = row.billingExempt === true;
      const propertyPlan = resolveOrgPlan(row.propertyPlan ?? row.plan);
      const posPlan = resolveOrgPlan(row.posPlan ?? row.plan);
      const limits = limitsForDualPlans(propertyPlan, posPlan, billingExempt);
      const used = {
        properties: row.propertyCount,
        spaces: row.spaceCount,
        seats: row.seatCount,
        posOrdersPerMonth: row.posOrderCount,
      };
      let atLimit = false;
      for (const resource of Object.keys(used) as Array<keyof typeof used>) {
        const limit = limits[resource];
        if (limit !== null && used[resource] >= limit) {
          quotaRisk.byResource[resource] += 1;
          atLimit = true;
        }
      }
      if (atLimit) quotaRisk.organizationsAtLimit += 1;
    }

    return {
      generatedAt: new Date().toISOString(),
      organizations: {
        total: org?.total ?? 0,
        byPlan: {
          free: org?.free ?? 0,
          starter: org?.starter ?? 0,
          pro: org?.pro ?? 0,
        },
        billingExempt: org?.billingExempt ?? 0,
        createdLast30Days: org?.createdLast30Days ?? 0,
      },
      accounts,
      platformTotals: {
        properties: totals[0]?.properties ?? 0,
        spaces: totals[0]?.spaces ?? 0,
        activeSeats: totals[0]?.activeSeats ?? 0,
        posOrdersThisMonth: totals[0]?.posOrdersThisMonth ?? 0,
        databaseSizeBytes: Number(dbSizeRows[0]?.bytes ?? 0),
      },
      moduleAdoption: {
        rentals: adoptionRows[0]?.rentals ?? 0,
        lodge: adoptionRows[0]?.lodge ?? 0,
        dormitory: adoptionRows[0]?.dormitory ?? 0,
        pos: adoptionRows[0]?.pos ?? 0,
      },
      quotaRisk,
      activationFunnel,
    };
  }

  async getFunnel(
    options: {
      page?: number;
      limit?: number;
    } = {},
  ): Promise<AdminFunnelResponse> {
    const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
    const requestedPage = Math.max(options.page ?? 1, 1);

    const [summary, countRows] = await Promise.all([
      this.getActivationFunnelSummary(),
      this.queryAll<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM public.organizations;`,
      ),
    ]);

    const total = countRows[0]?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * limit;

    const orgRows = await this.queryAll<{
      organizationId: string;
      organizationName: string;
      onboardingPreset: string | null;
      demoSeededAt: string | Date | null;
      createdAt: string | Date;
    }>(
      `SELECT
         id AS "organizationId",
         name AS "organizationName",
         onboarding_preset AS "onboardingPreset",
         demo_seeded_at AS "demoSeededAt",
         created_at AS "createdAt"
       FROM public.organizations
       ORDER BY created_at DESC
       LIMIT $1 OFFSET $2;`,
      [limit, offset],
    );

    const orgIds = orgRows.map((o) => o.organizationId);
    const milestoneMap = new Map<
      string,
      Partial<Record<FunnelEventName, string>>
    >();
    if (orgIds.length > 0) {
      const events = await this.queryAll<{
        organizationId: string;
        eventName: FunnelEventName;
        occurredAt: string | Date;
      }>(
        `SELECT
           organization_id AS "organizationId",
           event_name AS "eventName",
           occurred_at AS "occurredAt"
         FROM public.activation_funnel_events
         WHERE organization_id = ANY($1::varchar[])
         ORDER BY occurred_at ASC;`,
        [orgIds],
      );
      for (const ev of events) {
        const entry = milestoneMap.get(ev.organizationId) ?? {};
        entry[ev.eventName] =
          ev.occurredAt instanceof Date
            ? ev.occurredAt.toISOString()
            : String(ev.occurredAt);
        milestoneMap.set(ev.organizationId, entry);
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      summary,
      organizations: {
        items: orgRows.map((o) => ({
          organizationId: o.organizationId,
          organizationName: o.organizationName,
          onboardingPreset: o.onboardingPreset ?? null,
          demoSeededAt: o.demoSeededAt
            ? o.demoSeededAt instanceof Date
              ? o.demoSeededAt.toISOString()
              : String(o.demoSeededAt)
            : null,
          createdAt:
            o.createdAt instanceof Date
              ? o.createdAt.toISOString()
              : String(o.createdAt),
          milestones: milestoneMap.get(o.organizationId) ?? {},
        })),
        total,
        page,
        limit,
        totalPages,
      },
    };
  }
}
