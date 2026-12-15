export const FUNNEL_EVENT_NAMES = [
  'signup_approved',
  'onboarding_completed',
  'demo_seeded',
  'first_property_created',
  'first_business_created',
  'first_tenant_or_lease_created',
  'first_pos_product_created',
  'first_rent_payment_recorded',
  'first_pos_checkout_completed',
] as const;

export type FunnelEventName = (typeof FUNNEL_EVENT_NAMES)[number];

export interface RecordFunnelMilestoneOptions {
  actorUserId?: string | null;
  metadata?: Record<string, unknown>;
  platformAdmin?: boolean;
}
