-- ============================================================================
-- Migration: 029_audit_logs.sql
-- Wave 1 / P2.1 (recording half): Append-only platform & tenant audit log.
--
-- Captures structured security, quota, admin, export, support, and feature
-- events with automatic correlation ID, IP, and impersonator attribution.
-- User-facing viewer UI (/settings) arrives in Wave 5 (P2.1).
--
-- Security:
--   - Append-only for nexestate_app (SELECT, INSERT only — no UPDATE/DELETE).
--   - RLS isolates tenant reads/writes to current_organization_id(), while
--     platform_admin policies allow platform-level events and admin queries.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id VARCHAR(36) PRIMARY KEY,
    -- SET NULL (not CASCADE): deleting an organization must not erase its
    -- audit trail; rows survive as platform-level history.
    organization_id VARCHAR(36) REFERENCES public.organizations(id) ON DELETE SET NULL,
    category VARCHAR(32) NOT NULL,
    action VARCHAR(64) NOT NULL,
    actor_user_id VARCHAR(255),
    actor_email VARCHAR(255),
    impersonator_user_id VARCHAR(255),
    impersonation_id VARCHAR(36),
    resource_type VARCHAR(64),
    resource_id VARCHAR(255),
    correlation_id VARCHAR(64),
    ip_address VARCHAR(64),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
    ON public.audit_logs (organization_id, created_at DESC)
    WHERE organization_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_category_created
    ON public.audit_logs (category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
    ON public.audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created
    ON public.audit_logs (actor_user_id, created_at DESC)
    WHERE actor_user_id IS NOT NULL;

REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM nexestate_app;
GRANT SELECT, INSERT ON TABLE public.audit_logs TO nexestate_app;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_audit_logs_select ON public.audit_logs;
CREATE POLICY tenant_isolation_audit_logs_select ON public.audit_logs
    FOR SELECT
    TO nexestate_app
    USING (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_audit_logs_insert ON public.audit_logs;
CREATE POLICY tenant_isolation_audit_logs_insert ON public.audit_logs
    FOR INSERT
    TO nexestate_app
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_audit_logs_select ON public.audit_logs;
CREATE POLICY platform_admin_audit_logs_select ON public.audit_logs
    FOR SELECT
    TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_audit_logs_insert ON public.audit_logs;
CREATE POLICY platform_admin_audit_logs_insert ON public.audit_logs
    FOR INSERT
    TO nexestate_app
    WITH CHECK (public.is_platform_admin());
