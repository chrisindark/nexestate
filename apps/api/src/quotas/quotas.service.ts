import { Injectable } from '@nestjs/common';
import type pg from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { QuotaExceededException } from './quota-exceeded.exception.js';
import {
  isKnownOrgPlan,
  limitsForDualPlans,
  planForResource,
  resolveOrgPlan,
  type OrgPlan,
  type PlanLimits,
  type ProductKey,
  type QuotaResource,
} from './quota.constants.js';

export interface OrgQuotaContext {
  /** Legacy/primary tier key retained for backwards compatibility. */
  plan: OrgPlan;
  propertyPlan: OrgPlan;
  posPlan: OrgPlan;
  billingExempt: boolean;
  limits: PlanLimits;
}

export interface ResourceUsage {
  used: number | null;
  limit: number | null;
}

export interface OrgUsage {
  plan: OrgPlan;
  propertyPlan: OrgPlan;
  posPlan: OrgPlan;
  billingExempt: boolean;
  limits: PlanLimits;
  usage: {
    properties: ResourceUsage;
    spaces: ResourceUsage;
    seats: ResourceUsage & { pendingInvites: number };
    posOrdersPerMonth: ResourceUsage & { month: string };
    storageMb: ResourceUsage & { tracked: boolean; usedBytes?: number };
  };
}

export interface ProductEntitlementTarget {
  plan?: string | null;
  propertyPlan?: string | null;
  posPlan?: string | null;
  billingExempt?: boolean | null;
  trialExpired?: boolean | null;
}

interface PlanRow {
  plan: string | null;
  propertyPlan?: string | null;
  posPlan?: string | null;
  billingExempt: boolean | null;
}

interface CountRow {
  cnt: number;
}

