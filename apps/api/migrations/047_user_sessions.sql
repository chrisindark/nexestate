-- ============================================================================
-- Migration: 047_user_sessions.sql
-- P1.7: App-tracked per-device active sessions registry.
--
-- Why an app-owned table:
--   Supabase GoTrue Admin API (@supabase/auth-js@2.119.2) does not expose a
--   per-user session list endpoint (`GET /admin/users/:id/sessions`).
--   Recording hashed JWT `session_id` + device metadata on verified requests
--   lets users inspect every device seen by the Nexestate API and immediately
--   revoke an individual session server-side, complementing Supabase's
--   `POST /auth/v1/logout?scope=others`.
--
-- Security:
--   - Raw Supabase `session_id` claims are never stored; only SHA-256 digests
--     (`session_id_hash`) plus a short display prefix (`session_id_prefix`).
--   - Platform-scoped (keyed by verified `user_id`), protected by RLS using
--     `public.current_user_id()` matching `016_two_factor_totp.sql`.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_sessions (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL,
    session_id_hash VARCHAR(64) NOT NULL,
    session_id_prefix VARCHAR(12) NOT NULL,
    session_label VARCHAR(128),
    user_agent VARCHAR(512),
    ip_address VARCHAR(64),
    issued_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE,
    last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_user_sessions_user_hash UNIQUE (user_id, session_id_hash)
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_last_seen
    ON public.user_sessions (user_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_sessions_active_lookup
    ON public.user_sessions (user_id, session_id_hash)
    WHERE revoked_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_sessions TO nexestate_app;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_sessions_select ON public.user_sessions;
CREATE POLICY user_sessions_select ON public.user_sessions
    FOR SELECT TO nexestate_app
    USING (user_id = public.current_user_id());

DROP POLICY IF EXISTS user_sessions_insert ON public.user_sessions;
CREATE POLICY user_sessions_insert ON public.user_sessions
    FOR INSERT TO nexestate_app
    WITH CHECK (user_id = public.current_user_id());

DROP POLICY IF EXISTS user_sessions_update ON public.user_sessions;
CREATE POLICY user_sessions_update ON public.user_sessions
    FOR UPDATE TO nexestate_app
    USING (user_id = public.current_user_id())
    WITH CHECK (user_id = public.current_user_id());

DROP POLICY IF EXISTS user_sessions_delete ON public.user_sessions;
CREATE POLICY user_sessions_delete ON public.user_sessions
    FOR DELETE TO nexestate_app
    USING (user_id = public.current_user_id());
