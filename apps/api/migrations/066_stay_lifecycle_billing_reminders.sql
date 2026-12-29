-- ============================================================================
-- Migration: 066_stay_lifecycle_billing_reminders.sql
-- Adds stay-end reminder settings/triggers and idempotency protection for
-- recurring dormitory cycle charges.
-- ============================================================================

ALTER TABLE public.notification_settings
    ADD COLUMN IF NOT EXISTS lodge_checkout_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS lodge_checkout_days_before INTEGER NOT NULL DEFAULT 1
        CHECK (lodge_checkout_days_before BETWEEN 0 AND 30),
    ADD COLUMN IF NOT EXISTS dorm_stay_end_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS dorm_stay_end_days_before INTEGER NOT NULL DEFAULT 3
        CHECK (dorm_stay_end_days_before BETWEEN 0 AND 30);

ALTER TABLE public.notification_logs
    DROP CONSTRAINT IF EXISTS notification_logs_trigger_type_check;
ALTER TABLE public.notification_logs
    ADD CONSTRAINT notification_logs_trigger_type_check
    CHECK (trigger_type IN (
        'rent_due',
        'rent_overdue',
        'rent_receipt',
        'lease_expiry',
        'lodge_confirmation',
        'lodge_checkout_reminder',
        'dorm_fee_due',
        'dorm_stay_end_reminder',
        'credit_reminder'
    ));

CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_fee_bed_cycle
    ON public.dorm_fee_charges (organization_id, allocation_id, charge_type, period_start)
    WHERE charge_type = 'bed_fee' AND notes LIKE 'Recurring bed fee%';
