-- ============================================================================
-- Migration: 070_dorm_fee_void_coverage.sql
-- Purpose:
--   Preserve recurring coverage when a bed_fee/prorated_fee charge is manually
--   voided so dorm-recurring-billing does not recreate the voided period.
--   Amendment voids leave void_covers_period = FALSE so replacement charges can
--   be posted for the amended allocation terms.
-- ============================================================================

ALTER TABLE public.dorm_fee_charges
    ADD COLUMN IF NOT EXISTS void_covers_period BOOLEAN NOT NULL DEFAULT FALSE;
