-- ============================================================================
-- Migration: 009_pos_mrp_gst_and_barcode_reference.sql
-- Retail & Cafe POS Catalog, Indian GST, MRP & Global Barcode Reference:
--   1. Extend products with MRP, GST rate (basis points), tax-inclusive flag,
--      HSN/SAC code, brand, and pack size.
--   2. Snapshot MRP, HSN/SAC, GST rate, tax-inclusive flag, and item tax on
--      sales_order_items so historical invoices remain immutable.
--   3. Create shared barcode_reference lookup table for India-filtered Open
--      Food Facts / Open Products Facts CSV imports (not pre-seeded).
-- ============================================================================

-- 1. Products catalog enhancements (MRP, GST, HSN/SAC, brand, pack size)
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS mrp_paise INT,
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS hsn_sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS brand VARCHAR(128),
    ADD COLUMN IF NOT EXISTS pack_size VARCHAR(64);

ALTER TABLE public.products
    DROP CONSTRAINT IF EXISTS chk_products_mrp_non_negative;
ALTER TABLE public.products
    ADD CONSTRAINT chk_products_mrp_non_negative
    CHECK (mrp_paise IS NULL OR mrp_paise >= 0);

ALTER TABLE public.products
    DROP CONSTRAINT IF EXISTS chk_products_gst_rate_bps;
ALTER TABLE public.products
    ADD CONSTRAINT chk_products_gst_rate_bps
    CHECK (gst_rate_bps >= 0 AND gst_rate_bps <= 10000);

-- 2. Historical invoice line-item snapshot fields
ALTER TABLE public.sales_order_items
    ADD COLUMN IF NOT EXISTS mrp_paise INT,
    ADD COLUMN IF NOT EXISTS hsn_sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS tax_paise INT NOT NULL DEFAULT 0;

-- 3. Global barcode_reference lookup table (populated from India-filtered OFF/OPF CSVs)
CREATE TABLE IF NOT EXISTS public.barcode_reference (
    barcode VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    brand VARCHAR(128),
    pack_size VARCHAR(64),
    category VARCHAR(128),
    source VARCHAR(32) NOT NULL DEFAULT 'openfoodfacts',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.barcode_reference TO nexestate_app;

ALTER TABLE public.barcode_reference ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_session_barcode_reference ON public.barcode_reference;
CREATE POLICY tenant_session_barcode_reference ON public.barcode_reference
    FOR ALL
    TO nexestate_app
    USING (public.current_organization_id() IS NOT NULL)
    WITH CHECK (public.current_organization_id() IS NOT NULL);
