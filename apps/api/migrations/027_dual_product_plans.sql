-- ============================================================================
-- Migration: 027_dual_product_plans.sql
-- P1.1 prep (dual entitlement): split single organizations.plan into
-- independent property_plan and pos_plan columns while retaining `plan` for
-- backwards compatibility during transition.
--
-- billing_exempt remains organization-level and bypasses BOTH product plans.
--
-- WARNING: do not re-run this file manually against a database where dual
-- plans have since diverged. The backfill below resets property_plan and
-- pos_plan from the legacy `plan` column. db:migrate tracks applied files
-- (schema_migrations + checksums) and will not re-apply it; manual psql
-- re-runs bypass that protection.
-- ============================================================================

ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS property_plan VARCHAR(32) NOT NULL DEFAULT 'free',
    ADD COLUMN IF NOT EXISTS pos_plan VARCHAR(32) NOT NULL DEFAULT 'free';

UPDATE public.organizations
SET property_plan = CASE WHEN plan IN ('free', 'starter', 'pro') THEN plan ELSE 'free' END,
    pos_plan = CASE WHEN plan IN ('free', 'starter', 'pro') THEN plan ELSE 'free' END;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'organizations_property_plan_check'
    ) THEN
        ALTER TABLE public.organizations
            ADD CONSTRAINT organizations_property_plan_check
            CHECK (property_plan IN ('free', 'starter', 'pro'));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'organizations_pos_plan_check'
    ) THEN
        ALTER TABLE public.organizations
            ADD CONSTRAINT organizations_pos_plan_check
            CHECK (pos_plan IN ('free', 'starter', 'pro'));
    END IF;
END $$;

COMMENT ON COLUMN public.organizations.property_plan IS
    'Property suite quota tier (free|starter|pro); governs properties, spaces, team seats, and storage until Vault launches.';
COMMENT ON COLUMN public.organizations.pos_plan IS
    'Standalone/integrated POS quota tier (free|starter|pro); governs monthly POS orders independently of property_plan.';
