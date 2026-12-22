-- ============================================================================
-- Migration: 059_cafe_menu_metadata_and_dayparts.sql
-- POSNIC-02 (P0): Cafe dietary marks, prep metadata, show_on_menu, dayparts.
-- POSNIC-07 (P2): Public QR menu lookup function (read-only, non-sensitive).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.business_dayparts (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    name VARCHAR(64) NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_business_dayparts_name UNIQUE (organization_id, business_id, name)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.business_dayparts TO nexestate_app;
ALTER TABLE public.business_dayparts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_business_dayparts ON public.business_dayparts;
CREATE POLICY tenant_isolation_business_dayparts ON public.business_dayparts
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

ALTER TABLE public.otc_items
    ADD COLUMN IF NOT EXISTS diet VARCHAR(24) NOT NULL DEFAULT 'unspecified',
    ADD COLUMN IF NOT EXISTS prep_note VARCHAR(255),
    ADD COLUMN IF NOT EXISTS prep_minutes INT,
    ADD COLUMN IF NOT EXISTS show_on_menu BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS spice_choice_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS daypart_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS food_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE public.otc_items
    DROP CONSTRAINT IF EXISTS chk_otc_items_diet;
ALTER TABLE public.otc_items
    ADD CONSTRAINT chk_otc_items_diet
    CHECK (diet IN ('unspecified', 'veg', 'non_veg', 'egg', 'vegan'));

ALTER TABLE public.otc_items
    DROP CONSTRAINT IF EXISTS chk_otc_items_prep_minutes;
ALTER TABLE public.otc_items
    ADD CONSTRAINT chk_otc_items_prep_minutes
    CHECK (prep_minutes IS NULL OR prep_minutes BETWEEN 0 AND 240);

ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS diet VARCHAR(24) NOT NULL DEFAULT 'unspecified',
    ADD COLUMN IF NOT EXISTS prep_note VARCHAR(255),
    ADD COLUMN IF NOT EXISTS prep_minutes INT,
    ADD COLUMN IF NOT EXISTS show_on_menu BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS spice_choice_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS daypart_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS food_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE public.products
    DROP CONSTRAINT IF EXISTS chk_products_diet;
ALTER TABLE public.products
    ADD CONSTRAINT chk_products_diet
    CHECK (diet IN ('unspecified', 'veg', 'non_veg', 'egg', 'vegan'));

ALTER TABLE public.products
    DROP CONSTRAINT IF EXISTS chk_products_prep_minutes;
ALTER TABLE public.products
    ADD CONSTRAINT chk_products_prep_minutes
    CHECK (prep_minutes IS NULL OR prep_minutes BETWEEN 0 AND 240);

-- Read-only public menu resolver returning business org id & display header
CREATE OR REPLACE FUNCTION public.lookup_public_cafe_business(p_business_id TEXT)
RETURNS TABLE (
    id VARCHAR(36),
    organization_id VARCHAR(36),
    name VARCHAR(255),
    business_type VARCHAR(64),
    default_currency VARCHAR(3),
    timezone VARCHAR(64),
    locale VARCHAR(16)
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        b.id,
        b.organization_id,
        b.name,
        b.business_type,
        o.default_currency,
        o.timezone,
        o.locale
    FROM public.businesses b
    JOIN public.organizations o ON o.id = b.organization_id
    WHERE b.id = p_business_id
      AND b.status = 'active'
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.lookup_public_cafe_business(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_public_cafe_business(TEXT) TO nexestate_app;
