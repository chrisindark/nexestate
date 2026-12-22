-- ============================================================================
-- Migration: 058_pos_shift_denominations_and_cash_movements.sql
-- POSNIC-01 (P0): Upgrade pos_shifts with mid-shift cash-in/cash-out drawer
--                 movements and deterministic currency denomination counts.
-- ============================================================================

ALTER TABLE public.pos_shifts
    ADD COLUMN IF NOT EXISTS cash_in_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cash_out_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS denomination_breakdown_jsonb JSONB;

ALTER TABLE public.pos_shifts
    DROP CONSTRAINT IF EXISTS chk_pos_shifts_cash_movements_nonneg;
ALTER TABLE public.pos_shifts
    ADD CONSTRAINT chk_pos_shifts_cash_movements_nonneg
    CHECK (cash_in_paise >= 0 AND cash_out_paise >= 0);

CREATE TABLE IF NOT EXISTS public.pos_cash_movements (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    shift_id VARCHAR(36) NOT NULL
        REFERENCES public.pos_shifts(id) ON DELETE CASCADE,
    direction VARCHAR(8) NOT NULL CHECK (direction IN ('in', 'out')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    reason VARCHAR(255) NOT NULL,
    cashier_id VARCHAR(36)
        REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    cashier_name VARCHAR(128),
    created_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pos_cash_movements_shift
    ON public.pos_cash_movements (organization_id, shift_id, created_at ASC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_cash_movements TO nexestate_app;
ALTER TABLE public.pos_cash_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_cash_movements ON public.pos_cash_movements;
CREATE POLICY tenant_isolation_pos_cash_movements ON public.pos_cash_movements
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
