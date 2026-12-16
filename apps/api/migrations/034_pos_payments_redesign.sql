-- ============================================================================
-- Migration: 034_pos_payments_redesign.sql
-- Phase 2 / Slice 2D: Unified POS & Billing Payments Data-Model Redesign
--
-- Covers in one unified, forward-safe schema:
--   1. Document-scoped + device-prefixed invoice numbering
--      (TAX_INVOICE, ESTIMATE, CREDIT_NOTE, ADVANCE_RECEIPT x financial_year x terminal_prefix)
--   2. Offline idempotency (client_idempotency_key + terminal_prefix + offline timestamps)
--   3. Split tenders & async payment states (PENDING / CAPTURED / FAILED) + round_off_paise
--   4. Partial settlements & open dues (UNPAID / PARTIALLY_PAID / PAID / amount_due_paise)
--      across POS sales, Vendor Bills, and Rent charges/payments parity
--   5. Customer Udhaar & Advance ledger (pos_customers, pos_customer_payments,
--      pos_payment_allocations supporting unallocated advances & multi-invoice settlements)
--   6. Held/parked orders (pos_held_orders)
--   7. Partial item returns & Credit Notes (sales_returns, sales_return_items)
--
-- Rollback notes (manual, before releasing dependent application code):
--   DROP TABLE IF EXISTS public.vendor_bill_payments, public.vendor_bills,
--     public.sales_return_items, public.sales_returns, public.pos_held_orders,
--     public.sales_order_payments, public.pos_payment_allocations,
--     public.pos_customer_payments, public.pos_customers CASCADE;
--   Restore altered columns on rent_payments, rent_charges, sales_order_items,
--     sales_orders, pos_invoice_sequences, and finance_transactions constraints.
-- ============================================================================

-- 1. Document-scoped + device-prefixed sequence counters
ALTER TABLE public.pos_invoice_sequences
    ADD COLUMN IF NOT EXISTS document_type VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE',
    ADD COLUMN IF NOT EXISTS terminal_prefix VARCHAR(16) NOT NULL DEFAULT 'ONLINE';

ALTER TABLE public.pos_invoice_sequences
    DROP CONSTRAINT IF EXISTS chk_pos_invoice_seq_doc_type;
ALTER TABLE public.pos_invoice_sequences
    ADD CONSTRAINT chk_pos_invoice_seq_doc_type
    CHECK (document_type IN ('TAX_INVOICE', 'ESTIMATE', 'CREDIT_NOTE', 'ADVANCE_RECEIPT'));

ALTER TABLE public.pos_invoice_sequences
    DROP CONSTRAINT IF EXISTS chk_pos_invoice_seq_terminal_prefix;
ALTER TABLE public.pos_invoice_sequences
    ADD CONSTRAINT chk_pos_invoice_seq_terminal_prefix
    CHECK (terminal_prefix ~ '^[A-Z0-9]{1,16}$');

ALTER TABLE public.pos_invoice_sequences
    DROP CONSTRAINT IF EXISTS pos_invoice_sequences_pkey;
ALTER TABLE public.pos_invoice_sequences
    ADD PRIMARY KEY (organization_id, business_id, document_type, financial_year, terminal_prefix);

-- 2. POS Customer Ledger (Udhaar / Credit & Unallocated Advances)
CREATE TABLE IF NOT EXISTS public.pos_customers (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    name VARCHAR(128) NOT NULL,
    phone VARCHAR(32),
    email VARCHAR(255),
    gstin VARCHAR(15),
    address TEXT,
    credit_limit_paise BIGINT CHECK (credit_limit_paise IS NULL OR credit_limit_paise >= 0),
    outstanding_credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (outstanding_credit_paise >= 0),
    advance_balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (advance_balance_paise >= 0),
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_pos_customers_gstin CHECK (
        gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'
    )
);

CREATE INDEX IF NOT EXISTS idx_pos_customers_org_biz
    ON public.pos_customers (organization_id, business_id, is_active, LOWER(name));

