-- ============================================================================
-- Migration: 044_notifications.sql
-- Phase 4 / Slice 4C (P2.3): Automated Tenant & Guest Notifications
-- (Email via MailService + pre-filled wa.me WhatsApp links).
--
-- Tables:
--   1. notification_settings: per-organization trigger & channel toggles,
--      lead-day thresholds, and opt-out controls.
--   2. notification_logs: idempotent delivery/preparation audit log preventing
--      duplicate reminders under scheduled sweeps and manual clicks.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notification_settings (
    organization_id VARCHAR(36) PRIMARY KEY
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    whatsapp_links_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    rent_due_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    rent_due_days_before INTEGER NOT NULL DEFAULT 3
        CHECK (rent_due_days_before BETWEEN 0 AND 30),
    rent_overdue_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    rent_receipt_email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    lease_expiry_alert_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    lease_expiry_days_before INTEGER NOT NULL DEFAULT 30
        CHECK (lease_expiry_days_before BETWEEN 1 AND 90),
    lodge_confirmation_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    dorm_fee_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    credit_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notification_settings TO nexestate_app;
ALTER TABLE public.notification_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_notification_settings ON public.notification_settings;
CREATE POLICY tenant_isolation_notification_settings ON public.notification_settings
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_notification_settings_select ON public.notification_settings;
CREATE POLICY platform_admin_notification_settings_select ON public.notification_settings
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

CREATE TABLE IF NOT EXISTS public.notification_logs (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    trigger_type VARCHAR(48) NOT NULL
        CHECK (trigger_type IN (
            'rent_due',
            'rent_overdue',
            'rent_receipt',
            'lease_expiry',
            'lodge_confirmation',
            'dorm_fee_due',
            'credit_reminder'
        )),
    channel VARCHAR(24) NOT NULL
        CHECK (channel IN ('email', 'whatsapp_link')),
    recipient_type VARCHAR(32) NOT NULL
        CHECK (recipient_type IN ('tenant', 'lodge_guest', 'dorm_resident', 'pos_customer')),
    recipient_id VARCHAR(36) NOT NULL,
    recipient_name VARCHAR(255) NOT NULL,
    recipient_contact VARCHAR(255),
    entity_type VARCHAR(48) NOT NULL,
    entity_id VARCHAR(36) NOT NULL,
    subject VARCHAR(255),
    message_preview TEXT NOT NULL,
    whatsapp_url TEXT,
    status VARCHAR(24) NOT NULL
        CHECK (status IN ('pending', 'sent', 'prepared', 'skipped', 'failed')),
    idempotency_key VARCHAR(180) NOT NULL,
    error_message TEXT,
    triggered_by VARCHAR(255),
    sent_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_notification_org_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_org_created
    ON public.notification_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_logs_org_trigger
    ON public.notification_logs (organization_id, trigger_type, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notification_logs TO nexestate_app;
ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_notification_logs ON public.notification_logs;
CREATE POLICY tenant_isolation_notification_logs ON public.notification_logs
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_notification_logs_all ON public.notification_logs;
CREATE POLICY platform_admin_notification_logs_all ON public.notification_logs
    FOR ALL TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());
