-- ============================================================================
-- Migration: 069_dorm_allocation_audit_and_resident_docs.sql
-- Purpose:
--   1. Add void attribution, lineage, and origin columns to dorm_fee_charges
--      (void_reason, voided_at, voided_by, replaces_charge_id, source_event).
--   2. Allow 'dorm_resident_id' documents in the private org-vault documents
--      table so dormitory resident ID scans are stored securely with RLS.
--   3. Add append-only dorm_allocation_audit_logs ledger (mirroring
--      lodge_reservation_audit_logs & lease_audit_logs) capturing edits,
--      move-in reversals, transfers, and fee/payment/deposit actions.
-- Notes:
--   - RLS enforced via public.current_organization_id().
--   - dorm_allocation_audit_logs is strictly append-only (SELECT, INSERT).
-- ============================================================================

-- 1. Dorm fee charge void attribution, lineage, and origin tag
ALTER TABLE public.dorm_fee_charges
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS voided_by VARCHAR(64),
    ADD COLUMN IF NOT EXISTS replaces_charge_id VARCHAR(36)
        REFERENCES public.dorm_fee_charges(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_event VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_dorm_fee_charges_replaces
    ON public.dorm_fee_charges (organization_id, replaces_charge_id)
    WHERE replaces_charge_id IS NOT NULL;

-- 2. Extend private Document Vault entity_type constraint with dorm_resident_id
ALTER TABLE public.documents
    DROP CONSTRAINT IF EXISTS documents_entity_type_check;

ALTER TABLE public.documents
    ADD CONSTRAINT documents_entity_type_check CHECK (
        entity_type IN (
            'tenant_kyc',
            'lease',
            'lodge_guest_id',
            'dorm_resident_id',
            'expense_receipt',
            'vendor_bill',
            'support_ticket',
            'general'
        )
    );

-- 3. Append-only Dormitory Allocation Audit Ledger
CREATE TABLE IF NOT EXISTS public.dorm_allocation_audit_logs (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    allocation_id VARCHAR(36) NOT NULL REFERENCES public.dorm_allocations(id) ON DELETE CASCADE,
    action VARCHAR(32) NOT NULL CHECK (
        action IN (
            'created',
            'updated',
            'moved_in',
            'move_in_reverted',
            'extended',
            'transferred',
            'moved_out',
            'cancelled',
            'charge_added',
            'charge_voided',
            'payment_recorded',
            'payment_reversed',
            'deposit_recorded'
        )
    ),
    actor_user_id VARCHAR(64),
    actor_name VARCHAR(255),
    actor_email VARCHAR(255),
    reason TEXT,
    changes JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dorm_alloc_audit_logs_alloc
    ON public.dorm_allocation_audit_logs (organization_id, allocation_id, created_at DESC);

REVOKE ALL ON TABLE public.dorm_allocation_audit_logs FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.dorm_allocation_audit_logs FROM nexestate_app;
GRANT SELECT, INSERT ON TABLE public.dorm_allocation_audit_logs TO nexestate_app;

ALTER TABLE public.dorm_allocation_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_dorm_alloc_audit_logs_select ON public.dorm_allocation_audit_logs;
CREATE POLICY tenant_isolation_dorm_alloc_audit_logs_select ON public.dorm_allocation_audit_logs
    FOR SELECT
    TO nexestate_app
    USING (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_dorm_alloc_audit_logs_insert ON public.dorm_allocation_audit_logs;
CREATE POLICY tenant_isolation_dorm_alloc_audit_logs_insert ON public.dorm_allocation_audit_logs
    FOR INSERT
    TO nexestate_app
    WITH CHECK (organization_id = public.current_organization_id());
