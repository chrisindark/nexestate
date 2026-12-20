-- ============================================================================
-- Migration: 050_org_locale_and_feature_flags.sql
-- P3.4: Organization-level locale, currency, and timezone constraints.
-- P2.8: Global feature flags registry with per-org overrides, kill switch,
--       and percentage rollout.
-- ============================================================================

-- 1. Organization locale settings (default_currency & timezone exist from 001)
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS locale VARCHAR(16) NOT NULL DEFAULT 'en-IN';

ALTER TABLE public.organizations
    DROP CONSTRAINT IF EXISTS chk_organizations_default_currency;
ALTER TABLE public.organizations
    ADD CONSTRAINT chk_organizations_default_currency
    CHECK (default_currency ~ '^[A-Z]{3}$');

ALTER TABLE public.organizations
    DROP CONSTRAINT IF EXISTS chk_organizations_locale;
ALTER TABLE public.organizations
    ADD CONSTRAINT chk_organizations_locale
    CHECK (locale ~ '^[a-z]{2}(-[A-Z]{2})?$');

-- 2. Global feature flags registry
CREATE TABLE IF NOT EXISTS public.feature_flags (
    key VARCHAR(64) PRIMARY KEY
        CHECK (key ~ '^[a-z][a-z0-9_]{1,62}$'),
    name VARCHAR(120) NOT NULL,
    description TEXT,
    default_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    kill_switch BOOLEAN NOT NULL DEFAULT FALSE,
    rollout_percent INT NOT NULL DEFAULT 100
        CHECK (rollout_percent BETWEEN 0 AND 100),
    updated_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.feature_flags TO nexestate_app;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS feature_flags_read_all ON public.feature_flags;
CREATE POLICY feature_flags_read_all ON public.feature_flags
    FOR SELECT TO nexestate_app
    USING (TRUE);

DROP POLICY IF EXISTS feature_flags_admin_insert ON public.feature_flags;
CREATE POLICY feature_flags_admin_insert ON public.feature_flags
    FOR INSERT TO nexestate_app
    WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS feature_flags_admin_update ON public.feature_flags;
CREATE POLICY feature_flags_admin_update ON public.feature_flags
    FOR UPDATE TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS feature_flags_admin_delete ON public.feature_flags;
CREATE POLICY feature_flags_admin_delete ON public.feature_flags
    FOR DELETE TO nexestate_app
    USING (public.is_platform_admin());

-- Seed platform feature flags (safe idempotent upsert)
INSERT INTO public.feature_flags (key, name, description, default_enabled, kill_switch, rollout_percent)
VALUES
    ('payment_links', 'Payment Collection Links', 'UPI intent links, SVG QR codes, and payment gateway webhook reconciliation.', TRUE, FALSE, 100),
    ('self_service_portal', 'Tenant & Guest Portal', 'Magic-link self-service portal for tenants, lodge guests, and dorm residents.', TRUE, FALSE, 100),
    ('maintenance_tickets', 'Maintenance & Housekeeping Tickets', 'Repair and cleaning workflow with optional expense posting to Finance.', TRUE, FALSE, 100),
    ('utility_submetering', 'Utility Sub-Metering', 'Electricity, water, and gas sub-meters with integer-paise billing.', TRUE, FALSE, 100),
    ('owner_digests', 'Automated Owner Digests', 'Scheduled weekly or monthly owner performance summary emails.', TRUE, FALSE, 100),
    ('custom_locale', 'Custom Currency & Timezone', 'Organization-level currency, locale, and timezone formatting settings.', TRUE, FALSE, 100)
ON CONFLICT (key) DO NOTHING;

-- 3. Per-organization feature flag overrides
CREATE TABLE IF NOT EXISTS public.organization_feature_flags (
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    flag_key VARCHAR(64) NOT NULL
        REFERENCES public.feature_flags(key) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL,
    reason TEXT,
    updated_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (organization_id, flag_key)
);

CREATE INDEX IF NOT EXISTS idx_org_feature_flags_key
    ON public.organization_feature_flags (flag_key);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_feature_flags TO nexestate_app;
ALTER TABLE public.organization_feature_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_read_org_feature_flags ON public.organization_feature_flags;
CREATE POLICY tenant_read_org_feature_flags ON public.organization_feature_flags
    FOR SELECT TO nexestate_app
    USING (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_org_feature_flags_all ON public.organization_feature_flags;
CREATE POLICY platform_admin_org_feature_flags_all ON public.organization_feature_flags
    FOR ALL TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
