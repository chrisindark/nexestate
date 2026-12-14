/**
 * Per-organization usage tiers and limits (P0.3 + P1.1 dual-entitlement prep).
 *
 * Limits are fixed product constants, not configuration: pricing and
 * tier packaging are P1 billing decisions, and a single authoritative
 * table keeps quota checks identical on every code path. `null` means
 * unlimited on that tier. Billing-exempt organizations bypass every
 * limit regardless of plan (see QuotasService).
 *
 * Dual entitlement mapping:
 * - `propertyPlan` governs `properties`, `spaces`, `seats`, and `storageMb`
 *   (until Document Vault P2.4 introduces product-split storage tracking).
 * - `posPlan` governs `posOrdersPerMonth`.
 */

export const ORG_PLANS = ['free', 'starter', 'pro'] as const;
export type OrgPlan = (typeof ORG_PLANS)[number];

export const PRODUCT_KEYS = ['property', 'pos'] as const;
export type ProductKey = (typeof PRODUCT_KEYS)[number];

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

export const PRODUCT_FOR_RESOURCE: Record<QuotaResource, ProductKey> = {
  properties: 'property',
  spaces: 'property',
  seats: 'property',
  storageMb: 'property',
  posOrdersPerMonth: 'pos',
};

export function resolveOrgPlan(raw: string | null | undefined): OrgPlan {
  return (ORG_PLANS as readonly string[]).includes(raw ?? '')
    ? (raw as OrgPlan)
    : 'free';
}

export function isKnownOrgPlan(raw: string | null | undefined): raw is OrgPlan {
  return (ORG_PLANS as readonly string[]).includes(raw ?? '');
}

/** Effective limits for a single legacy plan (exempt bypasses all). */
export function limitsForPlan(
  plan: OrgPlan,
  billingExempt: boolean,
): PlanLimits {
  return limitsForDualPlans(plan, plan, billingExempt);
}

/** Effective limits resolved independently from propertyPlan + posPlan. */
export function limitsForDualPlans(
  propertyPlan: OrgPlan,
  posPlan: OrgPlan,
  billingExempt: boolean,
): PlanLimits {
  if (billingExempt) return unlimitedLimits();
  const prop = PLAN_LIMITS[propertyPlan];
  const pos = PLAN_LIMITS[posPlan];
  return {
    properties: prop.properties,
    spaces: prop.spaces,
    seats: prop.seats,
    posOrdersPerMonth: pos.posOrdersPerMonth,
    storageMb: prop.storageMb,
  };
}

export function planForResource(
  resource: QuotaResource,
  plans: { propertyPlan: OrgPlan; posPlan: OrgPlan },
): OrgPlan {
  return PRODUCT_FOR_RESOURCE[resource] === 'pos'
    ? plans.posPlan
    : plans.propertyPlan;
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
