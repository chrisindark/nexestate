-- ============================================================================
-- Migration: 035_pos_idempotency_payload_hash.sql
-- Purpose:
--   Store a SHA-256 fingerprint of the checkout payload alongside the
--   client idempotency key (migration 034) so that a replay with the same
--   key but a different (edited) cart is rejected with 409 instead of
--   silently returning the original order. Additive column: orders created
--   before this migration keep a NULL hash and replay unconditionally.
-- ============================================================================

ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS client_idempotency_payload_hash VARCHAR(64);

COMMENT ON COLUMN public.sales_orders.client_idempotency_payload_hash IS
    'SHA-256 of the canonical checkout payload for client_idempotency_key replay validation (migration 035). NULL for pre-035 orders.';
