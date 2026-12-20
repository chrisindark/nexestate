-- ============================================================================
-- Migration: 053_payment_links.sql
-- P2.6: Tenant / guest payment collection links (UPI intent + SVG QR +
--       Razorpay/Cashfree adapter seam) and idempotent webhook ledger.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.organization_payment_settings (
    organization_id VARCHAR(36) PRIMARY KEY
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    upi_id VARCHAR(128),
    upi_payee_name VARCHAR(120),
    default_provider VARCHAR(32) NOT NULL DEFAULT 'upi_manual'
        CHECK (default_provider IN ('upi_manual', 'razorpay', 'cashfree')),
    default_expiry_hours INT NOT NULL DEFAULT 168
        CHECK (default_expiry_hours BETWEEN 1 AND 720),
    updated_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_payment_settings TO nexestate_app;
ALTER TABLE public.organization_payment_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_org_payment_settings ON public.organization_payment_settings;
CREATE POLICY tenant_isolation_org_payment_settings ON public.organization_payment_settings
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.payment_links (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    token_prefix VARCHAR(12) NOT NULL,
    link_code VARCHAR(32) NOT NULL,
    provider VARCHAR(32) NOT NULL DEFAULT 'upi_manual'
        CHECK (provider IN ('upi_manual', 'razorpay', 'cashfree')),
    provider_link_id VARCHAR(128),
    provider_payment_url TEXT,
    target_type VARCHAR(32) NOT NULL
        CHECK (target_type IN ('rent_charge', 'lodge_reservation', 'dorm_fee_charge')),
    target_id VARCHAR(36) NOT NULL,
    payer_type VARCHAR(24) NOT NULL
        CHECK (payer_type IN ('tenant', 'lodge_guest', 'dorm_resident')),
    payer_id VARCHAR(36) NOT NULL,
    payer_name VARCHAR(255) NOT NULL,
    payer_phone VARCHAR(32),
    payer_email VARCHAR(255),
    title VARCHAR(200) NOT NULL,
    description TEXT,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR'
        CHECK (currency ~ '^[A-Z]{3}$'),
    amount_paise BIGINT NOT NULL
        CHECK (amount_paise > 0),
    upi_id VARCHAR(128),
    upi_payee_name VARCHAR(120),
    upi_intent_url TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'paid', 'expired', 'cancelled')),
    reference_number VARCHAR(128),
    recorded_payment_id VARCHAR(36),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    paid_at TIMESTAMP WITH TIME ZONE,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    created_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_payment_links_org_code UNIQUE (organization_id, link_code)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_links_provider_ref
    ON public.payment_links (organization_id, provider, provider_link_id)
    WHERE provider_link_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_links_org_status
    ON public.payment_links (organization_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_links_org_target
    ON public.payment_links (organization_id, target_type, target_id);

CREATE INDEX IF NOT EXISTS idx_payment_links_org_payer
    ON public.payment_links (organization_id, payer_type, payer_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payment_links TO nexestate_app;
ALTER TABLE public.payment_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_payment_links ON public.payment_links;
CREATE POLICY tenant_isolation_payment_links ON public.payment_links
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
    id VARCHAR(36) PRIMARY KEY,
    provider VARCHAR(32) NOT NULL
        CHECK (provider IN ('razorpay', 'cashfree')),
    event_id VARCHAR(128) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    organization_id VARCHAR(36)
        REFERENCES public.organizations(id) ON DELETE SET NULL,
    payment_link_id VARCHAR(36)
        REFERENCES public.payment_links(id) ON DELETE SET NULL,
    payload_sha256 VARCHAR(64) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'received'
        CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
    error_message TEXT,
    processed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_payment_webhook_provider_event UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_org_created
    ON public.payment_webhook_events (organization_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payment_webhook_events TO nexestate_app;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_payment_webhook_events ON public.payment_webhook_events;
CREATE POLICY tenant_isolation_payment_webhook_events ON public.payment_webhook_events
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_payment_webhook_events_select ON public.payment_webhook_events;
CREATE POLICY platform_admin_payment_webhook_events_select ON public.payment_webhook_events
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

-- Public read lookup by SHA-256 token digest (returns minimal fields + org id)
CREATE OR REPLACE FUNCTION public.lookup_public_payment_link(p_token_hash TEXT)
RETURNS TABLE (
    id VARCHAR(36),
    organization_id VARCHAR(36),
    organization_name VARCHAR(255),
    link_code VARCHAR(32),
    provider VARCHAR(32),
    provider_payment_url TEXT,
    target_type VARCHAR(32),
    payer_name VARCHAR(255),
    title VARCHAR(200),
    description TEXT,
    currency VARCHAR(3),
    amount_paise BIGINT,
    upi_id VARCHAR(128),
    upi_payee_name VARCHAR(120),
    upi_intent_url TEXT,
    status VARCHAR(24),
    reference_number VARCHAR(128),
    expires_at TIMESTAMP WITH TIME ZONE,
    paid_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        pl.id,
        pl.organization_id,
        o.name AS organization_name,
        pl.link_code,
        pl.provider,
        pl.provider_payment_url,
        pl.target_type,
        pl.payer_name,
        pl.title,
        pl.description,
        pl.currency,
        pl.amount_paise,
        pl.upi_id,
        pl.upi_payee_name,
        pl.upi_intent_url,
        pl.status,
        pl.reference_number,
        pl.expires_at,
        pl.paid_at
    FROM public.payment_links pl
    JOIN public.organizations o ON o.id = pl.organization_id
    WHERE pl.token_hash = p_token_hash
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.lookup_public_payment_link(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_public_payment_link(TEXT) TO nexestate_app;

-- Lookup payment link by provider + provider_link_id for HMAC-verified webhooks
CREATE OR REPLACE FUNCTION public.lookup_payment_link_by_provider_ref(
    p_provider TEXT,
    p_provider_link_id TEXT
)
RETURNS TABLE (
    id VARCHAR(36),
    organization_id VARCHAR(36),
    status VARCHAR(24)
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT pl.id, pl.organization_id, pl.status
    FROM public.payment_links pl
    WHERE pl.provider = p_provider
      AND pl.provider_link_id = p_provider_link_id
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.lookup_payment_link_by_provider_ref(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_payment_link_by_provider_ref(TEXT, TEXT) TO nexestate_app;
