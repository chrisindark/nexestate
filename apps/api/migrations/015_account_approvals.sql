-- ============================================================================
-- Migration: 015_account_approvals.sql
-- Point 7: Vouch-only signup approval & superadmin accept/revoke gate.
--
-- Platform-scoped (not tenant-owned): rows are keyed by Supabase auth user id.
-- RLS allows a user to see/insert only their own pending row; status decisions
-- are restricted to requests carrying app.is_platform_admin = 'on', which the
-- API sets only for identities in the server-side PLATFORM_ADMIN_* allowlist.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.account_approvals (
    user_id VARCHAR(255) PRIMARY KEY,
    preferred_organization_id VARCHAR(36),
    email VARCHAR(255),
    full_name TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'revoked')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_by VARCHAR(255),
    decided_at TIMESTAMP WITH TIME ZONE,
    decision_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_account_approvals_status
    ON public.account_approvals(status, created_at);

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT COALESCE(pg_catalog.current_setting('app.is_platform_admin', true), '') = 'on';
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO nexestate_app;

GRANT SELECT, INSERT, UPDATE ON TABLE public.account_approvals TO nexestate_app;
ALTER TABLE public.account_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS account_approvals_select ON public.account_approvals;
CREATE POLICY account_approvals_select ON public.account_approvals
    FOR SELECT TO nexestate_app
    USING (user_id = public.current_user_id() OR public.is_platform_admin());

DROP POLICY IF EXISTS account_approvals_insert ON public.account_approvals;
CREATE POLICY account_approvals_insert ON public.account_approvals
    FOR INSERT TO nexestate_app
    WITH CHECK (
        (user_id = public.current_user_id() AND status = 'pending')
        OR public.is_platform_admin()
    );

DROP POLICY IF EXISTS account_approvals_update ON public.account_approvals;
CREATE POLICY account_approvals_update ON public.account_approvals
    FOR UPDATE TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
