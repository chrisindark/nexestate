-- ============================================================================
-- Migration: 054_portal_access_tokens.sql
-- P2.7: Zero-seat magic-link self-service portal tokens for tenants,
--       lodge guests, and dorm residents. Only SHA-256 digests are persisted.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.portal_access_tokens (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    token_prefix VARCHAR(12) NOT NULL,
    subject_type VARCHAR(24) NOT NULL
        CHECK (subject_type IN ('tenant', 'lodge_guest', 'dorm_resident')),
    subject_id VARCHAR(36) NOT NULL,
    subject_name VARCHAR(255) NOT NULL,
    subject_email VARCHAR(255),
    subject_phone VARCHAR(32),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    last_accessed_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_portal_access_tokens_org_subject
    ON public.portal_access_tokens (organization_id, subject_type, subject_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_portal_access_tokens_active
    ON public.portal_access_tokens (token_hash)
    WHERE revoked_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.portal_access_tokens TO nexestate_app;
ALTER TABLE public.portal_access_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_portal_access_tokens ON public.portal_access_tokens;
CREATE POLICY tenant_isolation_portal_access_tokens ON public.portal_access_tokens
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- Resolve magic-link token digest without bypassing tenant RLS on data tables
CREATE OR REPLACE FUNCTION public.resolve_portal_token(p_token_hash TEXT)
RETURNS TABLE (
    id VARCHAR(36),
    organization_id VARCHAR(36),
    organization_name VARCHAR(255),
    default_currency VARCHAR(3),
    timezone VARCHAR(64),
    locale VARCHAR(16),
    subject_type VARCHAR(24),
    subject_id VARCHAR(36),
    subject_name VARCHAR(255),
    expires_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        t.id,
        t.organization_id,
        o.name AS organization_name,
        o.default_currency,
        o.timezone,
        o.locale,
        t.subject_type,
        t.subject_id,
        t.subject_name,
        t.expires_at,
        t.revoked_at
    FROM public.portal_access_tokens t
    JOIN public.organizations o ON o.id = t.organization_id
    WHERE t.token_hash = p_token_hash
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_portal_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_portal_token(TEXT) TO nexestate_app;