CREATE UNIQUE INDEX IF NOT EXISTS uq_pos_customers_phone
    ON public.pos_customers (organization_id, business_id, phone)
    WHERE phone IS NOT NULL AND phone <> '';

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_customers TO nexestate_app;
ALTER TABLE public.pos_customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_customers ON public.pos_customers;
CREATE POLICY tenant_isolation_pos_customers ON public.pos_customers
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 3. Customer Advances & Lump-Sum Credit Settlements
CREATE TABLE IF NOT EXISTS public.pos_customer_payments (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    customer_id VARCHAR(36) NOT NULL REFERENCES public.pos_customers(id) ON DELETE RESTRICT,
    receipt_number VARCHAR(64) NOT NULL,
    document_type VARCHAR(24) NOT NULL DEFAULT 'ADVANCE_RECEIPT'
        CHECK (document_type IN ('ADVANCE_RECEIPT')),
    terminal_prefix VARCHAR(16) NOT NULL DEFAULT 'ONLINE'
        CHECK (terminal_prefix ~ '^[A-Z0-9]{1,16}$'),
    payment_date DATE NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    allocated_paise BIGINT NOT NULL DEFAULT 0 CHECK (allocated_paise >= 0),
    unallocated_paise BIGINT NOT NULL DEFAULT 0 CHECK (unallocated_paise >= 0),
    payment_method VARCHAR(32) NOT NULL
        CHECK (payment_method IN ('CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER')),
    payment_state VARCHAR(16) NOT NULL DEFAULT 'CAPTURED'
        CHECK (payment_state IN ('PENDING', 'CAPTURED', 'FAILED')),
    external_reference VARCHAR(128),
    finance_account_id VARCHAR(36) REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
    finance_transaction_id VARCHAR(36) REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    cashier_name VARCHAR(128),
    status VARCHAR(16) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
    captured_at TIMESTAMP WITH TIME ZONE,
    failed_reason TEXT,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_pos_customer_payment_receipt UNIQUE (organization_id, business_id, receipt_number),
    CONSTRAINT chk_pos_customer_payment_alloc_sum CHECK (allocated_paise + unallocated_paise = amount_paise)
);

