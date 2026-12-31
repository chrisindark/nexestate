-- ============================================================================
-- Migration: 073_hotel_module_key_and_preset.sql
-- Adds the 'hotel' module key to member_scopes and the organizations default
-- enabled_modules list. Existing organization rows are not rewritten; the new
-- default applies only to organizations created from this point onward.
-- Notes:
--   - member_scopes already has RLS policies and nexestate_app grants, so no
--     new grants/policies are required here.
-- ============================================================================

ALTER TABLE public.member_scopes
    DROP CONSTRAINT IF EXISTS member_scopes_module_check;

ALTER TABLE public.member_scopes
    ADD CONSTRAINT member_scopes_module_check
    CHECK (module IN ('properties', 'businesses', 'tenancy', 'finance', 'lodge', 'dormitory', 'pos', 'hotel'));

ALTER TABLE public.organizations
    ALTER COLUMN enabled_modules SET DEFAULT '["properties","businesses","tenancy","finance","lodge","dormitory","pos","hotel"]'::jsonb;
