-- ============================================================================
-- Migration: 061_sales_order_folio_and_payment_correction.sql
-- POSNIC-07 (P2): Link cafe/POS orders charged to a Lodge room folio.
-- POSNIC-08 (P2): Auditable paid-bill payment-method correction ledger.
-- ============================================================================

ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS lodge_reservation_id VARCHAR(36)
        REFERENCES public.lodge_reservations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS lodge_charge_id VARCHAR(36)
        REFERENCES public.lodge_charges(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_orders_lodge_rsv
    ON public.sales_orders (organization_id, lodge_reservation_id)
    WHERE lodge_reservation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.pos_payment_corrections (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    sales_order_id VARCHAR(36) NOT NULL
        REFERENCES public.sales_orders(id) ON DELETE RESTRICT,
    old_payment_method VARCHAR(32) NOT NULL,
    new_payment_method VARCHAR(32) NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    reference_code VARCHAR(128),
    reason VARCHAR(500) NOT NULL,
    reversal_finance_tx_id VARCHAR(36)
        REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    repost_finance_tx_id VARCHAR(36)
        REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    corrected_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pos_payment_corrections_order
    ON public.pos_payment_corrections (organization_id, sales_order_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_payment_corrections TO nexestate_app;
ALTER TABLE public.pos_payment_corrections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_payment_corrections ON public.pos_payment_corrections;
CREATE POLICY tenant_isolation_pos_payment_corrections ON public.pos_payment_corrections
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
