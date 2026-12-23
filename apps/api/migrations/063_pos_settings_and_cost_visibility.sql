-- ============================================================================
-- Migration: 063_pos_settings_and_cost_visibility.sql
-- OSPOS-11 (P3): Configurable POS invoice token template, custom prefix,
--                sequence padding, and hotkey bindings per business.
-- OSPOS-12 (P3): Server-enforced cost/margin hiding toggle for workspace
--                members and PIN-authenticated cashiers.
-- ============================================================================

-- 1. OSPOS-11: Configurable bill sequence format & hotkeys on businesses
ALTER TABLE public.businesses
    ADD COLUMN IF NOT EXISTS pos_invoice_prefix VARCHAR(24),
    ADD COLUMN IF NOT EXISTS pos_invoice_format VARCHAR(80),
    ADD COLUMN IF NOT EXISTS pos_invoice_padding INT NOT NULL DEFAULT 6,
    ADD COLUMN IF NOT EXISTS pos_hotkeys_jsonb JSONB;

ALTER TABLE public.businesses
    DROP CONSTRAINT IF EXISTS chk_businesses_pos_invoice_prefix;
ALTER TABLE public.businesses
    ADD CONSTRAINT chk_businesses_pos_invoice_prefix
    CHECK (pos_invoice_prefix IS NULL OR pos_invoice_prefix ~ '^[A-Za-z0-9_-]{1,24}$');

ALTER TABLE public.businesses
    DROP CONSTRAINT IF EXISTS chk_businesses_pos_invoice_padding;
ALTER TABLE public.businesses
    ADD CONSTRAINT chk_businesses_pos_invoice_padding
    CHECK (pos_invoice_padding BETWEEN 3 AND 10);

-- 2. OSPOS-12: Cost / profit-margin visibility restriction flags
ALTER TABLE public.organization_members
    ADD COLUMN IF NOT EXISTS hide_cost_profit BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.pos_cashiers
    ADD COLUMN IF NOT EXISTS hide_cost_profit BOOLEAN NOT NULL DEFAULT FALSE;
