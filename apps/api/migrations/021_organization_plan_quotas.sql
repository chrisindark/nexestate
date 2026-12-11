-- Per-organization plan/tier foundation for usage quotas (P0.3).
-- Limits live in apps/api/src/quotas/quota.constants.ts; leave spending
-- decisions (pricing, provider) to the P1 billing phase. This migration
-- only adds the tier key and the server-side complimentary bypass flag.

ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS plan VARCHAR(32) NOT NULL DEFAULT 'free',
    ADD COLUMN IF NOT EXISTS billing_exempt BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.organizations
    ADD CONSTRAINT organizations_plan_check
    CHECK (plan IN ('free', 'starter', 'pro'));

-- Grandfather every organization that exists at migration time (currently
-- the founder-owned workspace) as billing-exempt so quota enforcement can
-- never lock out an already-populated portfolio. New organizations are
-- created after this migration and default to the free tier.
UPDATE public.organizations SET billing_exempt = TRUE;

COMMENT ON COLUMN public.organizations.plan IS
    'Quota tier key (free|starter|pro). Set server-side only; never writable from client signup flows.';
COMMENT ON COLUMN public.organizations.billing_exempt IS
    'Complimentary-access bypass: exempt organizations are unlimited for quotas and future paywall checks.';