/** Asia/Kolkata calendar-month window for monthly quotas (POS orders). */
const POS_MONTH_WINDOW = `(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
const POS_MONTH_NEXT = `((date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month') AT TIME ZONE 'Asia/Kolkata')`;

const COUNT_SQL: Record<Exclude<QuotaResource, 'storageMb'>, string> = {
  properties: `SELECT COUNT(*)::int AS cnt FROM properties
               WHERE organization_id = $1 AND status != 'inactive'`,
  spaces: `SELECT COUNT(*)::int AS cnt FROM spaces
           WHERE organization_id = $1 AND status != 'inactive'`,
  seats: `SELECT COUNT(*)::int AS cnt FROM organization_members
          WHERE organization_id = $1 AND status = 'active'`,
  posOrdersPerMonth: `SELECT COUNT(*)::int AS cnt FROM sales_orders
                      WHERE organization_id = $1 AND status = 'COMPLETED'
                        AND created_at >= ${POS_MONTH_WINDOW}
                        AND created_at < ${POS_MONTH_NEXT}`,
};

const PENDING_INVITES_SQL = `SELECT COUNT(*)::int AS cnt FROM organization_invitations
                             WHERE organization_id = $1 AND status = 'pending'
                               AND expires_at > now()`;

const STORAGE_BYTES_SQL = `SELECT COALESCE(SUM(byte_size), 0)::bigint AS "usedBytes"
                           FROM public.documents
                           WHERE organization_id = $1
                             AND (
                               status = 'active'
                               OR (status = 'pending_upload' AND created_at > now() - interval '1 hour')
                             )`;

const BYTES_PER_MB = 1024 * 1024;

/**
 * Owns per-organization dual-product plan quotas (P0.3 + P1.1 prep).
 *
 * Enforcement is check-then-insert inside the caller's tenant
 * transaction, serialized per organization+resource with a
 * transaction-scoped advisory lock so concurrent creates cannot slip
 * past the limit. Billing-exempt organizations (founder/co-owners) are
 * unlimited on both products; plans and the exempt flag are read
 * server-side only and are never writable from client requests.
 */
@Injectable()
export class QuotasService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Entitlement check stub for P1.1 billing: reflects DB plan presence and
   * complimentary/trial flags without any payment-provider coupling.
   */
  canUseProduct(
    org: ProductEntitlementTarget | null | undefined,
    product: ProductKey,
  ): boolean {
    if (!org) return false;
    if (org.billingExempt === true) return true;
    if (org.trialExpired === true) return false;

    const rawPlan =
      product === 'pos'
        ? (org.posPlan ?? org.plan)
        : (org.propertyPlan ?? org.plan);
    return isKnownOrgPlan(rawPlan);
  }

  async getQuotaContext(
    orgId: string,
    client?: pg.PoolClient,
  ): Promise<OrgQuotaContext> {
    const sql = `SELECT plan, property_plan AS "propertyPlan", pos_plan AS "posPlan", billing_exempt AS "billingExempt"
                 FROM organizations WHERE id = $1 LIMIT 1;`;
    const res = client
      ? await client.query<PlanRow>(sql, [orgId])
      : await this.db.tenantQuery<PlanRow>(orgId, sql, [orgId]);
    const row = res.rows[0];
    const propertyPlan = resolveOrgPlan(row?.propertyPlan ?? row?.plan);
    const posPlan = resolveOrgPlan(row?.posPlan ?? row?.plan);
    const plan = resolveOrgPlan(row?.plan ?? propertyPlan);
    const billingExempt = row?.billingExempt === true;
    return {
      plan,
      propertyPlan,
      posPlan,
      billingExempt,
      limits: limitsForDualPlans(propertyPlan, posPlan, billingExempt),
    };
  }

  /**
   * Serialize quota checks for one organization+resource for the rest of
   * the caller's transaction. Must be called inside tenantTransaction
   * before assertCanCreate and the INSERT it guards.
   */
  async lockQuotaSlot(
    client: pg.PoolClient,
    orgId: string,
    resource: QuotaResource,
  ): Promise<void> {
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [`quota:${orgId}:${resource}`],
    );
  }

  async countStorageBytes(
    client: pg.PoolClient,
    orgId: string,
  ): Promise<number> {
    const res = await client.query<{ usedBytes: string | number }>(
      STORAGE_BYTES_SQL,
      [orgId],
    );
    return Number(res.rows[0]?.usedBytes ?? 0);
  }

  private async countResource(
    client: pg.PoolClient,
    orgId: string,
    resource: QuotaResource,
  ): Promise<number> {
    if (resource === 'storageMb') {
      const bytes = await this.countStorageBytes(client, orgId);
      return Math.ceil(bytes / BYTES_PER_MB);
    }
    const res = await client.query<CountRow>(COUNT_SQL[resource], [orgId]);
    return res.rows[0]?.cnt ?? 0;
  }

  async assertCanStoreBytes(
    orgId: string,
    additionalBytes: number,
    client: pg.PoolClient,
  ): Promise<void> {
    const ctx = await this.getQuotaContext(orgId, client);
    const limitMb = ctx.limits.storageMb;
    if (limitMb === null) return;

    const usedBytes = await this.countStorageBytes(client, orgId);
    const limitBytes = limitMb * BYTES_PER_MB;
    if (usedBytes + Math.max(0, additionalBytes) > limitBytes) {
      const plan = planForResource('storageMb', ctx);
      throw new QuotaExceededException({
        organizationId: orgId,
        resource: 'storageMb',
        limit: limitMb,
        used: Math.ceil(usedBytes / BYTES_PER_MB),
        plan,
      });
    }
  }

  /**
   * Throw QuotaExceededException when creating one more `resource` would
   * exceed the organization's relevant product plan limit (`propertyPlan`
   * for properties/spaces/seats, `posPlan` for posOrdersPerMonth).
   */
  async assertCanCreate(
    orgId: string,
    resource: QuotaResource,
    client: pg.PoolClient,
    options?: { includePendingInvites?: boolean },
  ): Promise<void> {
    if (resource === 'storageMb') {
      await this.assertCanStoreBytes(orgId, 1, client);
      return;
    }
    const ctx = await this.getQuotaContext(orgId, client);
    const limit = ctx.limits[resource];
    if (limit === null) return;

    let used = await this.countResource(client, orgId, resource);
    if (resource === 'seats' && options?.includePendingInvites) {
      const pending = await client.query<CountRow>(PENDING_INVITES_SQL, [
        orgId,
      ]);
      used += pending.rows[0]?.cnt ?? 0;
    }

    if (used >= limit) {
      const plan = planForResource(resource, ctx);
      // No audit write here: this runs inside the caller's transaction, and
      // the throw rolls it back. HttpExceptionFilter emits `quota.exceeded`
      // after rollback/release, when a pooled connection is available again
      // (production runs with poolMax=1 on Vercel — a nested tenantQuery
      // here would stall until the connection timeout).
      throw new QuotaExceededException({
        organizationId: orgId,
        resource,
        limit,
        used,
        plan,
      });
    }
  }

  async getUsage(orgId: string): Promise<OrgUsage> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const ctx = await this.getQuotaContext(orgId, client);
      const [
        properties,
        spaces,
        seats,
        pendingInvites,
        posOrdersPerMonth,
        storageBytes,
        monthRow,
      ] = await Promise.all([
        this.countResource(client, orgId, 'properties'),
        this.countResource(client, orgId, 'spaces'),
        this.countResource(client, orgId, 'seats'),
        client
          .query<CountRow>(PENDING_INVITES_SQL, [orgId])
          .then((r) => r.rows[0]?.cnt ?? 0),
        this.countResource(client, orgId, 'posOrdersPerMonth'),
        this.countStorageBytes(client, orgId),
        client.query<{ month: string }>(
          `SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month`,
        ),
      ]);

      return {
        plan: ctx.plan,
        propertyPlan: ctx.propertyPlan,
        posPlan: ctx.posPlan,
        billingExempt: ctx.billingExempt,
        limits: ctx.limits,
        usage: {
          properties: { used: properties, limit: ctx.limits.properties },
          spaces: { used: spaces, limit: ctx.limits.spaces },
          seats: {
            used: seats,
            limit: ctx.limits.seats,
            pendingInvites,
          },
          posOrdersPerMonth: {
            used: posOrdersPerMonth,
            limit: ctx.limits.posOrdersPerMonth,
            month: monthRow.rows[0]?.month ?? '',
          },
          storageMb: {
            used: Number((storageBytes / BYTES_PER_MB).toFixed(2)),
            usedBytes: storageBytes,
            limit: ctx.limits.storageMb,
            tracked: true,
          },
        },
      };
    });
  }
}
