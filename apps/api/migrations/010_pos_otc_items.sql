-- ============================================================================
-- Migration: 010_pos_otc_items.sql
-- Purpose:
--   Dedicated saved Over-the-Counter (OTC) / non-barcoded quick menu items
--   per business, separate from tracked physical product inventory.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.otc_items (
    id VARCHAR(36) PRIMARY KEY,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(128) NOT NULL DEFAULT 'General',
    default_price_paise INT NOT NULL CHECK (default_price_paise >= 0),
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_otc_items_business
    ON public.otc_items(business_id, is_active, sort_order, name);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_otc_items_business_name_active
    ON public.otc_items(business_id, LOWER(name))
    WHERE is_active = TRUE;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.otc_items TO nexestate_app;

ALTER TABLE public.otc_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_otc_items ON public.otc_items;
CREATE POLICY tenant_isolation_otc_items ON public.otc_items
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
