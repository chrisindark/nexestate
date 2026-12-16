-- ============================================================================
-- Migration: 037_pos_shifts_and_print_audit.sql
-- Phase 2 / Slice 2E: Persisted POS Shifts + Receipt Print Audit & Drawer Seam
--
-- Scope:
--   1. public.pos_shifts — Persisted cash-register shifts with opening float,
--      expected cash calculation from captured cash sales/collections/refunds/
--      expenses/vendor payouts, physical counted cash, variance, and cashier
--      attribution. Enforces at most one OPEN shift per (org, business, terminal).
--   2. public.sales_orders — Adds shift_id (nullable FK to pos_shifts),
--      receipt_print_count, and last_printed_at for reprint tracking and
--      DUPLICATE receipt watermarking.
--
-- Rollback (if ever needed):
--   ALTER TABLE public.sales_orders
--       DROP CONSTRAINT IF EXISTS chk_sales_orders_receipt_print_count,
--       DROP COLUMN IF EXISTS last_printed_at,
--       DROP COLUMN IF EXISTS receipt_print_count,
--       DROP COLUMN IF EXISTS shift_id;
--   DROP TABLE IF EXISTS public.pos_shifts;
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pos_shifts (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    shift_number VARCHAR(64) NOT NULL,
    terminal_label VARCHAR(64) NOT NULL DEFAULT 'DEFAULT',
    opened_by_cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    opened_by_cashier_name VARCHAR(128),
    closed_by_cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    closed_by_cashier_name VARCHAR(128),
    opened_by_user_id VARCHAR(255),
    closed_by_user_id VARCHAR(255),
    opening_float_paise BIGINT NOT NULL DEFAULT 0 CHECK (opening_float_paise >= 0),
    expected_cash_paise BIGINT NOT NULL DEFAULT 0,
    counted_cash_paise BIGINT CHECK (counted_cash_paise IS NULL OR counted_cash_paise >= 0),
    variance_paise BIGINT,
    cash_sales_paise BIGINT NOT NULL DEFAULT 0,
    upi_sales_paise BIGINT NOT NULL DEFAULT 0,
    card_sales_paise BIGINT NOT NULL DEFAULT 0,
    credit_sales_paise BIGINT NOT NULL DEFAULT 0,
    cash_collections_paise BIGINT NOT NULL DEFAULT 0,
    cash_refunds_paise BIGINT NOT NULL DEFAULT 0,
    cash_expenses_paise BIGINT NOT NULL DEFAULT 0,
    cash_vendor_payments_paise BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    opening_notes TEXT,
    closing_notes TEXT,
    opened_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_pos_shifts_number UNIQUE (organization_id, business_id, shift_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pos_shifts_open_terminal
    ON public.pos_shifts (organization_id, business_id, terminal_label)
    WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_pos_shifts_org_biz_opened
    ON public.pos_shifts (organization_id, business_id, opened_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_shifts TO nexestate_app;
ALTER TABLE public.pos_shifts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_shifts ON public.pos_shifts;
CREATE POLICY tenant_isolation_pos_shifts ON public.pos_shifts
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS shift_id VARCHAR(36) REFERENCES public.pos_shifts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS receipt_print_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_printed_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE public.sales_orders
    DROP CONSTRAINT IF EXISTS chk_sales_orders_receipt_print_count;
ALTER TABLE public.sales_orders
    ADD CONSTRAINT chk_sales_orders_receipt_print_count
    CHECK (receipt_print_count >= 0);

CREATE INDEX IF NOT EXISTS idx_sales_orders_shift_created
    ON public.sales_orders (organization_id, shift_id, created_at DESC)
    WHERE shift_id IS NOT NULL;
