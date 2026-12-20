-- ============================================================================
-- Migration: 045_tax_and_accountant_pack.sql
-- Phase 4 / Slice 4D (P2.5): Commercial Lease & Hospitality Tax/GST,
-- Rent Withholding Tax (TDS), Organization Tax Identity, and Accountant Pack.
-- ============================================================================

-- 1. Organization-level tax identity (used for commercial rent, lodge, and
-- dormitory invoicing, plus workspace accountant packs)
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS tax_registration_number VARCHAR(32),
    ADD COLUMN IF NOT EXISTS tax_legal_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS tax_address TEXT,
    ADD COLUMN IF NOT EXISTS tax_state_name VARCHAR(64);

ALTER TABLE public.organizations
    DROP CONSTRAINT IF EXISTS chk_organizations_tax_reg_no;
ALTER TABLE public.organizations
    ADD CONSTRAINT chk_organizations_tax_reg_no
    CHECK (
        tax_registration_number IS NULL
        OR tax_registration_number ~ '^[A-Z0-9-]{6,32}$'
    );

-- 2. Optional B2B counterparty tax metadata on Tenants & Lodge Guests
ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS tax_id VARCHAR(32),
    ADD COLUMN IF NOT EXISTS tax_state_name VARCHAR(64);

ALTER TABLE public.lodge_guests
    ADD COLUMN IF NOT EXISTS tax_id VARCHAR(32),
    ADD COLUMN IF NOT EXISTS tax_state_name VARCHAR(64);

-- 3. Commercial / taxable lease tax & withholding (TDS) defaults
ALTER TABLE public.leases
    ADD COLUMN IF NOT EXISTS sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS tds_rate_bps INT NOT NULL DEFAULT 0;

ALTER TABLE public.leases
    DROP CONSTRAINT IF EXISTS chk_leases_gst_rate_bps;
ALTER TABLE public.leases
    ADD CONSTRAINT chk_leases_gst_rate_bps CHECK (gst_rate_bps BETWEEN 0 AND 10000);

ALTER TABLE public.leases
    DROP CONSTRAINT IF EXISTS chk_leases_tds_rate_bps;
ALTER TABLE public.leases
    ADD CONSTRAINT chk_leases_tds_rate_bps CHECK (tds_rate_bps BETWEEN 0 AND 10000);

-- 4. Tax & TDS breakdown on Rent Charges + TDS withheld on Rent Payments
ALTER TABLE public.rent_charges
    ADD COLUMN IF NOT EXISTS sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS taxable_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS igst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tds_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tds_paise BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.rent_charges
    DROP CONSTRAINT IF EXISTS chk_rent_charges_tax_nonneg;
ALTER TABLE public.rent_charges
    ADD CONSTRAINT chk_rent_charges_tax_nonneg CHECK (
        gst_rate_bps BETWEEN 0 AND 10000
        AND tds_rate_bps BETWEEN 0 AND 10000
        AND taxable_paise >= 0
        AND cgst_paise >= 0
        AND sgst_paise >= 0
        AND igst_paise >= 0
        AND tax_paise >= 0
        AND tds_paise >= 0
    );

UPDATE public.rent_charges
SET taxable_paise = net_amount_paise
WHERE taxable_paise = 0 AND tax_paise = 0 AND net_amount_paise > 0;

ALTER TABLE public.rent_payments
    ADD COLUMN IF NOT EXISTS tds_deducted_paise BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.rent_payments
    DROP CONSTRAINT IF EXISTS chk_rent_payments_tds_nonneg;
ALTER TABLE public.rent_payments
    ADD CONSTRAINT chk_rent_payments_tds_nonneg CHECK (tds_deducted_paise >= 0);

-- 5. Hospitality tax columns on Lodge Reservations & Folio Charges
ALTER TABLE public.lodge_reservations
    ADD COLUMN IF NOT EXISTS sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.lodge_reservations
    DROP CONSTRAINT IF EXISTS chk_lodge_reservations_gst_rate_bps;
ALTER TABLE public.lodge_reservations
    ADD CONSTRAINT chk_lodge_reservations_gst_rate_bps CHECK (gst_rate_bps BETWEEN 0 AND 10000);

ALTER TABLE public.lodge_charges
    ADD COLUMN IF NOT EXISTS sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS taxable_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS igst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_paise BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.lodge_charges
    DROP CONSTRAINT IF EXISTS chk_lodge_charges_tax_nonneg;
ALTER TABLE public.lodge_charges
    ADD CONSTRAINT chk_lodge_charges_tax_nonneg CHECK (
        gst_rate_bps BETWEEN 0 AND 10000
        AND taxable_paise >= 0
        AND cgst_paise >= 0
        AND sgst_paise >= 0
        AND igst_paise >= 0
        AND tax_paise >= 0
    );

UPDATE public.lodge_charges
SET taxable_paise = GREATEST(0, total_paise)
WHERE taxable_paise = 0 AND tax_paise = 0 AND total_paise > 0;

-- 6. Hospitality tax columns on Dormitory Allocations & Fee Charges
ALTER TABLE public.dorm_allocations
    ADD COLUMN IF NOT EXISTS sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.dorm_allocations
    DROP CONSTRAINT IF EXISTS chk_dorm_allocations_gst_rate_bps;
ALTER TABLE public.dorm_allocations
    ADD CONSTRAINT chk_dorm_allocations_gst_rate_bps CHECK (gst_rate_bps BETWEEN 0 AND 10000);

ALTER TABLE public.dorm_fee_charges
    ADD COLUMN IF NOT EXISTS sac_code VARCHAR(16),
    ADD COLUMN IF NOT EXISTS gst_rate_bps INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS taxable_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sgst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS igst_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_paise BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.dorm_fee_charges
    DROP CONSTRAINT IF EXISTS chk_dorm_fee_charges_tax_nonneg;
ALTER TABLE public.dorm_fee_charges
    ADD CONSTRAINT chk_dorm_fee_charges_tax_nonneg CHECK (
        gst_rate_bps BETWEEN 0 AND 10000
        AND taxable_paise >= 0
        AND cgst_paise >= 0
        AND sgst_paise >= 0
        AND igst_paise >= 0
        AND tax_paise >= 0
    );

UPDATE public.dorm_fee_charges
SET taxable_paise = GREATEST(0, net_amount_paise)
WHERE taxable_paise = 0 AND tax_paise = 0 AND net_amount_paise > 0;

-- Helpful date-range indices for accounting exports
CREATE INDEX IF NOT EXISTS idx_rent_charges_org_period_start
    ON public.rent_charges(organization_id, period_start, status);

CREATE INDEX IF NOT EXISTS idx_lodge_charges_org_date_status
    ON public.lodge_charges(organization_id, charge_date, status);

CREATE INDEX IF NOT EXISTS idx_dorm_fee_charges_org_period_start
    ON public.dorm_fee_charges(organization_id, period_start, status);