CREATE INDEX IF NOT EXISTS idx_pos_customer_payments_customer
    ON public.pos_customer_payments (organization_id, customer_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_customer_payments TO nexestate_app;
ALTER TABLE public.pos_customer_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_customer_payments ON public.pos_customer_payments;
CREATE POLICY tenant_isolation_pos_customer_payments ON public.pos_customer_payments
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 4. Upgrade sales_orders with partial settlement, round-off, customer, offline & doc-type metadata
ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS customer_id VARCHAR(36) REFERENCES public.pos_customers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS document_type VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE',
    ADD COLUMN IF NOT EXISTS terminal_prefix VARCHAR(16) NOT NULL DEFAULT 'ONLINE',
    ADD COLUMN IF NOT EXISTS round_off_paise INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS paid_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS amount_due_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS returned_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS payment_status VARCHAR(24) NOT NULL DEFAULT 'PAID',
    ADD COLUMN IF NOT EXISTS client_idempotency_key VARCHAR(128),
    ADD COLUMN IF NOT EXISTS offline_created_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS synced_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS discount_reason TEXT,
    ADD COLUMN IF NOT EXISTS price_override_reason TEXT;

ALTER TABLE public.sales_orders
    DROP CONSTRAINT IF EXISTS chk_sales_orders_document_type;
ALTER TABLE public.sales_orders
    ADD CONSTRAINT chk_sales_orders_document_type
    CHECK (document_type IN ('TAX_INVOICE', 'ESTIMATE'));

ALTER TABLE public.sales_orders
    DROP CONSTRAINT IF EXISTS chk_sales_orders_terminal_prefix;
ALTER TABLE public.sales_orders
    ADD CONSTRAINT chk_sales_orders_terminal_prefix
    CHECK (terminal_prefix ~ '^[A-Z0-9]{1,16}$');

ALTER TABLE public.sales_orders
    DROP CONSTRAINT IF EXISTS chk_sales_orders_payment_status;
ALTER TABLE public.sales_orders
    ADD CONSTRAINT chk_sales_orders_payment_status
    CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUNDED', 'VOIDED'));

ALTER TABLE public.sales_orders
    DROP CONSTRAINT IF EXISTS chk_sales_orders_nonneg_balances;
ALTER TABLE public.sales_orders
    ADD CONSTRAINT chk_sales_orders_nonneg_balances
    CHECK (paid_paise >= 0 AND amount_due_paise >= 0 AND returned_paise >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_orders_client_idem
    ON public.sales_orders (organization_id, business_id, client_idempotency_key)
    WHERE client_idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_orders_customer_open_due
    ON public.sales_orders (organization_id, business_id, customer_id, payment_status)
    WHERE customer_id IS NOT NULL;

-- Backfill existing orders cleanly (idempotent)
UPDATE public.sales_orders
SET payment_status = CASE
        WHEN status = 'VOIDED' THEN 'VOIDED'
        WHEN payment_method = 'CREDIT' AND total_paise > 0 THEN 'UNPAID'
        ELSE 'PAID'
    END,
    paid_paise = CASE
        WHEN status = 'VOIDED' OR payment_method = 'CREDIT' THEN 0
        ELSE GREATEST(0, total_paise)
    END,
    amount_due_paise = CASE
        WHEN status = 'COMPLETED' AND payment_method = 'CREDIT' THEN GREATEST(0, total_paise)
        ELSE 0
    END
WHERE paid_paise = 0 AND amount_due_paise = 0;

-- 5. Multi-Invoice Customer Settlement Allocations
CREATE TABLE IF NOT EXISTS public.pos_payment_allocations (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    customer_payment_id VARCHAR(36) NOT NULL REFERENCES public.pos_customer_payments(id) ON DELETE RESTRICT,
    sales_order_id VARCHAR(36) NOT NULL REFERENCES public.sales_orders(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED')),
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pos_payment_allocations_payment
    ON public.pos_payment_allocations (customer_payment_id);
CREATE INDEX IF NOT EXISTS idx_pos_payment_allocations_order
    ON public.pos_payment_allocations (sales_order_id, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_payment_allocations TO nexestate_app;
ALTER TABLE public.pos_payment_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_payment_allocations ON public.pos_payment_allocations;
CREATE POLICY tenant_isolation_pos_payment_allocations ON public.pos_payment_allocations
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 6. Split-Tender Order Payment Legs (Cash + UPI + Card + Credit + Advance + Async states)
CREATE TABLE IF NOT EXISTS public.sales_order_payments (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    sales_order_id VARCHAR(36) NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
    payment_method VARCHAR(32) NOT NULL
        CHECK (payment_method IN ('CASH', 'UPI', 'CARD', 'CREDIT', 'ADVANCE', 'BANK_TRANSFER', 'OTHER')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    tendered_paise BIGINT CHECK (tendered_paise IS NULL OR tendered_paise >= 0),
    change_returned_paise BIGINT NOT NULL DEFAULT 0 CHECK (change_returned_paise >= 0),
    payment_state VARCHAR(16) NOT NULL DEFAULT 'CAPTURED'
        CHECK (payment_state IN ('PENDING', 'CAPTURED', 'FAILED')),
    external_reference VARCHAR(128),
    finance_account_id VARCHAR(36) REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
    finance_transaction_id VARCHAR(36) REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    customer_payment_id VARCHAR(36) REFERENCES public.pos_customer_payments(id) ON DELETE SET NULL,
    cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    cashier_name VARCHAR(128),
    captured_at TIMESTAMP WITH TIME ZONE,
    failed_reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sales_order_payments_order
    ON public.sales_order_payments (organization_id, sales_order_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_sales_order_payments_biz_state
    ON public.sales_order_payments (organization_id, business_id, payment_state, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_order_payments TO nexestate_app;
ALTER TABLE public.sales_order_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_sales_order_payments ON public.sales_order_payments;
CREATE POLICY tenant_isolation_sales_order_payments ON public.sales_order_payments
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- Backfill one payment leg per existing non-voided order so split-tender reporting works seamlessly.
-- Semantics: a CREDIT leg in state CAPTURED means the receivable was booked
-- (credit extended), NOT that cash was collected — sales_orders.paid_paise
-- remains 0 and payment_status UNPAID for those orders. Collection reports
-- must key off paid_paise/payment_status (or exclude CREDIT legs), never a
-- bare SUM over CAPTURED legs. New checkouts follow the same convention.
INSERT INTO public.sales_order_payments (
    id, organization_id, business_id, sales_order_id, payment_method,
    amount_paise, tendered_paise, change_returned_paise, payment_state,
    finance_transaction_id, cashier_id, cashier_name, captured_at, created_at, updated_at
)
SELECT
    'pay-bf-' || LEFT(so.id, 28),
    so.organization_id,
    so.business_id,
    so.id,
    CASE
        WHEN so.payment_method IN ('CASH', 'UPI', 'CARD', 'CREDIT', 'ADVANCE', 'BANK_TRANSFER', 'OTHER')
            THEN so.payment_method
        ELSE 'OTHER'
    END,
    so.total_paise,
    so.cash_tendered_paise,
    COALESCE(so.change_returned_paise, 0),
    'CAPTURED',
    so.finance_transaction_id,
    so.cashier_id,
    so.cashier_name,
    so.created_at,
    so.created_at,
    so.created_at
FROM public.sales_orders so
WHERE so.status = 'COMPLETED'
  AND so.total_paise > 0
  AND NOT EXISTS (
      SELECT 1 FROM public.sales_order_payments p WHERE p.sales_order_id = so.id
  )
ON CONFLICT (id) DO NOTHING;

-- 7. Held / Parked Orders per business counter
CREATE TABLE IF NOT EXISTS public.pos_held_orders (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    cashier_name VARCHAR(128),
    customer_id VARCHAR(36) REFERENCES public.pos_customers(id) ON DELETE SET NULL,
    hold_label VARCHAR(128),
    items_json JSONB NOT NULL,
    discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    customer_notes TEXT,
    status VARCHAR(16) NOT NULL DEFAULT 'HELD' CHECK (status IN ('HELD', 'RESUMED', 'CANCELLED')),
    resumed_order_id VARCHAR(36) REFERENCES public.sales_orders(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pos_held_orders_biz_status
    ON public.pos_held_orders (organization_id, business_id, status, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_held_orders TO nexestate_app;
ALTER TABLE public.pos_held_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_held_orders ON public.pos_held_orders;
CREATE POLICY tenant_isolation_pos_held_orders ON public.pos_held_orders
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 8. Partial Line-Item Returns & Credit Notes
ALTER TABLE public.sales_order_items
    ADD COLUMN IF NOT EXISTS returned_quantity INT NOT NULL DEFAULT 0;

ALTER TABLE public.sales_order_items
    DROP CONSTRAINT IF EXISTS chk_sales_order_items_returned_qty;
ALTER TABLE public.sales_order_items
    ADD CONSTRAINT chk_sales_order_items_returned_qty
    CHECK (returned_quantity >= 0 AND returned_quantity <= quantity);

CREATE TABLE IF NOT EXISTS public.sales_returns (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    sales_order_id VARCHAR(36) NOT NULL REFERENCES public.sales_orders(id) ON DELETE RESTRICT,
    credit_note_number VARCHAR(64) NOT NULL,
    terminal_prefix VARCHAR(16) NOT NULL DEFAULT 'ONLINE'
        CHECK (terminal_prefix ~ '^[A-Z0-9]{1,16}$'),
    subtotal_paise BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    round_off_paise INT NOT NULL DEFAULT 0,
    total_refund_paise BIGINT NOT NULL CHECK (total_refund_paise >= 0),
    refund_method VARCHAR(32) NOT NULL
        CHECK (refund_method IN ('CASH', 'UPI', 'CARD', 'CREDIT_ADJUSTMENT', 'ADVANCE_CREDIT')),
    finance_account_id VARCHAR(36) REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
    finance_transaction_id VARCHAR(36) REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    cashier_name VARCHAR(128),
    override_by_cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    override_by_cashier_name VARCHAR(128),
    status VARCHAR(16) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'VOIDED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_sales_returns_credit_note UNIQUE (organization_id, business_id, credit_note_number)
);

CREATE INDEX IF NOT EXISTS idx_sales_returns_order
    ON public.sales_returns (organization_id, sales_order_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_returns TO nexestate_app;
ALTER TABLE public.sales_returns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_sales_returns ON public.sales_returns;
CREATE POLICY tenant_isolation_sales_returns ON public.sales_returns
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.sales_return_items (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    sales_return_id VARCHAR(36) NOT NULL REFERENCES public.sales_returns(id) ON DELETE CASCADE,
    sales_order_item_id VARCHAR(36) NOT NULL REFERENCES public.sales_order_items(id) ON DELETE RESTRICT,
    product_id VARCHAR(36) REFERENCES public.products(id) ON DELETE RESTRICT,
    product_name VARCHAR(255) NOT NULL,
    quantity INT NOT NULL CHECK (quantity >= 1),
    unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    refund_total_paise BIGINT NOT NULL CHECK (refund_total_paise >= 0),
    restock BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_sales_return_items_return
    ON public.sales_return_items (sales_return_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_return_items TO nexestate_app;
ALTER TABLE public.sales_return_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_sales_return_items ON public.sales_return_items;
CREATE POLICY tenant_isolation_sales_return_items ON public.sales_return_items
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 9. Vendor Billing (Partial Settlements, Open Dues & Async Digital States)
CREATE TABLE IF NOT EXISTS public.vendor_bills (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) REFERENCES public.businesses(id) ON DELETE RESTRICT,
    property_id VARCHAR(36) REFERENCES public.properties(id) ON DELETE RESTRICT,
    bill_number VARCHAR(64) NOT NULL,
    vendor_name VARCHAR(128) NOT NULL,
    vendor_gstin VARCHAR(15),
    category VARCHAR(64) NOT NULL DEFAULT 'SUPPLIES',
    bill_date DATE NOT NULL,
    due_date DATE,
    subtotal_paise BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    round_off_paise INT NOT NULL DEFAULT 0,
    total_paise BIGINT NOT NULL CHECK (total_paise > 0),
    paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_paise >= 0),
    amount_due_paise BIGINT NOT NULL CHECK (amount_due_paise >= 0),
    payment_status VARCHAR(24) NOT NULL DEFAULT 'UNPAID'
        CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'VOIDED')),
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_vendor_bills_gstin CHECK (
        vendor_gstin IS NULL OR vendor_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'
    )
);

-- Bill numbers are scoped per business (the same supplier invoice number can
-- legitimately repeat across shops in one org); property-only bills use ''.
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_bill_number
    ON public.vendor_bills (organization_id, COALESCE(business_id, ''), bill_number);

CREATE INDEX IF NOT EXISTS idx_vendor_bills_org_status
    ON public.vendor_bills (organization_id, payment_status, bill_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.vendor_bills TO nexestate_app;
ALTER TABLE public.vendor_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_vendor_bills ON public.vendor_bills;
CREATE POLICY tenant_isolation_vendor_bills ON public.vendor_bills
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.vendor_bill_payments (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    vendor_bill_id VARCHAR(36) NOT NULL REFERENCES public.vendor_bills(id) ON DELETE RESTRICT,
    payment_date DATE NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    payment_method VARCHAR(32) NOT NULL
        CHECK (payment_method IN ('CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER')),
    payment_state VARCHAR(16) NOT NULL DEFAULT 'CAPTURED'
        CHECK (payment_state IN ('PENDING', 'CAPTURED', 'FAILED')),
    external_reference VARCHAR(128),
    finance_account_id VARCHAR(36) REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
    finance_transaction_id VARCHAR(36) REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    recorded_by VARCHAR(64),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_vendor_bill_payments_bill
    ON public.vendor_bill_payments (organization_id, vendor_bill_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.vendor_bill_payments TO nexestate_app;
ALTER TABLE public.vendor_bill_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_vendor_bill_payments ON public.vendor_bill_payments;
CREATE POLICY tenant_isolation_vendor_bill_payments ON public.vendor_bill_payments
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 10. Rent Billing Parity (round_off, generated amount_due_paise, doc type & async digital states)
ALTER TABLE public.rent_charges
    ADD COLUMN IF NOT EXISTS round_off_paise INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS amount_due_paise BIGINT
        GENERATED ALWAYS AS (GREATEST(0, net_amount_paise - paid_amount_paise)) STORED,
    ADD COLUMN IF NOT EXISTS document_type VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE';

ALTER TABLE public.rent_charges
    DROP CONSTRAINT IF EXISTS chk_rent_charges_document_type;
ALTER TABLE public.rent_charges
    ADD CONSTRAINT chk_rent_charges_document_type
    CHECK (document_type IN ('TAX_INVOICE', 'ESTIMATE'));

ALTER TABLE public.rent_payments
    ADD COLUMN IF NOT EXISTS payment_state VARCHAR(16) NOT NULL DEFAULT 'CAPTURED',
    ADD COLUMN IF NOT EXISTS external_reference VARCHAR(128),
    ADD COLUMN IF NOT EXISTS captured_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS failed_reason TEXT;

ALTER TABLE public.rent_payments
    DROP CONSTRAINT IF EXISTS chk_rent_payments_state;
ALTER TABLE public.rent_payments
    ADD CONSTRAINT chk_rent_payments_state
    CHECK (payment_state IN ('PENDING', 'CAPTURED', 'FAILED'));

-- 11. Extend finance_transactions source_type constraint & idempotent unique index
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
          'dorm_payment'
      )
      AND status = 'posted';
