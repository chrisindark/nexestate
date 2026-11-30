-- ============================================================================
-- Migration: 013_cafe_recipes_wastage_suppliers.sql
-- Phase 6: Cafe Operations (Taxable Menu Items, Recipe/BOM Stock Deduction,
--          Wastage & Supplier Purchase History)
-- ============================================================================

-- 1. Menu item (OTC) GST/tax configuration
ALTER TABLE public.otc_items
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.otc_items
    DROP CONSTRAINT IF EXISTS chk_otc_items_gst_rate_bps;
ALTER TABLE public.otc_items
    ADD CONSTRAINT chk_otc_items_gst_rate_bps
    CHECK (gst_rate_bps >= 0 AND gst_rate_bps <= 10000);

-- 2. Recipe / Bill of Materials (BOM) mapping saved menu items -> ingredient products
CREATE TABLE IF NOT EXISTS public.otc_item_recipes (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    otc_item_id VARCHAR(36) NOT NULL REFERENCES public.otc_items(id) ON DELETE CASCADE,
    ingredient_product_id VARCHAR(36) NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    quantity_per_unit INT NOT NULL CHECK (quantity_per_unit >= 1),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_otc_item_recipe_ingredient UNIQUE (otc_item_id, ingredient_product_id)
);

CREATE INDEX IF NOT EXISTS idx_otc_item_recipes_item
    ON public.otc_item_recipes(otc_item_id);
CREATE INDEX IF NOT EXISTS idx_otc_item_recipes_business
    ON public.otc_item_recipes(organization_id, business_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.otc_item_recipes TO nexestate_app;

ALTER TABLE public.otc_item_recipes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_otc_item_recipes ON public.otc_item_recipes;
CREATE POLICY tenant_isolation_otc_item_recipes ON public.otc_item_recipes
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 3. Link sales_order_items to otc_items when billed from saved cafe/OTC menu
ALTER TABLE public.sales_order_items
    ADD COLUMN IF NOT EXISTS otc_item_id VARCHAR(36) REFERENCES public.otc_items(id) ON DELETE SET NULL;

-- 4. Supplier & purchase cost metadata on inventory_transactions (supports STOCK_IN & WASTAGE traceability)
ALTER TABLE public.inventory_transactions
    ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS unit_cost_paise BIGINT,
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_inventory_transactions_biz_type_created
    ON public.inventory_transactions(business_id, type, created_at DESC);
