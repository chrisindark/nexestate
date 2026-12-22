-- ============================================================================
-- Migration: 056_suppliers_and_stock_receivings.sql
-- OSPOS-01 (P0): Supplier directory & transactional batch stock receivings.
-- POSNIC-04 (P1): Structured wastage/adjustment reason codes on inventory ledger.
-- ============================================================================

-- 1. Extend finance_transactions source_type constraint & unique index
ALTER TABLE public.finance_transactions
    DROP CONSTRAINT IF EXISTS finance_transactions_source_type_check;

ALTER TABLE public.finance_transactions
    ADD CONSTRAINT finance_transactions_source_type_check CHECK (
        source_type IN (
            'manual',
            'rent_payment',
            'pos_sale',
            'pos_payment',
            'pos_customer_payment',
            'pos_refund',
            'shop_expense',
            'vendor_payment',
            'lodge_payment',
            'dorm_payment',
            'maintenance_ticket',
            'stock_receiving',
            'correction',
            'refund'
        )
    );

DROP INDEX IF EXISTS public.uq_finance_source_posted;
CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_source_posted
    ON public.finance_transactions (organization_id, source_type, source_id)
    WHERE source_id IS NOT NULL
      AND source_type IN (
          'rent_payment',
          'pos_sale',
          'pos_payment',
          'pos_customer_payment',
          'pos_refund',
          'shop_expense',
          'vendor_payment',
          'lodge_payment',
          'dorm_payment',
          'maintenance_ticket',
          'stock_receiving'
      )
      AND status = 'posted';

-- 2. Suppliers Directory
CREATE TABLE IF NOT EXISTS public.suppliers (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36)
        REFERENCES public.businesses(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    supplier_type VARCHAR(24) NOT NULL DEFAULT 'goods'
        CHECK (supplier_type IN ('goods', 'service')),
    phone VARCHAR(32),
    email VARCHAR(255),
    gstin VARCHAR(32),
    tax_state_name VARCHAR(64),
    address TEXT,
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_suppliers_org_active
    ON public.suppliers (organization_id, is_active, LOWER(name));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.suppliers TO nexestate_app;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_suppliers ON public.suppliers;
CREATE POLICY tenant_isolation_suppliers ON public.suppliers
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 3. Batch Stock Receivings
CREATE TABLE IF NOT EXISTS public.stock_receivings (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    supplier_id VARCHAR(36)
        REFERENCES public.suppliers(id) ON DELETE SET NULL,
    receiving_number VARCHAR(64) NOT NULL,
    reference_number VARCHAR(128),
    received_date DATE NOT NULL,
    payment_method VARCHAR(32)
        CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'CREDIT', 'OTHER')),
    total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
    finance_transaction_id VARCHAR(36)
        REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    notes TEXT,
    created_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_stock_receiving_number UNIQUE (organization_id, business_id, receiving_number)
);

CREATE INDEX IF NOT EXISTS idx_stock_receivings_biz_date
    ON public.stock_receivings (organization_id, business_id, received_date DESC, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.stock_receivings TO nexestate_app;
ALTER TABLE public.stock_receivings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_stock_receivings ON public.stock_receivings;
CREATE POLICY tenant_isolation_stock_receivings ON public.stock_receivings
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.stock_receiving_items (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    receiving_id VARCHAR(36) NOT NULL
        REFERENCES public.stock_receivings(id) ON DELETE CASCADE,
    product_id VARCHAR(36) NOT NULL
        REFERENCES public.products(id) ON DELETE RESTRICT,
    quantity_packs INT NOT NULL CHECK (quantity_packs >= 1),
    pack_multiplier INT NOT NULL DEFAULT 1 CHECK (pack_multiplier >= 1),
    base_units_added INT NOT NULL CHECK (base_units_added >= 1),
    unit_cost_paise BIGINT NOT NULL CHECK (unit_cost_paise >= 0),
    line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0),
    CONSTRAINT chk_receiving_units_math CHECK (base_units_added = quantity_packs * pack_multiplier)
);

CREATE INDEX IF NOT EXISTS idx_stock_receiving_items_rec
    ON public.stock_receiving_items (receiving_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.stock_receiving_items TO nexestate_app;
ALTER TABLE public.stock_receiving_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_stock_receiving_items ON public.stock_receiving_items;
CREATE POLICY tenant_isolation_stock_receiving_items ON public.stock_receiving_items
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 4. Structured reason codes & reversal linkage on inventory_transactions
ALTER TABLE public.inventory_transactions
    ADD COLUMN IF NOT EXISTS reason_code VARCHAR(32),
    ADD COLUMN IF NOT EXISTS reversed_transaction_id VARCHAR(36)
        REFERENCES public.inventory_transactions(id) ON DELETE SET NULL;

ALTER TABLE public.inventory_transactions
    DROP CONSTRAINT IF EXISTS chk_inventory_tx_reason_code;
ALTER TABLE public.inventory_transactions
    ADD CONSTRAINT chk_inventory_tx_reason_code CHECK (
        reason_code IS NULL OR reason_code IN (
            'expired',
            'damaged',
            'kitchen_waste',
            'spillage',
            'theft',
            'shrinkage',
            'count_variance',
            'supplier_return',
            'transfer',
            'receiving',
            'bom_deduction',
            'other'
        )
    );
