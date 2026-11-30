-- ============================================================================
-- Migration: 012_dormitory_operations.sql
-- Phase 5: Dormitory Operations
-- Notes:
--   - Models dormitory beds on top of existing spaces (space_type = 'dorm_bed').
--   - All monetary amounts stored as BIGINT integer paise (1 INR = 100 paise).
--   - All date-only concepts stored as DATE (calendar dates in Asia/Kolkata).
--   - Prevents conflicting active/reserved bed allocations, preserves transfer
--     history via previous_allocation_id, tracks fee charges, refundable
--     deposits (liability), immutable collections, and Finance reconciliation.
-- ============================================================================

-- 1. Dormitory Beds (linked 1:1 to spaces of type 'dorm_bed')
CREATE TABLE IF NOT EXISTS public.dorm_beds (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    space_id VARCHAR(36) NOT NULL REFERENCES public.spaces(id) ON DELETE RESTRICT,
    room_label VARCHAR(64) NOT NULL DEFAULT 'General Dorm',
    bed_type VARCHAR(32) NOT NULL DEFAULT 'single'
        CHECK (bed_type IN ('single', 'lower_bunk', 'upper_bunk')),
    gender_policy VARCHAR(16) NOT NULL DEFAULT 'mixed'
        CHECK (gender_policy IN ('mixed', 'male', 'female')),
    monthly_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (monthly_fee_paise >= 0),
    daily_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (daily_fee_paise >= 0),
    security_deposit_paise BIGINT NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
    is_sellable BOOLEAN NOT NULL DEFAULT TRUE,
    operational_status VARCHAR(32) NOT NULL DEFAULT 'available'
        CHECK (operational_status IN ('available', 'occupied', 'maintenance')),
    housekeeping_status VARCHAR(32) NOT NULL DEFAULT 'clean'
        CHECK (housekeeping_status IN ('clean', 'dirty', 'out_of_order')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_dorm_bed_space UNIQUE (organization_id, space_id)
);

CREATE INDEX IF NOT EXISTS idx_dorm_beds_org_status
    ON public.dorm_beds(organization_id, operational_status, housekeeping_status);

-- 2. Dormitory Residents
CREATE TABLE IF NOT EXISTS public.dorm_residents (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(32),
    email VARCHAR(255),
    id_proof_type VARCHAR(64),
    id_proof_number VARCHAR(128),
    emergency_contact_name VARCHAR(255),
    emergency_contact_phone VARCHAR(32),
    guardian_or_org VARCHAR(255),
    permanent_address TEXT,
    notes TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dorm_residents_org_status
    ON public.dorm_residents(organization_id, status);

-- 3. Bed Allocations (supports reserve, move-in, transfer chain, move-out)
CREATE TABLE IF NOT EXISTS public.dorm_allocations (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    allocation_number VARCHAR(64) NOT NULL,
    bed_id VARCHAR(36) NOT NULL REFERENCES public.dorm_beds(id) ON DELETE RESTRICT,
    resident_id VARCHAR(36) NOT NULL REFERENCES public.dorm_residents(id) ON DELETE RESTRICT,
    previous_allocation_id VARCHAR(36) REFERENCES public.dorm_allocations(id) ON DELETE SET NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly'
        CHECK (billing_cycle IN ('monthly', 'weekly', 'daily')),
    fee_amount_paise BIGINT NOT NULL CHECK (fee_amount_paise >= 0),
    security_deposit_paise BIGINT NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
    deposit_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (deposit_paid_paise >= 0),
    due_day INT NOT NULL DEFAULT 5 CHECK (due_day BETWEEN 1 AND 31),
    status VARCHAR(32) NOT NULL DEFAULT 'active'
        CHECK (status IN ('reserved', 'active', 'checked_out', 'transferred', 'cancelled')),
    checked_in_at TIMESTAMP WITH TIME ZONE,
    checked_out_at TIMESTAMP WITH TIME ZONE,
    transfer_reason TEXT,
    cancellation_reason TEXT,
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_dorm_allocation_number UNIQUE (organization_id, allocation_number),
    CONSTRAINT chk_dorm_alloc_dates CHECK (end_date IS NULL OR end_date >= start_date)
);

-- At most one active allocation per bed at any time
CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_active_bed
    ON public.dorm_allocations(bed_id)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_dorm_allocations_org_status
    ON public.dorm_allocations(organization_id, status, start_date);
CREATE INDEX IF NOT EXISTS idx_dorm_allocations_bed
    ON public.dorm_allocations(bed_id, status);
CREATE INDEX IF NOT EXISTS idx_dorm_allocations_resident
    ON public.dorm_allocations(organization_id, resident_id, created_at DESC);

-- 4. Dormitory Fee Charges
CREATE TABLE IF NOT EXISTS public.dorm_fee_charges (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    allocation_id VARCHAR(36) NOT NULL REFERENCES public.dorm_allocations(id) ON DELETE RESTRICT,
    resident_id VARCHAR(36) NOT NULL REFERENCES public.dorm_residents(id) ON DELETE RESTRICT,
    charge_number VARCHAR(64) NOT NULL,
    charge_type VARCHAR(32) NOT NULL DEFAULT 'bed_fee'
        CHECK (charge_type IN ('bed_fee', 'prorated_fee', 'late_fee', 'mess_utility', 'discount', 'other')),
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    due_date DATE NOT NULL,
    base_amount_paise BIGINT NOT NULL,
    adjustment_paise BIGINT NOT NULL DEFAULT 0,
    net_amount_paise BIGINT NOT NULL,
    paid_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_paise >= 0),
    status VARCHAR(32) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'partially_paid', 'paid', 'waived', 'void')),
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_dorm_charge_number UNIQUE (organization_id, charge_number),
    CONSTRAINT chk_dorm_charge_period CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_dorm_charges_alloc
    ON public.dorm_fee_charges(allocation_id, status);
