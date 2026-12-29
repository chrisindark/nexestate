-- ============================================================================
-- Migration: 067_fix_dorm_recurring_charge_index.sql
-- Replaces the recurring-charge index added in 066 with a dedicated cycle key
-- so voided charges no longer block replacement charges, prorated recurring
-- charges are covered, and idempotency no longer depends on notes prefixes.
-- ============================================================================

ALTER TABLE public.dorm_fee_charges
    ADD COLUMN IF NOT EXISTS cycle_key VARCHAR(64);

DROP INDEX IF EXISTS public.uq_dorm_fee_bed_cycle;
DROP INDEX IF EXISTS public.uq_dorm_fee_recurring_cycle;

CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_fee_cycle_key
    ON public.dorm_fee_charges (organization_id, allocation_id, charge_type, cycle_key)
    WHERE cycle_key IS NOT NULL
      AND status <> 'void';
