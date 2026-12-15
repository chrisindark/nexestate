-- ============================================================================
-- Migration: 028_impersonation_support_ticket.sql
-- P0.4 / S3 tie-in: Link audited impersonation sessions to support tickets
-- when initiated via customer support-access consent.
--
-- Additive-safe: existing non-ticket impersonation rows keep NULL.
-- ============================================================================

-- RESTRICT (not SET NULL): deleting the ticket must not unlink a live
-- session, which would silently bypass the consent re-checks in
-- ImpersonationService.resolveActive.
ALTER TABLE public.impersonation_sessions
    ADD COLUMN IF NOT EXISTS support_ticket_id VARCHAR(36)
    REFERENCES public.support_tickets(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_impersonation_support_ticket
    ON public.impersonation_sessions (support_ticket_id)
    WHERE support_ticket_id IS NOT NULL;
