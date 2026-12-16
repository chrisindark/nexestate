-- ============================================================================
-- Migration: 036_vendor_bill_number_per_business.sql
-- Purpose:
--   Reconcile checksum drift on 034_pos_payments_redesign.sql. The version
--   of 034 first applied (2026-12-15) was edited afterwards in the repo:
--   documentation comments (no schema effect) plus the vendor-bill number
--   uniqueness fix. Databases that applied the original 034 therefore have
--   the old per-organization index uq_vendor_bill_number
--   (organization_id, bill_number) while the repo file now defines the
--   per-business expression index. This migration delivers that semantic
--   delta idempotently; the 034 checksum in schema_migrations is then
--   reconciled to the current file (see db:status) because the remaining
--   post-apply edits to 034 are comment-only.
--
--   New scope: (organization_id, COALESCE(business_id, ''), bill_number) —
--   the same supplier bill number may repeat across businesses in one org;
--   property-only bills (business_id NULL) share the '' scope per org.
--   The new index is strictly weaker than the old per-org one, so existing
--   data can never violate it during creation.
-- ============================================================================

-- Databases that applied the original 034 carry this as a UNIQUE
-- constraint (backing index cannot be dropped directly); fresh installs
-- from the current 034 file carry it as a standalone index. Handle both.
ALTER TABLE public.vendor_bills DROP CONSTRAINT IF EXISTS uq_vendor_bill_number;
DROP INDEX IF EXISTS public.uq_vendor_bill_number;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_bill_number
    ON public.vendor_bills (organization_id, COALESCE(business_id, ''), bill_number);
