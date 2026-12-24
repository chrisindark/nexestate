-- ============================================================================
-- Migration: 065_dorm_weekly_bed_fee.sql
-- Adds a dedicated weekly fee rate for dormitory beds so temporary stays can
-- be priced daily, weekly, or monthly.
-- ============================================================================

ALTER TABLE public.dorm_beds
    ADD COLUMN IF NOT EXISTS weekly_fee_paise BIGINT NOT NULL DEFAULT 0
        CHECK (weekly_fee_paise >= 0);