CREATE INDEX IF NOT EXISTS idx_dorm_charges_org_due
    ON public.dorm_fee_charges(organization_id, due_date, status);

-- 5. Dormitory Fee Payments / Receipts (immutable; corrected via auditable reversals)
CREATE TABLE IF NOT EXISTS public.dorm_payments (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    allocation_id VARCHAR(36) NOT NULL REFERENCES public.dorm_allocations(id) ON DELETE RESTRICT,
    resident_id VARCHAR(36) NOT NULL REFERENCES public.dorm_residents(id) ON DELETE RESTRICT,
    receipt_number VARCHAR(64) NOT NULL,
    payment_date DATE NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    payment_method VARCHAR(32) NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER')),
    reference_number VARCHAR(128),
    status VARCHAR(32) NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
    reversed_at TIMESTAMP WITH TIME ZONE,
    reversal_reason TEXT,
    reversed_by VARCHAR(64),
    recorded_by VARCHAR(64),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_dorm_receipt_number UNIQUE (organization_id, receipt_number)
);

CREATE INDEX IF NOT EXISTS idx_dorm_payments_org_date
    ON public.dorm_payments(organization_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_dorm_payments_alloc
    ON public.dorm_payments(allocation_id, status);

-- 6. Dormitory Security Deposit Transactions (liability, excluded from operating income)
CREATE TABLE IF NOT EXISTS public.dorm_deposit_transactions (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    allocation_id VARCHAR(36) NOT NULL REFERENCES public.dorm_allocations(id) ON DELETE RESTRICT,
    resident_id VARCHAR(36) NOT NULL REFERENCES public.dorm_residents(id) ON DELETE RESTRICT,
    transaction_type VARCHAR(32) NOT NULL CHECK (transaction_type IN ('received', 'refunded', 'deducted')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    transaction_date DATE NOT NULL,
    payment_method VARCHAR(32) NOT NULL DEFAULT 'UPI' CHECK (payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER')),
    reference_number VARCHAR(128),
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dorm_deposits_alloc
    ON public.dorm_deposit_transactions(allocation_id, transaction_date);

-- 7. Extend Finance source_type constraint & unique index to support dorm_payment
ALTER TABLE public.finance_transactions
    DROP CONSTRAINT IF EXISTS finance_transactions_source_type_check;

ALTER TABLE public.finance_transactions
    ADD CONSTRAINT finance_transactions_source_type_check CHECK (
        source_type IN (
            'manual',
            'rent_payment',
            'pos_sale',
            'shop_expense',
            'lodge_payment',
            'dorm_payment',
            'correction',
            'refund'
        )
    );

DROP INDEX IF EXISTS public.uq_finance_source_posted;

CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_source_posted
    ON public.finance_transactions(organization_id, source_type, source_id)
    WHERE source_id IS NOT NULL
      AND source_type IN ('rent_payment', 'pos_sale', 'shop_expense', 'lodge_payment', 'dorm_payment')
      AND status = 'posted';

-- Grants to least-privilege application role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.dorm_beds,
    public.dorm_residents,
    public.dorm_allocations,
    public.dorm_fee_charges,
    public.dorm_payments,
    public.dorm_deposit_transactions
TO nexestate_app;

-- Enable Row Level Security & tenant isolation policies
ALTER TABLE public.dorm_beds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dorm_residents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dorm_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dorm_fee_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dorm_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dorm_deposit_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_dorm_beds ON public.dorm_beds;
CREATE POLICY tenant_isolation_dorm_beds ON public.dorm_beds
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_dorm_residents ON public.dorm_residents;
CREATE POLICY tenant_isolation_dorm_residents ON public.dorm_residents
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_dorm_allocations ON public.dorm_allocations;
CREATE POLICY tenant_isolation_dorm_allocations ON public.dorm_allocations
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_dorm_fee_charges ON public.dorm_fee_charges;
CREATE POLICY tenant_isolation_dorm_fee_charges ON public.dorm_fee_charges
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_dorm_payments ON public.dorm_payments;
CREATE POLICY tenant_isolation_dorm_payments ON public.dorm_payments
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_dorm_deposit_transactions ON public.dorm_deposit_transactions;
CREATE POLICY tenant_isolation_dorm_deposit_transactions ON public.dorm_deposit_transactions
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
