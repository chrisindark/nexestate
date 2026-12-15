-- ============================================================================
-- Migration: 032_pos_cashier_hardening.sql
-- Phase 2 / Slice 2C hardening (post-review):
--   - pin_fingerprint: keyed HMAC blind index so PIN uniqueness among active
--     cashiers can be enforced by a partial unique index (salted scrypt
--     hashes cannot be compared without plaintext). Existing rows keep NULL
--     fingerprints until their PIN is next reset; NULLs are excluded from
--     the unique index.
--   - token_version: bumped server-side on PIN reset, deactivation, and
--     terminal lock so previously issued X-Pos-Cashier-Token sessions are
--     revoked immediately instead of living out their 8h expiry.
--   - REVOKE DELETE: cashiers are deactivated (is_active), never deleted;
--     the DELETE grant from 031 is removed (least privilege).
--
-- Rollback: DROP the partial unique index and the two added columns.
-- ============================================================================

ALTER TABLE public.pos_cashiers
    ADD COLUMN IF NOT EXISTS pin_fingerprint TEXT,
    ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pos_cashiers_active_pin_fp
    ON public.pos_cashiers (organization_id, business_id, pin_fingerprint)
    WHERE is_active = TRUE AND pin_fingerprint IS NOT NULL;

REVOKE DELETE ON TABLE public.pos_cashiers FROM nexestate_app;

-- Separate void-approval identity so a void does not overwrite the
-- discount-override approver stamped on the order at checkout.
ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS void_override_by_cashier_id VARCHAR(36) REFERENCES public.pos_cashiers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS void_override_by_cashier_name VARCHAR(128);
