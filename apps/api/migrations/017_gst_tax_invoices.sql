-- ============================================================================
-- Migration: 017_gst_tax_invoices.sql
-- B2C GST-compliant tax invoices for POS retail sales:
--   1. Supplier identity on each business (GSTIN, registered address, state)
--      required on a GST tax invoice.
--   2. A unique, sequential per-business invoice number on each completed
--      sales order, allocated from a tenant-scoped counter per financial year.
-- Historical orders keep a NULL invoice_number and fall back to order_number.
-- ============================================================================

-- 1. Supplier tax identity (nullable so existing businesses remain valid)
ALTER TABLE public.businesses
    ADD COLUMN IF NOT EXISTS gstin VARCHAR(15),
    ADD COLUMN IF NOT EXISTS address TEXT,
    ADD COLUMN IF NOT EXISTS state_name VARCHAR(64);

ALTER TABLE public.businesses
    DROP CONSTRAINT IF EXISTS chk_businesses_gstin;
ALTER TABLE public.businesses
    ADD CONSTRAINT chk_businesses_gstin
    CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$');

-- 2. Invoice number on the immutable order record
ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(64);

-- Invoice numbers are sequential per business (GST registration), so two
-- shops in the same organization can legitimately reach the same number.
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_orders_invoice_number
    ON public.sales_orders (organization_id, business_id, invoice_number)
    WHERE invoice_number IS NOT NULL;

-- 3. Atomic per-business / per-financial-year invoice counter
CREATE TABLE IF NOT EXISTS public.pos_invoice_sequences (
    organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    financial_year VARCHAR(9) NOT NULL,
    last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (organization_id, business_id, financial_year)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_invoice_sequences TO nexestate_app;

ALTER TABLE public.pos_invoice_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_invoice_sequences ON public.pos_invoice_sequences;
CREATE POLICY tenant_isolation_pos_invoice_sequences ON public.pos_invoice_sequences
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
