-- ============================================================================
-- Migration: 024_support_tickets.sql
-- P0.4 (second half): In-app customer support tickets.
--
-- Tenant-scoped by organization_id (every org member can create tickets and
-- view their own organization's tickets). Platform admins can read and update
-- ticket statuses across organizations only via the transaction-local
-- app.is_platform_admin = 'on' policy (PlatformAdminGuard), matching 022/023.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.support_tickets (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id VARCHAR(255) NOT NULL,
    email VARCHAR(255),
    subject VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
    route VARCHAR(255),
    app_version VARCHAR(64),
    correlation_id VARCHAR(64),
    consent_support_access BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_org_created
    ON public.support_tickets (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created
    ON public.support_tickets (status, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON TABLE public.support_tickets TO nexestate_app;

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_support_tickets_select ON public.support_tickets;
CREATE POLICY tenant_isolation_support_tickets_select ON public.support_tickets
    FOR SELECT
    TO nexestate_app
    USING (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_support_tickets_insert ON public.support_tickets;
CREATE POLICY tenant_isolation_support_tickets_insert ON public.support_tickets
    FOR INSERT
    TO nexestate_app
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_support_tickets_select ON public.support_tickets;
CREATE POLICY platform_admin_support_tickets_select ON public.support_tickets
    FOR SELECT
    TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_support_tickets_update ON public.support_tickets;
CREATE POLICY platform_admin_support_tickets_update ON public.support_tickets
    FOR UPDATE
    TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
