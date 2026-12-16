-- ============================================================================
-- Migration: 039_pos_print_attempts.sql
-- Purpose:
--   Slice 2E review fix: idempotent receipt print attempts. The client
--   reserves a print attempt (generating a copy number for the DUPLICATE
--   watermark), then confirms SUCCEEDED after the physical print dispatch
--   or voids it as FAILED when dispatch fails (e.g. hardware error followed
--   by browser fallback). Only the most recent attempt is tracked — a
--   fallback retry immediately follows its failed attempt — which is
--   enforced under the sales_orders row lock in recordReceiptPrint.
-- ============================================================================

ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS last_print_attempt_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS last_print_attempt_outcome VARCHAR(16)
        CHECK (
            last_print_attempt_outcome IS NULL
            OR last_print_attempt_outcome IN ('RESERVED', 'SUCCEEDED', 'FAILED')
        );
