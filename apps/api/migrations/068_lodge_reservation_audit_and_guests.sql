-- ============================================================================
-- Migration: 068_lodge_reservation_audit_and_guests.sql
-- Purpose:
--   1. Add void attribution & void-and-repost lineage columns to lodge_charges
--      (voided_at, voided_by, replaces_charge_id, source_event).
--   2. Add lodge_reservation_guests join table so reservations can register
--      multiple full lodge_guests profiles (with IDs/documents in the existing
--      org-vault documents table under entity_type = 'lodge_guest_id').
--      Backfills existing primary guests from lodge_reservations.guest_id.
--   3. Add append-only lodge_reservation_audit_logs ledger (mirroring
--      lease_audit_logs) capturing edits, revert check-ins, guest changes,
--      and folio/payment actions with actor, reason, and before/after diffs.
-- Notes:
--   - RLS enforced for tenant isolation via public.current_organization_id().
--   - lodge_reservation_audit_logs is strictly append-only (SELECT, INSERT).
-- ============================================================================

-- 1. Charge void attribution, lineage, and origin tag
ALTER TABLE public.lodge_charges
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS voided_by VARCHAR(64),
    ADD COLUMN IF NOT EXISTS replaces_charge_id VARCHAR(36)
        REFERENCES public.lodge_charges(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_event VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_lodge_charges_replaces
    ON public.lodge_charges (organization_id, replaces_charge_id)
    WHERE replaces_charge_id IS NOT NULL;

-- 2. Reservation <-> Guest join table (multi-guest stays)
CREATE TABLE IF NOT EXISTS public.lodge_reservation_guests (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.lodge_reservations(id) ON DELETE CASCADE,
    guest_id VARCHAR(36) NOT NULL REFERENCES public.lodge_guests(id) ON DELETE RESTRICT,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    guest_role VARCHAR(24) NOT NULL DEFAULT 'co_guest'
        CHECK (guest_role IN ('primary', 'co_guest', 'child')),
    notes TEXT,
    added_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_lodge_res_guest UNIQUE (organization_id, reservation_id, guest_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_lodge_res_primary_guest
    ON public.lodge_reservation_guests (organization_id, reservation_id)
    WHERE is_primary = TRUE;

CREATE INDEX IF NOT EXISTS idx_lodge_res_guests_reservation
    ON public.lodge_reservation_guests (organization_id, reservation_id);

CREATE INDEX IF NOT EXISTS idx_lodge_res_guests_guest
    ON public.lodge_reservation_guests (organization_id, guest_id);

-- Backfill existing reservations' primary guests
INSERT INTO public.lodge_reservation_guests (
    id, organization_id, reservation_id, guest_id, is_primary, guest_role, added_by, created_at
)
SELECT
    'lrg-' || substr(md5(r.organization_id || ':' || r.id || ':' || r.guest_id), 1, 12),
    r.organization_id,
    r.id,
    r.guest_id,
    TRUE,
    'primary',
    r.created_by,
    r.created_at
FROM public.lodge_reservations r
ON CONFLICT (organization_id, reservation_id, guest_id) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lodge_reservation_guests TO nexestate_app;

ALTER TABLE public.lodge_reservation_guests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_lodge_reservation_guests ON public.lodge_reservation_guests;
CREATE POLICY tenant_isolation_lodge_reservation_guests ON public.lodge_reservation_guests
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 3. Append-only Lodge Reservation Audit Ledger
CREATE TABLE IF NOT EXISTS public.lodge_reservation_audit_logs (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.lodge_reservations(id) ON DELETE CASCADE,
    action VARCHAR(32) NOT NULL CHECK (
        action IN (
            'created',
            'updated',
            'checked_in',
            'check_in_reverted',
            'extended',
            'checked_out',
            'cancelled',
            'no_show',
            'guest_added',
            'guest_removed',
            'charge_added',
            'charge_voided',
            'payment_recorded',
            'payment_reversed'
        )
    ),
    actor_user_id VARCHAR(64),
    actor_name VARCHAR(255),
    actor_email VARCHAR(255),
    reason TEXT,
    changes JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lodge_res_audit_logs_res
    ON public.lodge_reservation_audit_logs (organization_id, reservation_id, created_at DESC);

REVOKE ALL ON TABLE public.lodge_reservation_audit_logs FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.lodge_reservation_audit_logs FROM nexestate_app;
GRANT SELECT, INSERT ON TABLE public.lodge_reservation_audit_logs TO nexestate_app;

ALTER TABLE public.lodge_reservation_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_lodge_res_audit_logs_select ON public.lodge_reservation_audit_logs;
CREATE POLICY tenant_isolation_lodge_res_audit_logs_select ON public.lodge_reservation_audit_logs
    FOR SELECT
    TO nexestate_app
    USING (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_lodge_res_audit_logs_insert ON public.lodge_reservation_audit_logs;
CREATE POLICY tenant_isolation_lodge_res_audit_logs_insert ON public.lodge_reservation_audit_logs
    FOR INSERT
    TO nexestate_app
    WITH CHECK (organization_id = public.current_organization_id());
