-- ============================================================================
-- Migration: 030_demo_and_activation_funnel.sql
-- P1.5: Resettable demo portfolio & sample POS catalog tracking.
-- P1.8: Minimal, privacy-light activation funnel event log.
--
-- Security:
--   - demo_seed_records is tenant-isolated (nexestate_app FOR ALL) with
--     platform-admin read visibility.
--   - activation_funnel_events is append-only (SELECT, INSERT only for
--     nexestate_app; UPDATE/DELETE/TRUNCATE revoked), with tenant +
--     platform-admin RLS policies.
-- ============================================================================

-- 1. Organization demo state metadata
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS demo_seeded_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS demo_mode VARCHAR(24);

-- 2. Tracked demo records per organization for clean, idempotent reset
CREATE TABLE IF NOT EXISTS public.demo_seed_records (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    table_name VARCHAR(64) NOT NULL,
    record_id VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_demo_seed_record UNIQUE (organization_id, table_name, record_id)
);

CREATE INDEX IF NOT EXISTS idx_demo_seed_records_org
    ON public.demo_seed_records (organization_id, table_name);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.demo_seed_records TO nexestate_app;

ALTER TABLE public.demo_seed_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_demo_seed_records ON public.demo_seed_records;
CREATE POLICY tenant_isolation_demo_seed_records ON public.demo_seed_records
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_demo_seed_records_select ON public.demo_seed_records;
CREATE POLICY platform_admin_demo_seed_records_select ON public.demo_seed_records
    FOR SELECT
    TO nexestate_app
    USING (public.is_platform_admin());

-- 3. Minimal first-party activation funnel milestones (one row per org + event)
CREATE TABLE IF NOT EXISTS public.activation_funnel_events (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    event_name VARCHAR(64) NOT NULL,
    actor_user_id VARCHAR(255),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_activation_funnel_org_event UNIQUE (organization_id, event_name)
);

CREATE INDEX IF NOT EXISTS idx_activation_funnel_event_occurred
    ON public.activation_funnel_events (event_name, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_activation_funnel_org
    ON public.activation_funnel_events (organization_id, occurred_at ASC);

REVOKE ALL ON TABLE public.activation_funnel_events FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.activation_funnel_events FROM nexestate_app;
GRANT SELECT, INSERT ON TABLE public.activation_funnel_events TO nexestate_app;

ALTER TABLE public.activation_funnel_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_funnel_select ON public.activation_funnel_events;
CREATE POLICY tenant_isolation_funnel_select ON public.activation_funnel_events
    FOR SELECT
    TO nexestate_app
    USING (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_funnel_insert ON public.activation_funnel_events;
CREATE POLICY tenant_isolation_funnel_insert ON public.activation_funnel_events
    FOR INSERT
    TO nexestate_app
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_funnel_select ON public.activation_funnel_events;
CREATE POLICY platform_admin_funnel_select ON public.activation_funnel_events
    FOR SELECT
    TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_funnel_insert ON public.activation_funnel_events;
CREATE POLICY platform_admin_funnel_insert ON public.activation_funnel_events
    FOR INSERT
    TO nexestate_app
    WITH CHECK (public.is_platform_admin());
