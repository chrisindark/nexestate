-- ============================================================================
-- Migration: 006_tenants_leases_rent.sql
-- Phase 2: Tenants and rent
-- Notes:
--   - All monetary amounts stored as BIGINT integer paise (1 INR = 100 paise).
--   - All date-only concepts stored as DATE (calendar dates in Asia/Kolkata).
--   - Payment receipts and adjustments are immutable / auditable (never deleted).
--   - RLS enabled on all tables for tenant boundary isolation.
-- ============================================================================

-- 1. Tenants (person or company identity, separate from leases)
CREATE TABLE IF NOT EXISTS public.tenants (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    tenant_type VARCHAR(32) NOT NULL CHECK (tenant_type IN ('individual', 'company')),
    name VARCHAR(255) NOT NULL,
    contact_person VARCHAR(255),
    phone VARCHAR(32),
    alternate_phone VARCHAR(32),
    email VARCHAR(255),
    id_proof_type VARCHAR(64),
    id_proof_number VARCHAR(128),
    permanent_address TEXT,
    emergency_contact_name VARCHAR(255),
    emergency_contact_phone VARCHAR(32),
    notes TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tenants_org_status
    ON public.tenants(organization_id, status);

-- 2. Leases / Tenancy Agreements
CREATE TABLE IF NOT EXISTS public.leases (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    tenant_id VARCHAR(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    lease_number VARCHAR(64) NOT NULL,
    lease_type VARCHAR(32) NOT NULL DEFAULT 'residential' CHECK (lease_type IN ('residential', 'commercial')),
    previous_lease_id VARCHAR(36) REFERENCES public.leases(id) ON DELETE SET NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    monthly_rent_paise BIGINT NOT NULL CHECK (monthly_rent_paise >= 0),
    security_deposit_paise BIGINT NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
    deposit_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (deposit_paid_paise >= 0),
    billing_frequency VARCHAR(32) NOT NULL DEFAULT 'monthly' CHECK (billing_frequency IN ('monthly', 'quarterly', 'annual')),
    due_day INT NOT NULL DEFAULT 5 CHECK (due_day BETWEEN 1 AND 31),
    grace_period_days INT NOT NULL DEFAULT 0 CHECK (grace_period_days >= 0),
    escalation_percent_bps INT NOT NULL DEFAULT 0 CHECK (escalation_percent_bps >= 0),
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'expired', 'terminated', 'renewed')),
    termination_date DATE,
    termination_reason TEXT,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_lease_number UNIQUE (organization_id, lease_number),
    CONSTRAINT chk_lease_dates CHECK (end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_leases_org_status
    ON public.leases(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_leases_tenant
    ON public.leases(organization_id, tenant_id);
CREATE INDEX IF NOT EXISTS idx_leases_end_date
    ON public.leases(organization_id, end_date) WHERE status = 'active';

-- 3. Lease-Space Allocations (a lease can link to one or more spaces)
CREATE TABLE IF NOT EXISTS public.lease_spaces (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    lease_id VARCHAR(36) NOT NULL REFERENCES public.leases(id) ON DELETE CASCADE,
    space_id VARCHAR(36) NOT NULL REFERENCES public.spaces(id) ON DELETE RESTRICT,
    allocated_rent_paise BIGINT CHECK (allocated_rent_paise IS NULL OR allocated_rent_paise >= 0),
    start_date DATE NOT NULL,
    end_date DATE,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_lease_space UNIQUE (lease_id, space_id)
);

CREATE INDEX IF NOT EXISTS idx_lease_spaces_space_active
    ON public.lease_spaces(organization_id, space_id, status);
CREATE INDEX IF NOT EXISTS idx_lease_spaces_lease
    ON public.lease_spaces(lease_id);

-- 4. Lease Term History (preserves historical rent terms when a lease changes)
CREATE TABLE IF NOT EXISTS public.lease_term_history (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    lease_id VARCHAR(36) NOT NULL REFERENCES public.leases(id) ON DELETE CASCADE,
    effective_from DATE NOT NULL,
    effective_to DATE,
    monthly_rent_paise BIGINT NOT NULL CHECK (monthly_rent_paise >= 0),
    security_deposit_paise BIGINT NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
    billing_frequency VARCHAR(32) NOT NULL CHECK (billing_frequency IN ('monthly', 'quarterly', 'annual')),
    due_day INT NOT NULL CHECK (due_day BETWEEN 1 AND 31),
    change_reason TEXT,
    changed_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lease_term_history_lease
    ON public.lease_term_history(lease_id, effective_from);

-- 5. Rent Charges / Schedules
CREATE TABLE IF NOT EXISTS public.rent_charges (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    lease_id VARCHAR(36) NOT NULL REFERENCES public.leases(id) ON DELETE RESTRICT,
    tenant_id VARCHAR(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    charge_number VARCHAR(64) NOT NULL,
    charge_type VARCHAR(32) NOT NULL DEFAULT 'rent' CHECK (charge_type IN ('rent', 'prorated_rent', 'deposit', 'late_fee', 'utility', 'other')),
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    due_date DATE NOT NULL,
    base_amount_paise BIGINT NOT NULL CHECK (base_amount_paise >= 0),
    adjustment_paise BIGINT NOT NULL DEFAULT 0,
    net_amount_paise BIGINT NOT NULL CHECK (net_amount_paise >= 0),
    paid_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_paise >= 0),
    status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partially_paid', 'paid', 'waived', 'void')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_rent_charge_number UNIQUE (organization_id, charge_number),
    CONSTRAINT chk_rent_charge_period CHECK (period_end >= period_start)
);

-- Prevent duplicate scheduled rent generation for the same lease & period
CREATE UNIQUE INDEX IF NOT EXISTS uq_rent_charge_scheduled_period
    ON public.rent_charges(lease_id, period_start, period_end)
    WHERE charge_type IN ('rent', 'prorated_rent') AND status != 'void';

CREATE INDEX IF NOT EXISTS idx_rent_charges_org_due
    ON public.rent_charges(organization_id, due_date, status);
CREATE INDEX IF NOT EXISTS idx_rent_charges_lease
    ON public.rent_charges(lease_id, period_start);
CREATE INDEX IF NOT EXISTS idx_rent_charges_tenant
    ON public.rent_charges(organization_id, tenant_id, status);

-- 6. Rent Payments / Receipts (immutable; corrected via auditable reversals)
CREATE TABLE IF NOT EXISTS public.rent_payments (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    tenant_id VARCHAR(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    lease_id VARCHAR(36) REFERENCES public.leases(id) ON DELETE RESTRICT,
    receipt_number VARCHAR(64) NOT NULL,
    payment_date DATE NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    allocated_paise BIGINT NOT NULL DEFAULT 0 CHECK (allocated_paise >= 0),
    unallocated_paise BIGINT NOT NULL DEFAULT 0 CHECK (unallocated_paise >= 0),
    payment_method VARCHAR(32) NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER')),
    reference_number VARCHAR(128),
    status VARCHAR(32) NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
    reversed_at TIMESTAMP WITH TIME ZONE,
    reversal_reason TEXT,
    reversed_by VARCHAR(64),
    recorded_by VARCHAR(64),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_rent_receipt_number UNIQUE (organization_id, receipt_number),
    CONSTRAINT chk_payment_allocation_sum CHECK (allocated_paise + unallocated_paise = amount_paise)
);

CREATE INDEX IF NOT EXISTS idx_rent_payments_org_date
    ON public.rent_payments(organization_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_rent_payments_tenant
    ON public.rent_payments(organization_id, tenant_id);

-- 7. Payment-to-Charge Allocations
CREATE TABLE IF NOT EXISTS public.rent_payment_allocations (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    payment_id VARCHAR(36) NOT NULL REFERENCES public.rent_payments(id) ON DELETE RESTRICT,
    charge_id VARCHAR(36) NOT NULL REFERENCES public.rent_charges(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reversed')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rent_allocations_payment
    ON public.rent_payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_rent_allocations_charge
    ON public.rent_payment_allocations(charge_id, status);

-- 8. Auditable Charge Adjustments / Waivers / Late Fees
CREATE TABLE IF NOT EXISTS public.rent_adjustments (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    charge_id VARCHAR(36) NOT NULL REFERENCES public.rent_charges(id) ON DELETE RESTRICT,
    adjustment_type VARCHAR(32) NOT NULL CHECK (adjustment_type IN ('waiver', 'discount', 'late_fee', 'correction')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise != 0),
    reason TEXT NOT NULL,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rent_adjustments_charge
    ON public.rent_adjustments(charge_id);

-- 9. Security Deposit Transactions
CREATE TABLE IF NOT EXISTS public.deposit_transactions (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    lease_id VARCHAR(36) NOT NULL REFERENCES public.leases(id) ON DELETE RESTRICT,
    tenant_id VARCHAR(36) NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    transaction_type VARCHAR(32) NOT NULL CHECK (transaction_type IN ('received', 'refunded', 'deducted')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    transaction_date DATE NOT NULL,
    payment_method VARCHAR(32) NOT NULL DEFAULT 'UPI' CHECK (payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER')),
    reference_number VARCHAR(128),
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_deposit_transactions_lease
    ON public.deposit_transactions(lease_id, transaction_date);

-- Grants to least-privilege application role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.tenants,
    public.leases,
    public.lease_spaces,
    public.lease_term_history,
    public.rent_charges,
    public.rent_payments,
    public.rent_payment_allocations,
    public.rent_adjustments,
    public.deposit_transactions
TO nexestate_app;

-- Enable Row Level Security & tenant isolation policies
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lease_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lease_term_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rent_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rent_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rent_payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rent_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deposit_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_tenants ON public.tenants;
CREATE POLICY tenant_isolation_tenants ON public.tenants
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_leases ON public.leases;
CREATE POLICY tenant_isolation_leases ON public.leases
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_lease_spaces ON public.lease_spaces;
CREATE POLICY tenant_isolation_lease_spaces ON public.lease_spaces
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_lease_term_history ON public.lease_term_history;
CREATE POLICY tenant_isolation_lease_term_history ON public.lease_term_history
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_rent_charges ON public.rent_charges;
CREATE POLICY tenant_isolation_rent_charges ON public.rent_charges
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_rent_payments ON public.rent_payments;
CREATE POLICY tenant_isolation_rent_payments ON public.rent_payments
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_rent_payment_allocations ON public.rent_payment_allocations;
CREATE POLICY tenant_isolation_rent_payment_allocations ON public.rent_payment_allocations
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_rent_adjustments ON public.rent_adjustments;
CREATE POLICY tenant_isolation_rent_adjustments ON public.rent_adjustments
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_deposit_transactions ON public.deposit_transactions;
CREATE POLICY tenant_isolation_deposit_transactions ON public.deposit_transactions
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
