/**
 * Per-organization usage tiers and limits (P0.3).
 *
 * Limits are fixed product constants, not configuration: pricing and
 * tier packaging are P1 billing decisions, and a single authoritative
 * table keeps quota checks identical on every code path. `null` means
 * unlimited on that tier. Billing-exempt organizations bypass every
 * limit regardless of plan (see QuotasService).
 */

export const ORG_PLANS = ['free', 'starter', 'pro'] as const;
export type OrgPlan = (typeof ORG_PLANS)[number];

export const QUOTA_RESOURCES = [
  'properties',
  'spaces',
  'seats',
  'posOrdersPerMonth',
  'storageMb',
] as const;
export type QuotaResource = (typeof QUOTA_RESOURCES)[number];

export interface PlanLimits {
  properties: number | null;
  spaces: number | null;
  seats: number | null;
  posOrdersPerMonth: number | null;
  /** Recorded now; enforced once the Document Vault (P2.4) tracks usage. */
  storageMb: number | null;
}

export const PLAN_LIMITS: Record<OrgPlan, PlanLimits> = {
  free: {
    properties: 1,
    spaces: 10,
    seats: 1,
    posOrdersPerMonth: 100,
    storageMb: 100,
  },
  starter: {
    properties: 3,
    spaces: 50,
    seats: 3,
    posOrdersPerMonth: 1000,
    storageMb: 1024,
  },
  pro: {
    properties: null,
    spaces: null,
    seats: 25,
    posOrdersPerMonth: null,
    storageMb: 10240,
  },
};

export const RESOURCE_LABELS: Record<QuotaResource, string> = {
  properties: 'properties',
  spaces: 'spaces',
  seats: 'team seats',
  posOrdersPerMonth: 'POS orders this month',
  storageMb: 'document storage',
};

export function resolveOrgPlan(raw: string | null | undefined): OrgPlan {
  return (ORG_PLANS as readonly string[]).includes(raw ?? '')
    ? (raw as OrgPlan)
    : 'free';
}

/** Effective limits for a plan+tier combination (exempt bypasses all). */
export function limitsForPlan(
  plan: OrgPlan,
  billingExempt: boolean,
): PlanLimits {
  return billingExempt ? unlimitedLimits() : PLAN_LIMITS[plan];
}

export function unlimitedLimits(): PlanLimits {
  return {
    properties: null,
    spaces: null,
    seats: null,
    posOrdersPerMonth: null,
    storageMb: null,
  };
}
