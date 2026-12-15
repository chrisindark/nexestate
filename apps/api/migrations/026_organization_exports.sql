-- ============================================================================
-- Migration: 026_organization_exports.sql
-- P1.2: Anytime self-serve organization data export tracking.
--
-- Tenant-scoped by organization_id; only organization owners (enforced in API)
-- can request and download exports. Storage bucket `org-exports` is private
-- in Supabase Storage (see docs/data-export-setup.md and
-- apps/api/scripts/ensure-export-bucket.mjs).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.organization_exports (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    requested_by VARCHAR(255) NOT NULL,
    job_id VARCHAR(36) REFERENCES public.jobs(id) ON DELETE SET NULL,
    idempotency_key VARCHAR(255) NOT NULL UNIQUE,
    status VARCHAR(24) NOT NULL
        CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
    bucket_name VARCHAR(64) NOT NULL DEFAULT 'org-exports',
    object_path VARCHAR(255),
    byte_size INT,
    row_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
    error TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_org_exports_org_created
    ON public.organization_exports (organization_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON TABLE public.organization_exports TO nexestate_app;

ALTER TABLE public.organization_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_organization_exports ON public.organization_exports;
CREATE POLICY tenant_isolation_organization_exports ON public.organization_exports
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_organization_exports_select ON public.organization_exports;
CREATE POLICY platform_admin_organization_exports_select ON public.organization_exports
    FOR SELECT
    TO nexestate_app
    USING (public.is_platform_admin());

-- The cross-org stale-export sweeper (export-jobs) updates rows in every
-- tenant; without this policy its UPDATE silently matches zero rows.
DROP POLICY IF EXISTS platform_admin_organization_exports_update ON public.organization_exports;
CREATE POLICY platform_admin_organization_exports_update ON public.organization_exports
    FOR UPDATE
    TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
