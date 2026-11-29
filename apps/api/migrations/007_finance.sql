-- ============================================================================
-- Migration: 007_finance.sql
-- Phase 3: Finance (accounts, categories, ledger transactions, reconciliation)
-- Notes:
--   - All monetary amounts stored as BIGINT integer paise (1 INR = 100 paise).
--   - All date-only concepts stored as DATE (calendar dates in Asia/Kolkata).
--   - Posted transactions are immutable; corrections/refunds/reversals create
--     auditable records or mark status = 'reversed' without silent overwrites.
--   - Partial unique index on (organization_id, source_type, source_id) prevents
--     double-counting reconciled rent payments, POS sales, or shop expenses.
-- ============================================================================

-- 1. Financial Accounts (Cash drawers, bank accounts, UPI wallets)
CREATE TABLE IF NOT EXISTS public.finance_accounts (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name VARCHAR(128) NOT NULL,
    account_type VARCHAR(32) NOT NULL CHECK (account_type IN ('cash', 'bank', 'upi', 'card_terminal', 'other')),
    opening_balance_paise BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_finance_account_name UNIQUE (organization_id, name)
);

CREATE INDEX IF NOT EXISTS idx_finance_accounts_org_status
    ON public.finance_accounts(organization_id, status);

-- 2. Income & Expense Categories
CREATE TABLE IF NOT EXISTS public.finance_categories (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name VARCHAR(128) NOT NULL,
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('income', 'expense')),
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_finance_category_name UNIQUE (organization_id, kind, name)
);

CREATE INDEX IF NOT EXISTS idx_finance_categories_org_kind
    ON public.finance_categories(organization_id, kind, status);

-- 3. Financial Transactions Ledger
CREATE TABLE IF NOT EXISTS public.finance_transactions (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    transaction_number VARCHAR(64) NOT NULL,
    transaction_date DATE NOT NULL,
    transaction_type VARCHAR(32) NOT NULL CHECK (transaction_type IN ('income', 'expense', 'transfer', 'refund')),
    account_id VARCHAR(36) NOT NULL REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
    transfer_account_id VARCHAR(36) REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
    category_id VARCHAR(36) REFERENCES public.finance_categories(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    payment_method VARCHAR(32) NOT NULL DEFAULT 'UPI' CHECK (payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER')),
    counterparty VARCHAR(255),
    reference_number VARCHAR(128),
    attachment_url TEXT,
    attachment_name VARCHAR(255),
    property_id VARCHAR(36) REFERENCES public.properties(id) ON DELETE RESTRICT,
    business_id VARCHAR(36) REFERENCES public.businesses(id) ON DELETE RESTRICT,
    lease_id VARCHAR(36) REFERENCES public.leases(id) ON DELETE RESTRICT,
    source_type VARCHAR(32) NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'rent_payment', 'pos_sale', 'shop_expense', 'correction', 'refund')),
    source_id VARCHAR(64),
    related_transaction_id VARCHAR(36) REFERENCES public.finance_transactions(id) ON DELETE RESTRICT,
    status VARCHAR(32) NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
    reversed_at TIMESTAMP WITH TIME ZONE,
    reversal_reason TEXT,
    reversed_by VARCHAR(64),
    recorded_by VARCHAR(64),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_finance_tx_number UNIQUE (organization_id, transaction_number),
    CONSTRAINT chk_finance_transfer_accounts CHECK (
        transaction_type != 'transfer'
        OR (transfer_account_id IS NOT NULL AND transfer_account_id != account_id)
    ),
    CONSTRAINT chk_finance_category_required CHECK (
        transaction_type = 'transfer' OR category_id IS NOT NULL
    )
);

-- Prevents double-counting or duplicate posting of the same rent receipt, POS sale, or shop expense
CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_source_posted
    ON public.finance_transactions(organization_id, source_type, source_id)
    WHERE source_id IS NOT NULL
      AND source_type IN ('rent_payment', 'pos_sale', 'shop_expense')
      AND status = 'posted';

CREATE INDEX IF NOT EXISTS idx_finance_tx_org_date
    ON public.finance_transactions(organization_id, transaction_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_finance_tx_org_type_status
    ON public.finance_transactions(organization_id, transaction_type, status);
CREATE INDEX IF NOT EXISTS idx_finance_tx_property
    ON public.finance_transactions(organization_id, property_id) WHERE property_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_finance_tx_business
    ON public.finance_transactions(organization_id, business_id) WHERE business_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_finance_tx_lease
    ON public.finance_transactions(organization_id, lease_id) WHERE lease_id IS NOT NULL;

-- Grants to least-privilege application role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.finance_accounts,
    public.finance_categories,
    public.finance_transactions
TO nexestate_app;

-- Enable Row Level Security & tenant isolation policies
ALTER TABLE public.finance_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_finance_accounts ON public.finance_accounts;
CREATE POLICY tenant_isolation_finance_accounts ON public.finance_accounts
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_finance_categories ON public.finance_categories;
CREATE POLICY tenant_isolation_finance_categories ON public.finance_categories
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_finance_transactions ON public.finance_transactions;
CREATE POLICY tenant_isolation_finance_transactions ON public.finance_transactions
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
