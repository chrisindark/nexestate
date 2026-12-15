-- ============================================================================
-- Migration: 031_pos_cashiers.sql
-- Phase 2 / Slice 2C: Cashier PIN quick-login, shift-manager overrides & audit
-- attribution on shared POS counters.
--
-- Notes:
--   - pos_cashiers does NOT count toward P0.3 seat quotas (organization_members).
--   - All PIN secrets are stored as salted scrypt hashes (`pin_hash`, `pin_salt`);
--     plaintext PINs are never persisted.
--   - Rollback (if ever needed): DROP TABLE public.pos_cashiers and DROP the
--     added cashier columns from public.sales_orders & public.businesses.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pos_cashiers (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    display_name VARCHAR(128) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'cashier' CHECK (role IN ('cashier', 'manager')),
    pin_hash TEXT NOT NULL,
    pin_salt VARCHAR(64) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    failed_attempts INT NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
    locked_until TIMESTAMP WITH TIME ZONE,
    last_used_at TIMESTAMP WITH TIME ZONE,
    created_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pos_cashiers_org_biz_active
    ON public.pos_cashiers (organization_id, business_id, is_active, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pos_cashiers_active_name
    ON public.pos_cashiers (organization_id, business_id, LOWER(display_name))
    WHERE is_active = TRUE;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_cashiers TO nexestate_app;

ALTER TABLE public.pos_cashiers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_cashiers ON public.pos_cashiers;
CREATE POLICY tenant_isolation_pos_cashiers ON public.pos_cashiers
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

ALTER TABLE public.businesses
    ADD COLUMN IF NOT EXISTS require_cashier_pin BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cashier_discount_limit_bps INT NOT NULL DEFAULT 1000;

ALTER TABLE public.businesses
    DROP CONSTRAINT IF EXISTS chk_businesses_cashier_discount_limit_bps;
ALTER TABLE public.businesses
    ADD CONSTRAINT chk_businesses_cashier_discount_limit_bps
    CHECK (cashier_discount_limit_bps >= 0 AND cashier_discount_limit_bps <= 10000);

ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS cashier_name VARCHAR(128),
    ADD COLUMN IF NOT EXISTS override_by_cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS override_by_cashier_name VARCHAR(128);

CREATE INDEX IF NOT EXISTS idx_sales_orders_cashier_created
    ON public.sales_orders (organization_id, business_id, cashier_id, created_at DESC)
    WHERE cashier_id IS NOT NULL;
