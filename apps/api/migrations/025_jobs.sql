-- ============================================================================
-- Migration: 025_jobs.sql
-- P1.6: Idempotent, audited background job execution log.
--
-- Platform/system-scoped (not tenant-owned). JobRunnerService runs under
-- app.is_platform_admin = 'on' after verifying InternalJobGuard or an
-- authorized feature-module action. Tenant transactions cannot read or
-- mutate job rows directly.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.jobs (
    id VARCHAR(36) PRIMARY KEY,
    job_name VARCHAR(100) NOT NULL,
    status VARCHAR(24) NOT NULL
        CHECK (status IN ('running', 'succeeded', 'failed', 'skipped')),
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMP WITH TIME ZONE,
    error TEXT,
    idempotency_key VARCHAR(255) NOT NULL UNIQUE,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_jobs_name_started
    ON public.jobs (job_name, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_jobs_status_started
    ON public.jobs (status, started_at DESC);

GRANT SELECT, INSERT, UPDATE ON TABLE public.jobs TO nexestate_app;

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_admin_jobs_all ON public.jobs;
CREATE POLICY platform_admin_jobs_all ON public.jobs
    FOR ALL
    TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
