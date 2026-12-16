-- ============================================================================
-- Migration: 038_pos_single_open_shift_per_business.sql
-- Purpose:
--   Slice 2E review fix: at most one OPEN shift per (organization, business)
--   instead of per terminal. Drawer expected-cash totals are computed from
--   business-wide money movements (customer collections, refunds, expenses,
--   vendor payments) that carry no terminal attribution, and checkout has
--   no terminal identity to tag sales with — per-terminal concurrent shifts
--   would double-count those movements and corrupt every variance. One
--   open shift per business keeps capture-time windows disjoint; the
--   terminal_label column remains as the record of which counter opened
--   the shift.
--
--   If a database somehow already has two OPEN shifts for one business on
--   different terminals, this migration fails loudly at index creation —
--   close one of them manually, then re-run.
-- ============================================================================

DROP INDEX IF EXISTS public.uq_pos_shifts_open_terminal;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pos_shifts_open_business
    ON public.pos_shifts (organization_id, business_id)
    WHERE status = 'OPEN';
