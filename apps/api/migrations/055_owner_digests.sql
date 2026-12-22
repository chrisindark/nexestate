-- ============================================================================
-- Migration: 055_owner_digests.sql
-- P3.3: Scheduled automated weekly/monthly owner digest reports and
--       idempotent delivery logs.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.owner_digest_settings (
    organization_id VARCHAR(36) PRIMARY KEY
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    frequency VARCHAR(16) NOT NULL DEFAULT 'weekly'
        CHECK (frequency IN ('weekly', 'monthly')),
    day_of_week INT NOT NULL DEFAULT 1
        CHECK (day_of_week BETWEEN 0 AND 6),
    day_of_month INT NOT NULL DEFAULT 1
        CHECK (day_of_month BETWEEN 1 AND 28),
    send_hour_local INT NOT NULL DEFAULT 8
        CHECK (send_hour_local BETWEEN 0 AND 23),
    recipient_emails TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    include_pos_revenue BOOLEAN NOT NULL DEFAULT TRUE,
    include_maintenance BOOLEAN NOT NULL DEFAULT TRUE,
    include_expenses BOOLEAN NOT NULL DEFAULT TRUE,
    last_sent_at TIMESTAMP WITH TIME ZONE,
    updated_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.owner_digest_settings TO nexestate_app;
ALTER TABLE public.owner_digest_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_owner_digest_settings ON public.owner_digest_settings;
CREATE POLICY tenant_isolation_owner_digest_settings ON public.owner_digest_settings
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_owner_digest_settings_select ON public.owner_digest_settings;
CREATE POLICY platform_admin_owner_digest_settings_select ON public.owner_digest_settings
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

CREATE TABLE IF NOT EXISTS public.owner_digest_logs (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    period_type VARCHAR(16) NOT NULL
        CHECK (period_type IN ('weekly', 'monthly', 'manual')),
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    recipient_emails TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    subject VARCHAR(255) NOT NULL,
    summary_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    status VARCHAR(24) NOT NULL
        CHECK (status IN ('sent', 'skipped', 'failed')),
    idempotency_key VARCHAR(180) NOT NULL,
    error_message TEXT,
    triggered_by VARCHAR(255),
    sent_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_owner_digest_period CHECK (period_end >= period_start),
    CONSTRAINT uq_owner_digest_org_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_owner_digest_logs_org_created
    ON public.owner_digest_logs (organization_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.owner_digest_logs TO nexestate_app;
ALTER TABLE public.owner_digest_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_owner_digest_logs ON public.owner_digest_logs;
CREATE POLICY tenant_isolation_owner_digest_logs ON public.owner_digest_logs
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_owner_digest_logs_all ON public.owner_digest_logs;
CREATE POLICY platform_admin_owner_digest_logs_all ON public.owner_digest_logs
    FOR ALL TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
