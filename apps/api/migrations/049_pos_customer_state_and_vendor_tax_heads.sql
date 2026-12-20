-- ============================================================================
-- Migration: 049_pos_customer_state_and_vendor_tax_heads.sql
-- P2.5 (Slice 4D follow-ups):
--   1. Adds `tax_state_name` on `public.pos_customers` so B2C POS invoices and
--      credit notes can record buyer state for accurate place-of-supply (IGST
--      vs CGST/SGST and B2CL/B2CS classification).
--   2. Adds optional per-head ITC tax breakdown columns (`cgst_paise`,
--      `sgst_paise`, `igst_paise`, `supplier_state_name`, `itc_eligible`) on
--      `public.vendor_bills` so statutory ITC netting (Rule 88A:
--      IGST -> CGST -> SGST; CGST never offsets SGST and vice versa) works on
--      real recorded tax heads while staying compatible with legacy bills that
--      only stored `tax_paise`.
-- ============================================================================

ALTER TABLE public.pos_customers
    ADD COLUMN IF NOT EXISTS tax_state_name VARCHAR(64);

ALTER TABLE public.vendor_bills
    ADD COLUMN IF NOT EXISTS cgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS igst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS supplier_state_name VARCHAR(64),
    ADD COLUMN IF NOT EXISTS itc_eligible BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.vendor_bills
    DROP CONSTRAINT IF EXISTS chk_vendor_bills_tax_heads_nonneg;
ALTER TABLE public.vendor_bills
    ADD CONSTRAINT chk_vendor_bills_tax_heads_nonneg
    CHECK (cgst_paise >= 0 AND sgst_paise >= 0 AND igst_paise >= 0);

ALTER TABLE public.vendor_bills
    DROP CONSTRAINT IF EXISTS chk_vendor_bills_tax_heads_sum;
ALTER TABLE public.vendor_bills
    ADD CONSTRAINT chk_vendor_bills_tax_heads_sum
    CHECK (cgst_paise + sgst_paise + igst_paise <= tax_paise);
