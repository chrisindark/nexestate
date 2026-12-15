-- ============================================================================
-- Migration: 033_lease_billing_timing.sql
-- Purpose:
--   Distinguish prepaid leases (rent for a period due during that period,
--   e.g. first week of the month of use) from postpaid leases (rent due
--   after the period is used, e.g. by the due_day of the following month).
--   The billing_timing snapshot travels in lease_term_history alongside
--   due_day/billing_frequency so historical charge generation stays
--   reproducible when terms change mid-lease.
-- Notes:
--   - DEFAULT 'prepaid' preserves the exact pre-existing behaviour for
--     every existing lease and term snapshot (due date anchored in the
--     first month of the billing cycle).
--   - Overdue derivation is unchanged: it is computed from the stored
--     rent_charges.due_date + grace_period_days, never from the period.
--   - Already-materialized rent_charges keep their stored due_date;
--     flipping a lease to postpaid only affects charges generated after
--     the term change takes effect. Void + regenerate to re-anchor
--     already-generated unpaid charges.
-- ============================================================================

ALTER TABLE public.leases
    ADD COLUMN IF NOT EXISTS billing_timing VARCHAR(16) NOT NULL DEFAULT 'prepaid'
        CHECK (billing_timing IN ('prepaid', 'postpaid'));

ALTER TABLE public.lease_term_history
    ADD COLUMN IF NOT EXISTS billing_timing VARCHAR(16) NOT NULL DEFAULT 'prepaid'
        CHECK (billing_timing IN ('prepaid', 'postpaid'));

COMMENT ON COLUMN public.leases.billing_timing IS
    'prepaid: due_day falls in the first month of the billing cycle; postpaid: due_day falls in the month after period_end.';
COMMENT ON COLUMN public.lease_term_history.billing_timing IS
    'Term snapshot of leases.billing_timing at effective_from.';
