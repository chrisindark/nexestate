-- ============================================================================
-- Migration: 018_impersonation_sessions.sql
-- Audited, scoped "view as customer" for platform administrators.
--
-- No new credentials or auth sessions are minted. The admin's verified JWT
-- stays in place; an optional x-impersonation-id request header makes the API
-- resolve the request under the subject's workspace instead. Every row records
-- both the actor and the subject, and only platform admins can read or write it.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.impersonation_sessions (
    id VARCHAR(36) PRIMARY KEY,
    actor_user_id VARCHAR(255) NOT NULL,
    subject_user_id VARCHAR(255) NOT NULL,
    subject_email VARCHAR(255),
    subject_full_name VARCHAR(255),
    subject_organization_id VARCHAR(36),
    reason TEXT NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_impersonation_not_self CHECK (actor_user_id <> subject_user_id)
);

-- One non-revoked session per admin; expired rows are revoked before insert.
CREATE UNIQUE INDEX IF NOT EXISTS uq_impersonation_active_actor
    ON public.impersonation_sessions (actor_user_id)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_impersonation_subject
    ON public.impersonation_sessions (subject_user_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.impersonation_sessions TO nexestate_app;

ALTER TABLE public.impersonation_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_admin_impersonation_sessions ON public.impersonation_sessions;
CREATE POLICY platform_admin_impersonation_sessions ON public.impersonation_sessions
    FOR ALL
    TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
