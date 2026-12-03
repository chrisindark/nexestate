-- ============================================================================
-- Migration: 016_two_factor_totp.sql
-- TOTP-based two-factor authentication (no phone/SMS OTP).
--
-- Platform-scoped (not tenant-owned): rows are keyed by the verified Supabase
-- auth user id. Secrets are encrypted by the API before storage; recovery codes
-- are stored as salted SHA-256 digests only.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_two_factors (
    user_id VARCHAR(255) PRIMARY KEY,
    secret_encrypted TEXT,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'enabled', 'skipped', 'disabled')),
    recovery_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE,
    last_totp_step BIGINT,
    skipped_at TIMESTAMP WITH TIME ZONE,
    enabled_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_two_factors TO nexestate_app;
ALTER TABLE public.user_two_factors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_two_factors_select ON public.user_two_factors;
CREATE POLICY user_two_factors_select ON public.user_two_factors
    FOR SELECT TO nexestate_app
    USING (user_id = public.current_user_id());

DROP POLICY IF EXISTS user_two_factors_insert ON public.user_two_factors;
CREATE POLICY user_two_factors_insert ON public.user_two_factors
    FOR INSERT TO nexestate_app
    WITH CHECK (user_id = public.current_user_id());

DROP POLICY IF EXISTS user_two_factors_update ON public.user_two_factors;
CREATE POLICY user_two_factors_update ON public.user_two_factors
    FOR UPDATE TO nexestate_app
    USING (user_id = public.current_user_id())
    WITH CHECK (user_id = public.current_user_id());

DROP POLICY IF EXISTS user_two_factors_delete ON public.user_two_factors;
CREATE POLICY user_two_factors_delete ON public.user_two_factors
    FOR DELETE TO nexestate_app
    USING (user_id = public.current_user_id());
