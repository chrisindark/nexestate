-- ============================================================================
-- Migration: 057_product_barcodes_audits_and_bom.sql
-- POSNIC-05 (P1): Alternate/pack barcodes per product.
-- POSNIC-04 (P1): Cycle-count stock audit sessions & variance posting.
-- OSPOS-07  (P2): Product combo / item-kit BOM component mapping.
-- OSPOS-10  (P2): Per-business weighted/price-embedded barcode rules.
-- ============================================================================

-- 1. Alternate / Pack Barcode Aliases
CREATE TABLE IF NOT EXISTS public.product_barcodes (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    product_id VARCHAR(36) NOT NULL
        REFERENCES public.products(id) ON DELETE CASCADE,
    barcode VARCHAR(64) NOT NULL,
    pack_multiplier INT NOT NULL DEFAULT 1 CHECK (pack_multiplier >= 1),
    label VARCHAR(64),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_product_barcodes_biz_code UNIQUE (organization_id, business_id, barcode)
);

CREATE INDEX IF NOT EXISTS idx_product_barcodes_product
    ON public.product_barcodes (product_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_barcodes TO nexestate_app;
ALTER TABLE public.product_barcodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_product_barcodes ON public.product_barcodes;
CREATE POLICY tenant_isolation_product_barcodes ON public.product_barcodes
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 2. Cycle-Count Stock Audit Sessions
CREATE TABLE IF NOT EXISTS public.inventory_audit_sessions (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    audit_number VARCHAR(64) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'completed', 'cancelled')),
    notes TEXT,
    total_variance_units INT NOT NULL DEFAULT 0,
    total_cost_impact_paise BIGINT NOT NULL DEFAULT 0,
    created_by VARCHAR(255),
    confirmed_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    confirmed_at TIMESTAMP WITH TIME ZONE,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT uq_inventory_audit_number UNIQUE (organization_id, business_id, audit_number)
);

CREATE INDEX IF NOT EXISTS idx_inventory_audit_sessions_biz
    ON public.inventory_audit_sessions (organization_id, business_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.inventory_audit_sessions TO nexestate_app;
ALTER TABLE public.inventory_audit_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_inventory_audit_sessions ON public.inventory_audit_sessions;
CREATE POLICY tenant_isolation_inventory_audit_sessions ON public.inventory_audit_sessions
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.inventory_audit_lines (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    session_id VARCHAR(36) NOT NULL
        REFERENCES public.inventory_audit_sessions(id) ON DELETE CASCADE,
    product_id VARCHAR(36) NOT NULL
        REFERENCES public.products(id) ON DELETE RESTRICT,
    expected_stock INT NOT NULL,
    counted_stock INT NOT NULL CHECK (counted_stock >= 0),
    variance INT NOT NULL,
    unit_cost_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_paise >= 0),
    cost_impact_paise BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT uq_inventory_audit_line_product UNIQUE (session_id, product_id),
    CONSTRAINT chk_audit_variance_math CHECK (variance = counted_stock - expected_stock)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.inventory_audit_lines TO nexestate_app;
ALTER TABLE public.inventory_audit_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_inventory_audit_lines ON public.inventory_audit_lines;
CREATE POLICY tenant_isolation_inventory_audit_lines ON public.inventory_audit_lines
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 3. Product Combo / Item-Kit BOM Components (OSPOS-07)
CREATE TABLE IF NOT EXISTS public.product_bom_items (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    parent_product_id VARCHAR(36) NOT NULL
        REFERENCES public.products(id) ON DELETE CASCADE,
    component_product_id VARCHAR(36) NOT NULL
        REFERENCES public.products(id) ON DELETE RESTRICT,
    component_quantity INT NOT NULL CHECK (component_quantity >= 1),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_product_bom_component UNIQUE (parent_product_id, component_product_id),
    CONSTRAINT chk_product_bom_no_self_ref CHECK (parent_product_id != component_product_id)
);

CREATE INDEX IF NOT EXISTS idx_product_bom_parent
    ON public.product_bom_items (parent_product_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_bom_items TO nexestate_app;
ALTER TABLE public.product_bom_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_product_bom_items ON public.product_bom_items;
CREATE POLICY tenant_isolation_product_bom_items ON public.product_bom_items
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 4. Weighted / Price-Embedded Scale Barcode Rules (OSPOS-10)
CREATE TABLE IF NOT EXISTS public.business_weighted_barcode_rules (
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    prefix VARCHAR(4) NOT NULL DEFAULT '21'
        CHECK (prefix ~ '^[0-9]{2,3}$'),
    mode VARCHAR(24) NOT NULL DEFAULT 'weight_grams'
        CHECK (mode IN ('weight_grams', 'price_paise')),
    item_code_digits INT NOT NULL DEFAULT 5
        CHECK (item_code_digits BETWEEN 3 AND 7),
    value_digits INT NOT NULL DEFAULT 5
        CHECK (value_digits BETWEEN 3 AND 6),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (organization_id, business_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.business_weighted_barcode_rules TO nexestate_app;
ALTER TABLE public.business_weighted_barcode_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_weighted_barcode_rules ON public.business_weighted_barcode_rules;
CREATE POLICY tenant_isolation_weighted_barcode_rules ON public.business_weighted_barcode_rules
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
