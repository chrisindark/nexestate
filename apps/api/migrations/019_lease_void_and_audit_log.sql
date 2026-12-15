-- ============================================================================
-- Migration: 019_lease_void_and_audit_log.sql
-- Purpose:
--   1. Allow soft-delete ('void') status on leases with void metadata columns.
--   2. Add append-only lease_audit_logs ledger capturing every lease edit and
--      lifecycle transition (who, when, reason, and before/after field diffs).
-- Notes:
--   - Runs inside a transaction by default with lock_timeout bounded (default 5s).
--   - RLS enabled on lease_audit_logs for tenant boundary isolation.
-- ============================================================================

-- 1. Allow 'void' status on public.leases and store void metadata
DO $$
DECLARE
    c RECORD;
BEGIN
    FOR c IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.leases'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%status%'
    LOOP
        EXECUTE format('ALTER TABLE public.leases DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE public.leases
    ADD CONSTRAINT leases_status_check
    CHECK (status IN ('draft', 'active', 'expired', 'terminated', 'renewed', 'void'));

ALTER TABLE public.leases
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS voided_by VARCHAR(64),
    ADD COLUMN IF NOT EXISTS void_reason TEXT;

-- 2. Append-only Lease Edit & Lifecycle Audit Ledger
CREATE TABLE IF NOT EXISTS public.lease_audit_logs (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    lease_id VARCHAR(36) NOT NULL REFERENCES public.leases(id) ON DELETE CASCADE,
    action VARCHAR(32) NOT NULL CHECK (
        action IN (
            'created',
            'updated',
            'activated',
            'expired',
            'terminated',
            'renewed',
            'voided',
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

CREATE INDEX IF NOT EXISTS idx_lease_audit_logs_lease
    ON public.lease_audit_logs (organization_id, lease_id, created_at DESC);

-- Append-only ledger: application role can only read and insert audit rows
GRANT SELECT, INSERT ON TABLE public.lease_audit_logs TO nexestate_app;

ALTER TABLE public.lease_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_lease_audit_logs ON public.lease_audit_logs;
CREATE POLICY tenant_isolation_lease_audit_logs ON public.lease_audit_logs
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
