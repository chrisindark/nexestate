-- ============================================================================
-- Migration: 071_pii_encryption_and_hospitality_indexes.sql
-- Purpose:
--   1. Add AES-256-GCM encrypted, masked, blind-indexed (HMAC-SHA256), and
--      last-4 columns for government ID proof numbers on lodge_guests,
--      dorm_residents, and tenants so raw PAN/Aadhaar/Passport values are
--      never stored or returned in plaintext.
--   2. Add offline-sync idempotency columns (client_idempotency_key +
--      client_idempotency_payload_hash) on lodge_guests, lodge_reservations,
--      dorm_residents, and dorm_allocations (matching sales_orders).
--   3. Add composite lookup indexes for high-scale (100s+ rooms/beds/floors)
--      availability and delta-sync queries.
-- Notes:
--   - Legacy id_proof_number column is intentionally retained (nullable) for
--     safe reversible backfill via apps/api/scripts/backfill-pii-encryption.mjs.
--   - All new columns are covered by existing RLS policies on those tables.
-- ============================================================================

-- 1. PII encryption columns on lodge_guests, dorm_residents, and tenants
ALTER TABLE public.lodge_guests
    ADD COLUMN IF NOT EXISTS id_proof_encrypted TEXT,
    ADD COLUMN IF NOT EXISTS id_proof_masked VARCHAR(64),
    ADD COLUMN IF NOT EXISTS id_proof_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS id_proof_last4 VARCHAR(8),
    ADD COLUMN IF NOT EXISTS id_key_version SMALLINT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS client_idempotency_key VARCHAR(128),
    ADD COLUMN IF NOT EXISTS client_idempotency_payload_hash VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_lodge_guests_org_id_hash
    ON public.lodge_guests (organization_id, id_proof_hash)
    WHERE id_proof_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lodge_guests_org_id_last4
    ON public.lodge_guests (organization_id, id_proof_last4)
    WHERE id_proof_last4 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lodge_guests_org_phone
    ON public.lodge_guests (organization_id, phone)
    WHERE phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lodge_guests_org_updated
    ON public.lodge_guests (organization_id, updated_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_lodge_guests_idempotency
    ON public.lodge_guests (organization_id, client_idempotency_key)
    WHERE client_idempotency_key IS NOT NULL;

ALTER TABLE public.dorm_residents
    ADD COLUMN IF NOT EXISTS id_proof_encrypted TEXT,
    ADD COLUMN IF NOT EXISTS id_proof_masked VARCHAR(64),
    ADD COLUMN IF NOT EXISTS id_proof_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS id_proof_last4 VARCHAR(8),
    ADD COLUMN IF NOT EXISTS id_key_version SMALLINT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS client_idempotency_key VARCHAR(128),
    ADD COLUMN IF NOT EXISTS client_idempotency_payload_hash VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_dorm_residents_org_id_hash
    ON public.dorm_residents (organization_id, id_proof_hash)
    WHERE id_proof_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dorm_residents_org_id_last4
    ON public.dorm_residents (organization_id, id_proof_last4)
    WHERE id_proof_last4 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dorm_residents_org_phone
    ON public.dorm_residents (organization_id, phone)
    WHERE phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dorm_residents_org_updated
    ON public.dorm_residents (organization_id, updated_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_residents_idempotency
    ON public.dorm_residents (organization_id, client_idempotency_key)
    WHERE client_idempotency_key IS NOT NULL;

ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS id_proof_encrypted TEXT,
    ADD COLUMN IF NOT EXISTS id_proof_masked VARCHAR(64),
    ADD COLUMN IF NOT EXISTS id_proof_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS id_proof_last4 VARCHAR(8),
    ADD COLUMN IF NOT EXISTS id_key_version SMALLINT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_tenants_org_id_hash
    ON public.tenants (organization_id, id_proof_hash)
    WHERE id_proof_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tenants_org_id_last4
    ON public.tenants (organization_id, id_proof_last4)
    WHERE id_proof_last4 IS NOT NULL;

-- 2. Offline-sync idempotency columns on lodge_reservations & dorm_allocations
ALTER TABLE public.lodge_reservations
    ADD COLUMN IF NOT EXISTS client_idempotency_key VARCHAR(128),
    ADD COLUMN IF NOT EXISTS client_idempotency_payload_hash VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_lodge_res_idempotency
    ON public.lodge_reservations (organization_id, client_idempotency_key)
    WHERE client_idempotency_key IS NOT NULL;

ALTER TABLE public.dorm_allocations
    ADD COLUMN IF NOT EXISTS client_idempotency_key VARCHAR(128),
    ADD COLUMN IF NOT EXISTS client_idempotency_payload_hash VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_alloc_idempotency
    ON public.dorm_allocations (organization_id, client_idempotency_key)
    WHERE client_idempotency_key IS NOT NULL;

-- 3. Composite hospitality availability & floor lookup indexes
CREATE INDEX IF NOT EXISTS idx_lodge_reservations_active_dates
    ON public.lodge_reservations (organization_id, room_id, check_in_date, check_out_date)
    WHERE status IN ('confirmed', 'checked_in');

CREATE INDEX IF NOT EXISTS idx_dorm_allocations_active_dates
    ON public.dorm_allocations (organization_id, bed_id, start_date, end_date)
    WHERE status IN ('active', 'reserved');

CREATE INDEX IF NOT EXISTS idx_spaces_org_floor_status
    ON public.spaces (organization_id, floor_id, status);

CREATE INDEX IF NOT EXISTS idx_lodge_rooms_org_updated
    ON public.lodge_rooms (organization_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_dorm_beds_org_updated
    ON public.dorm_beds (organization_id, updated_at DESC);
