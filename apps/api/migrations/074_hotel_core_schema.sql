-- ============================================================================
-- Migration: 074_hotel_core_schema.sql
-- Milestone M1.1: Core Hotel database schema.
-- Purpose:
--   Additive hotel_* tables for settings, room inventory, blocks, meal/rate
--   plans, pricing/restriction/cancellation rules, add-ons, guests and
--   reservations (with locked nightly rate/tax snapshots and append-only audit
--   logs). Existing lodge_* / dorm_* tables and data are preserved.
-- Notes:
--   - All tenant tables carry organization_id, nexestate_app grants, enabled
--     RLS and strict public.current_organization_id() policies.
--   - All money columns are BIGINT integer paise; calendar dates are DATE
--     (Asia/Kolkata); tax rates are basis points (500 = 5%, 1800 = 18%).
--   - hotel_rooms.space_id is nullable and mutually exclusive with linked
--     lodge_rooms / dorm_rooms spaces.
--   - hotel_reservations has FY-scoped identity (financial_year +
--     reservation_number) and a partial unique index preventing double
--     check-in of the same physical room.
--   - hotel_reservation_audit_logs is strictly append-only (SELECT, INSERT).
-- ============================================================================

-- 1. Hotel settings (1:1 per business)
CREATE TABLE IF NOT EXISTS public.hotel_settings (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    property_kind VARCHAR(32) NOT NULL DEFAULT 'hotel'
        CHECK (property_kind IN ('hotel', 'boutique', 'resort', 'str_villa')),
    business_date DATE NOT NULL DEFAULT ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE),
    check_in_time TIME NOT NULL DEFAULT '12:00',
    check_out_time TIME NOT NULL DEFAULT '11:00',
    night_audit_time TIME NOT NULL DEFAULT '23:59',
    gst_mode VARCHAR(16) NOT NULL DEFAULT 'slab'
        CHECK (gst_mode IN ('slab', 'fixed')),
    gst_slab_threshold_paise BIGINT NOT NULL DEFAULT 750000
        CHECK (gst_slab_threshold_paise >= 0),
    gst_rate_low_bps INTEGER NOT NULL DEFAULT 500
        CHECK (gst_rate_low_bps BETWEEN 0 AND 10000),
    gst_rate_high_bps INTEGER NOT NULL DEFAULT 1800
        CHECK (gst_rate_high_bps BETWEEN 0 AND 10000),
    na_block_open_tills BOOLEAN NOT NULL DEFAULT TRUE,
    na_block_open_pos BOOLEAN NOT NULL DEFAULT TRUE,
    na_block_departures BOOLEAN NOT NULL DEFAULT TRUE,
    overbooking_pct NUMERIC(5, 2) NOT NULL DEFAULT 0
        CHECK (overbooking_pct >= 0 AND overbooking_pct <= 100),
    booking_slug VARCHAR(128),
    booking_mode VARCHAR(16) NOT NULL DEFAULT 'disabled'
        CHECK (booking_mode IN ('disabled', 'request', 'instant')),
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_settings_business UNIQUE (organization_id, business_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_settings_booking_slug
    ON public.hotel_settings (booking_slug)
    WHERE booking_slug IS NOT NULL;

-- 2. Hotel room types
CREATE TABLE IF NOT EXISTS public.hotel_room_types (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    category VARCHAR(64) NOT NULL DEFAULT 'standard',
    base_occupancy INT NOT NULL DEFAULT 2 CHECK (base_occupancy >= 1),
    max_adults INT NOT NULL DEFAULT 2 CHECK (max_adults >= 1),
    max_children INT NOT NULL DEFAULT 0 CHECK (max_children >= 0),
    max_extra_beds INT NOT NULL DEFAULT 0 CHECK (max_extra_beds >= 0),
    base_rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (base_rate_paise >= 0),
    extra_adult_paise BIGINT NOT NULL DEFAULT 0 CHECK (extra_adult_paise >= 0),
    extra_bed_paise BIGINT NOT NULL DEFAULT 0 CHECK (extra_bed_paise >= 0),
    child_rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (child_rate_paise >= 0),
    free_child_age INT NOT NULL DEFAULT 0 CHECK (free_child_age >= 0),
    tax_rate_bps INTEGER
        CHECK (tax_rate_bps IS NULL OR (tax_rate_bps BETWEEN 0 AND 10000)),
    sac_code VARCHAR(16) NOT NULL DEFAULT '996311',
    amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_room_type_code UNIQUE (organization_id, business_id, code),
    CONSTRAINT chk_hotel_room_type_amenities_array CHECK (jsonb_typeof(amenities) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_hotel_room_types_business
    ON public.hotel_room_types (organization_id, business_id, is_active);

-- 3. Physical hotel rooms (standalone or optionally linked to a physical space)
CREATE TABLE IF NOT EXISTS public.hotel_rooms (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    room_type_id VARCHAR(36) NOT NULL REFERENCES public.hotel_room_types(id) ON DELETE RESTRICT,
    space_id VARCHAR(36) REFERENCES public.spaces(id) ON DELETE RESTRICT,
    room_number VARCHAR(64) NOT NULL,
    room_name VARCHAR(128),
    floor_label VARCHAR(64),
    bed_type VARCHAR(32)
        CHECK (bed_type IS NULL OR bed_type IN ('single', 'double', 'twin', 'queen', 'king', 'sofa', 'bunk', 'other')),
    room_view VARCHAR(64),
    smoking_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    operational_status VARCHAR(32) NOT NULL DEFAULT 'available'
        CHECK (operational_status IN ('available', 'occupied', 'maintenance')),
    housekeeping_status VARCHAR(32) NOT NULL DEFAULT 'clean'
        CHECK (housekeeping_status IN ('clean', 'dirty', 'inspecting', 'out_of_order')),
    is_sellable BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_room_number UNIQUE (organization_id, business_id, room_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_room_space
    ON public.hotel_rooms (organization_id, space_id)
    WHERE space_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_hotel_rooms_business
    ON public.hotel_rooms (organization_id, business_id, room_type_id);
CREATE INDEX IF NOT EXISTS idx_hotel_rooms_status
    ON public.hotel_rooms (organization_id, operational_status, housekeeping_status);
CREATE INDEX IF NOT EXISTS idx_hotel_rooms_org_updated
    ON public.hotel_rooms (organization_id, updated_at DESC);

-- 3a. Enforce that a physical space belongs to at most one accommodation
--     domain: hotel_rooms, lodge_rooms OR dorm_rooms.
CREATE OR REPLACE FUNCTION public.enforce_accommodation_space_exclusivity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.space_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'hotel_rooms' THEN
        IF EXISTS (
            SELECT 1
            FROM public.lodge_rooms lr
            WHERE lr.organization_id = NEW.organization_id
              AND lr.space_id = NEW.space_id
        ) OR EXISTS (
            SELECT 1
            FROM public.dorm_rooms dr
            WHERE dr.organization_id = NEW.organization_id
              AND dr.space_id = NEW.space_id
        ) THEN
            RAISE EXCEPTION 'Space % is already linked to a lodge or dormitory room', NEW.space_id
                USING ERRCODE = '23505';
        END IF;
    ELSE
        IF EXISTS (
            SELECT 1
            FROM public.hotel_rooms hr
            WHERE hr.organization_id = NEW.organization_id
              AND hr.space_id = NEW.space_id
        ) THEN
            RAISE EXCEPTION 'Space % is already linked to a hotel room', NEW.space_id
                USING ERRCODE = '23505';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_accommodation_space_exclusivity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_accommodation_space_exclusivity() TO nexestate_app;

DROP TRIGGER IF EXISTS trg_hotel_rooms_space_exclusive ON public.hotel_rooms;
CREATE TRIGGER trg_hotel_rooms_space_exclusive
    BEFORE INSERT OR UPDATE OF space_id ON public.hotel_rooms
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_accommodation_space_exclusivity();

DROP TRIGGER IF EXISTS trg_lodge_rooms_space_exclusive ON public.lodge_rooms;
CREATE TRIGGER trg_lodge_rooms_space_exclusive
    BEFORE INSERT OR UPDATE OF space_id ON public.lodge_rooms
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_accommodation_space_exclusivity();

DROP TRIGGER IF EXISTS trg_dorm_rooms_space_exclusive ON public.dorm_rooms;
CREATE TRIGGER trg_dorm_rooms_space_exclusive
    BEFORE INSERT OR UPDATE OF space_id ON public.dorm_rooms
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_accommodation_space_exclusivity();

-- 4. Connected / adjoining room pairs (symmetric)
CREATE TABLE IF NOT EXISTS public.hotel_connected_rooms (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    room_id VARCHAR(36) NOT NULL REFERENCES public.hotel_rooms(id) ON DELETE CASCADE,
    connected_room_id VARCHAR(36) NOT NULL REFERENCES public.hotel_rooms(id) ON DELETE CASCADE,
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_hotel_connected_rooms_distinct CHECK (room_id <> connected_room_id),
    CONSTRAINT uq_hotel_connected_rooms_pair UNIQUE (organization_id, room_id, connected_room_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_connected_rooms_symmetric
    ON public.hotel_connected_rooms (
        organization_id,
        LEAST(room_id, connected_room_id),
        GREATEST(room_id, connected_room_id)
    );

CREATE INDEX IF NOT EXISTS idx_hotel_connected_rooms_connected
    ON public.hotel_connected_rooms (organization_id, connected_room_id);

-- 5. Room blocks (out-of-order / maintenance windows)
CREATE TABLE IF NOT EXISTS public.hotel_room_blocks (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    room_id VARCHAR(36) NOT NULL REFERENCES public.hotel_rooms(id) ON DELETE CASCADE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    block_type VARCHAR(24) NOT NULL DEFAULT 'out_of_order'
        CHECK (block_type IN ('out_of_order', 'maintenance', 'renovation', 'other')),
    reason TEXT,
    status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'released')),
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_hotel_room_block_dates CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_hotel_room_blocks_room_dates
    ON public.hotel_room_blocks (organization_id, room_id, start_date, end_date)
    WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_hotel_room_blocks_business
    ON public.hotel_room_blocks (organization_id, business_id, status);

-- 6. Meal plans (EP / CP / MAP / AP)
CREATE TABLE IF NOT EXISTS public.hotel_meal_plans (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    code VARCHAR(16) NOT NULL CHECK (code IN ('EP', 'CP', 'MAP', 'AP')),
    name VARCHAR(128) NOT NULL,
    description TEXT,
    adult_rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (adult_rate_paise >= 0),
    child_rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (child_rate_paise >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_meal_plan_code UNIQUE (organization_id, business_id, code)
);

-- 7. Tiered cancellation rules (policy + days-before-check-in bracket tiers)
CREATE TABLE IF NOT EXISTS public.hotel_cancellation_rules (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    name VARCHAR(128) NOT NULL,
    description TEXT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    tiers JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_cancellation_rule_name UNIQUE (organization_id, business_id, name),
    CONSTRAINT chk_hotel_cancellation_tiers_array CHECK (jsonb_typeof(tiers) = 'array')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_cancellation_rule_default
    ON public.hotel_cancellation_rules (organization_id, business_id)
    WHERE is_default = TRUE AND is_active = TRUE;

-- 8. Rate plans (refundable/non-refundable, modifier, meal plan, cancellation)
CREATE TABLE IF NOT EXISTS public.hotel_rate_plans (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    description TEXT,
    is_refundable BOOLEAN NOT NULL DEFAULT TRUE,
    modifier_type VARCHAR(16) NOT NULL DEFAULT 'percentage'
        CHECK (modifier_type IN ('percentage', 'fixed_paise')),
    modifier_value BIGINT NOT NULL DEFAULT 0,
    meal_plan_id VARCHAR(36) REFERENCES public.hotel_meal_plans(id) ON DELETE SET NULL,
    cancellation_rule_id VARCHAR(36) REFERENCES public.hotel_cancellation_rules(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_rate_plan_code UNIQUE (organization_id, business_id, code),
    CONSTRAINT chk_hotel_rate_plan_modifier CHECK (
        (modifier_type = 'fixed_paise' AND modifier_value >= 0)
        OR (modifier_type = 'percentage' AND modifier_value BETWEEN -10000 AND 10000)
    )
);

CREATE INDEX IF NOT EXISTS idx_hotel_rate_plans_business
    ON public.hotel_rate_plans (organization_id, business_id, is_active);

-- 9. Pricing / restriction rules
CREATE TABLE IF NOT EXISTS public.hotel_rate_rules (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    room_type_id VARCHAR(36) REFERENCES public.hotel_room_types(id) ON DELETE CASCADE,
    rate_plan_id VARCHAR(36) REFERENCES public.hotel_rate_plans(id) ON DELETE CASCADE,
    name VARCHAR(128),
    rule_kind VARCHAR(24) NOT NULL
        CHECK (rule_kind IN ('season', 'adjustment', 'restriction', 'long_stay', 'early_bird', 'last_minute')),
    impact_way VARCHAR(16)
        CHECK (impact_way IS NULL OR impact_way IN ('increase', 'decrease', 'fixed_price')),
    impact_type VARCHAR(16)
        CHECK (impact_type IS NULL OR impact_type IN ('percentage', 'fixed_paise')),
    impact_value BIGINT NOT NULL DEFAULT 0,
    start_date DATE,
    end_date DATE,
    specific_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
    weekdays JSONB NOT NULL DEFAULT '[]'::jsonb,
    min_los INT CHECK (min_los IS NULL OR min_los >= 0),
    max_los INT CHECK (max_los IS NULL OR max_los >= 0),
    cta BOOLEAN NOT NULL DEFAULT FALSE,
    ctd BOOLEAN NOT NULL DEFAULT FALSE,
    stop_sell BOOLEAN NOT NULL DEFAULT FALSE,
    priority INT NOT NULL DEFAULT 0,
    guardrail_min_paise BIGINT CHECK (guardrail_min_paise IS NULL OR guardrail_min_paise >= 0),
    guardrail_max_paise BIGINT CHECK (guardrail_max_paise IS NULL OR guardrail_max_paise >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_hotel_rate_rule_dates CHECK (
        start_date IS NULL OR end_date IS NULL OR end_date >= start_date
    ),
    CONSTRAINT chk_hotel_rate_rule_guardrail CHECK (
        guardrail_min_paise IS NULL OR guardrail_max_paise IS NULL
        OR guardrail_max_paise >= guardrail_min_paise
    ),
    CONSTRAINT chk_hotel_rate_rule_los CHECK (
        min_los IS NULL OR max_los IS NULL OR max_los >= min_los
    ),
    CONSTRAINT chk_hotel_rate_rule_impact_pair CHECK (
        (impact_way IS NULL AND impact_type IS NULL)
        OR (impact_way IS NOT NULL AND impact_type IS NOT NULL)
    ),
    CONSTRAINT chk_hotel_rate_rule_specific_dates_array CHECK (jsonb_typeof(specific_dates) = 'array'),
    CONSTRAINT chk_hotel_rate_rule_weekdays_array CHECK (jsonb_typeof(weekdays) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_hotel_rate_rules_lookup
    ON public.hotel_rate_rules (organization_id, business_id, room_type_id, priority DESC)
    WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_hotel_rate_rules_dates
    ON public.hotel_rate_rules (organization_id, business_id, start_date, end_date)
    WHERE is_active = TRUE;

-- 10. Optional add-ons
CREATE TABLE IF NOT EXISTS public.hotel_addons (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    description TEXT,
    pricing_basis VARCHAR(16) NOT NULL DEFAULT 'per_stay'
        CHECK (pricing_basis IN ('per_stay', 'per_night', 'per_guest')),
    price_paise BIGINT NOT NULL DEFAULT 0 CHECK (price_paise >= 0),
    tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
    sac_code VARCHAR(16) NOT NULL DEFAULT '996311',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_addon_code UNIQUE (organization_id, business_id, code)
);

-- 11. Hotel guests (returning profile, VIP, ID vault metadata, Form C visa/OCI)
CREATE TABLE IF NOT EXISTS public.hotel_guests (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(32),
    email VARCHAR(255),
    is_vip BOOLEAN NOT NULL DEFAULT FALSE,
    nationality VARCHAR(100) NOT NULL DEFAULT 'Indian',
    date_of_birth DATE,
    gender VARCHAR(16) CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
    address TEXT,
    city VARCHAR(100),
    state VARCHAR(100),
    pincode VARCHAR(20),
    country VARCHAR(100) NOT NULL DEFAULT 'India',
    id_proof_type VARCHAR(64),
    id_proof_number VARCHAR(128),
    id_proof_encrypted TEXT,
    id_proof_masked VARCHAR(64),
    id_proof_hash VARCHAR(64),
    id_proof_last4 VARCHAR(8),
    id_key_version SMALLINT NOT NULL DEFAULT 1,
    passport_number VARCHAR(64),
    passport_expiry_date DATE,
    visa_number VARCHAR(64),
    visa_type VARCHAR(64),
    visa_expiry_date DATE,
    visa_issue_place VARCHAR(128),
    oci_number VARCHAR(64),
    arrival_in_india_date DATE,
    purpose_of_visit VARCHAR(128),
    gstin VARCHAR(32),
    company_name VARCHAR(255),
    notes TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive')),
    client_idempotency_key VARCHAR(128),
    client_idempotency_payload_hash VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_guests_idempotency
    ON public.hotel_guests (organization_id, client_idempotency_key)
    WHERE client_idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hotel_guests_business_phone
    ON public.hotel_guests (organization_id, business_id, phone)
    WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hotel_guests_business_email
    ON public.hotel_guests (organization_id, business_id, email)
    WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hotel_guests_id_hash
    ON public.hotel_guests (organization_id, id_proof_hash)
    WHERE id_proof_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hotel_guests_org_updated
    ON public.hotel_guests (organization_id, updated_at DESC);

-- 12. Hotel reservations (assigned or unassigned physical room)
CREATE TABLE IF NOT EXISTS public.hotel_reservations (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    reservation_number VARCHAR(64) NOT NULL,
    financial_year VARCHAR(7) NOT NULL DEFAULT (
        CASE
            WHEN EXTRACT(MONTH FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')) >= 4
            THEN EXTRACT(YEAR FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata'))::INT::TEXT
                 || '-' || RIGHT(
                     (EXTRACT(YEAR FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata'))::INT + 1)::TEXT,
                     2
                 )
            ELSE (EXTRACT(YEAR FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata'))::INT - 1)::TEXT
                 || '-' || RIGHT(
                     EXTRACT(YEAR FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata'))::INT::TEXT,
                     2
                 )
        END
    ),
    room_type_id VARCHAR(36) NOT NULL REFERENCES public.hotel_room_types(id) ON DELETE RESTRICT,
    room_id VARCHAR(36) REFERENCES public.hotel_rooms(id) ON DELETE SET NULL,
    primary_guest_id VARCHAR(36) NOT NULL REFERENCES public.hotel_guests(id) ON DELETE RESTRICT,
    check_in_date DATE NOT NULL,
    check_out_date DATE NOT NULL,
    booked_check_out_date DATE,
    actual_check_in TIMESTAMP WITH TIME ZONE,
    actual_check_out TIMESTAMP WITH TIME ZONE,
    hold_expires_at TIMESTAMP WITH TIME ZONE,
    adults INT NOT NULL DEFAULT 1 CHECK (adults >= 1),
    children INT NOT NULL DEFAULT 0 CHECK (children >= 0),
    extra_beds INT NOT NULL DEFAULT 0 CHECK (extra_beds >= 0),
    rate_plan_id VARCHAR(36) REFERENCES public.hotel_rate_plans(id) ON DELETE SET NULL,
    meal_plan_id VARCHAR(36) REFERENCES public.hotel_meal_plans(id) ON DELETE SET NULL,
    source VARCHAR(32) NOT NULL DEFAULT 'walk_in'
        CHECK (source IN (
            'walk_in', 'direct', 'phone', 'email', 'website',
            'ota', 'agent', 'corporate', 'group', 'other'
        )),
    ota_ref VARCHAR(128),
    status VARCHAR(32) NOT NULL DEFAULT 'confirmed'
        CHECK (status IN ('pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show')),
    is_interstate BOOLEAN NOT NULL DEFAULT FALSE,
    subtotal_paise BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
    discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
    taxable_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (taxable_amount_paise >= 0),
    tax_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_total_paise >= 0),
    cgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
    sgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
    igst_paise BIGINT NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
    total_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_amount_paise >= 0),
    paid_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_paise >= 0),
    balance_due_paise BIGINT NOT NULL DEFAULT 0,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    cancelled_by VARCHAR(64),
    cancellation_reason TEXT,
    cancellation_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (cancellation_fee_paise >= 0),
    refund_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (refund_amount_paise >= 0),
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_reservation_number UNIQUE (
        organization_id, business_id, financial_year, reservation_number
    ),
    CONSTRAINT chk_hotel_reservation_dates CHECK (check_out_date > check_in_date),
    CONSTRAINT chk_hotel_reservation_fy CHECK (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
    CONSTRAINT chk_hotel_reservation_booked_dates CHECK (
        booked_check_out_date IS NULL OR booked_check_out_date > check_in_date
    )
);

-- At most one checked-in stay per physical room (prevents double check-in)
CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_checked_in_room
    ON public.hotel_reservations (room_id)
    WHERE status = 'checked_in' AND room_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_hotel_reservations_dates
    ON public.hotel_reservations (organization_id, status, check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_hotel_reservations_room_type_dates
    ON public.hotel_reservations (organization_id, room_type_id, check_in_date, check_out_date)
    WHERE status IN ('pending', 'confirmed', 'checked_in');
CREATE INDEX IF NOT EXISTS idx_hotel_reservations_room_dates
    ON public.hotel_reservations (organization_id, room_id, check_in_date, check_out_date)
    WHERE room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hotel_reservations_guest
    ON public.hotel_reservations (organization_id, primary_guest_id);
CREATE INDEX IF NOT EXISTS idx_hotel_reservations_business
    ON public.hotel_reservations (organization_id, business_id, status);
CREATE INDEX IF NOT EXISTS idx_hotel_reservations_org_updated
    ON public.hotel_reservations (organization_id, updated_at DESC);

-- 13. Locked nightly rate / tax snapshots
CREATE TABLE IF NOT EXISTS public.hotel_reservation_night_rates (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.hotel_reservations(id) ON DELETE CASCADE,
    stay_date DATE NOT NULL,
    base_rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (base_rate_paise >= 0),
    extra_paise BIGINT NOT NULL DEFAULT 0 CHECK (extra_paise >= 0),
    meal_paise BIGINT NOT NULL DEFAULT 0 CHECK (meal_paise >= 0),
    discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
    taxable_paise BIGINT NOT NULL DEFAULT 0 CHECK (taxable_paise >= 0),
    tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    cgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
    sgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
    igst_paise BIGINT NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
    total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
    is_interstate BOOLEAN NOT NULL DEFAULT FALSE,
    locked_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_night_rate_date UNIQUE (organization_id, reservation_id, stay_date)
);

CREATE INDEX IF NOT EXISTS idx_hotel_night_rates_reservation
    ON public.hotel_reservation_night_rates (organization_id, reservation_id, stay_date);

-- 14. Reservation occupants (GRC guest register join table)
CREATE TABLE IF NOT EXISTS public.hotel_reservation_guests (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.hotel_reservations(id) ON DELETE CASCADE,
    guest_id VARCHAR(36) NOT NULL REFERENCES public.hotel_guests(id) ON DELETE RESTRICT,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    guest_role VARCHAR(24) NOT NULL DEFAULT 'co_guest'
        CHECK (guest_role IN ('primary', 'co_guest', 'child')),
    notes TEXT,
    added_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_hotel_res_guest UNIQUE (organization_id, reservation_id, guest_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_res_primary_guest
    ON public.hotel_reservation_guests (organization_id, reservation_id)
    WHERE is_primary = TRUE;
CREATE INDEX IF NOT EXISTS idx_hotel_res_guests_reservation
    ON public.hotel_reservation_guests (organization_id, reservation_id);
CREATE INDEX IF NOT EXISTS idx_hotel_res_guests_guest
    ON public.hotel_reservation_guests (organization_id, guest_id);

-- 15. Reservation add-ons snapshot
CREATE TABLE IF NOT EXISTS public.hotel_reservation_addons (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.hotel_reservations(id) ON DELETE CASCADE,
    addon_id VARCHAR(36) NOT NULL REFERENCES public.hotel_addons(id) ON DELETE RESTRICT,
    name VARCHAR(128) NOT NULL,
    pricing_basis VARCHAR(16) NOT NULL
        CHECK (pricing_basis IN ('per_stay', 'per_night', 'per_guest')),
    quantity INT NOT NULL DEFAULT 1 CHECK (quantity >= 1),
    unit_price_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_price_paise >= 0),
    total_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
    tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
    tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
    sac_code VARCHAR(16) NOT NULL DEFAULT '996311',
    snapshot_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_hotel_res_addons_reservation
    ON public.hotel_reservation_addons (organization_id, reservation_id);

-- 16. Append-only reservation audit logs
CREATE TABLE IF NOT EXISTS public.hotel_reservation_audit_logs (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.hotel_reservations(id) ON DELETE CASCADE,
    action VARCHAR(32) NOT NULL CHECK (
        action IN (
            'created',
            'updated',
            'room_assigned',
            'room_moved',
            'checked_in',
            'check_in_reverted',
            'extended',
            'shortened',
            'checked_out',
            'cancelled',
            'no_show',
            'guest_added',
            'guest_removed',
            'addon_added',
            'addon_removed'
        )
    ),
    actor_user_id VARCHAR(64),
    actor_name VARCHAR(255),
    actor_email VARCHAR(255),
    reason TEXT,
    changes JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_hotel_res_audit_logs_res
    ON public.hotel_reservation_audit_logs (organization_id, reservation_id, created_at DESC);

-- Grants to least-privilege application role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.hotel_settings,
    public.hotel_room_types,
    public.hotel_rooms,
    public.hotel_connected_rooms,
    public.hotel_room_blocks,
    public.hotel_meal_plans,
    public.hotel_cancellation_rules,
    public.hotel_rate_plans,
    public.hotel_rate_rules,
    public.hotel_addons,
    public.hotel_guests,
    public.hotel_reservations,
    public.hotel_reservation_night_rates,
    public.hotel_reservation_guests,
    public.hotel_reservation_addons
TO nexestate_app;

-- Enable Row Level Security & tenant isolation policies
ALTER TABLE public.hotel_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_room_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_connected_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_room_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_meal_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_cancellation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_rate_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_rate_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_reservation_night_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_reservation_guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_reservation_addons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_hotel_settings ON public.hotel_settings;
CREATE POLICY tenant_isolation_hotel_settings ON public.hotel_settings
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_room_types ON public.hotel_room_types;
CREATE POLICY tenant_isolation_hotel_room_types ON public.hotel_room_types
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_rooms ON public.hotel_rooms;
CREATE POLICY tenant_isolation_hotel_rooms ON public.hotel_rooms
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_connected_rooms ON public.hotel_connected_rooms;
CREATE POLICY tenant_isolation_hotel_connected_rooms ON public.hotel_connected_rooms
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_room_blocks ON public.hotel_room_blocks;
CREATE POLICY tenant_isolation_hotel_room_blocks ON public.hotel_room_blocks
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_meal_plans ON public.hotel_meal_plans;
CREATE POLICY tenant_isolation_hotel_meal_plans ON public.hotel_meal_plans
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_cancellation_rules ON public.hotel_cancellation_rules;
CREATE POLICY tenant_isolation_hotel_cancellation_rules ON public.hotel_cancellation_rules
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_rate_plans ON public.hotel_rate_plans;
CREATE POLICY tenant_isolation_hotel_rate_plans ON public.hotel_rate_plans
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_rate_rules ON public.hotel_rate_rules;
CREATE POLICY tenant_isolation_hotel_rate_rules ON public.hotel_rate_rules
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_addons ON public.hotel_addons;
CREATE POLICY tenant_isolation_hotel_addons ON public.hotel_addons
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_guests ON public.hotel_guests;
CREATE POLICY tenant_isolation_hotel_guests ON public.hotel_guests
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_reservations ON public.hotel_reservations;
CREATE POLICY tenant_isolation_hotel_reservations ON public.hotel_reservations
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_reservation_night_rates ON public.hotel_reservation_night_rates;
CREATE POLICY tenant_isolation_hotel_reservation_night_rates ON public.hotel_reservation_night_rates
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_reservation_guests ON public.hotel_reservation_guests;
CREATE POLICY tenant_isolation_hotel_reservation_guests ON public.hotel_reservation_guests
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_reservation_addons ON public.hotel_reservation_addons;
CREATE POLICY tenant_isolation_hotel_reservation_addons ON public.hotel_reservation_addons
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- 17. Append-only audit log grants and RLS (SELECT + INSERT only)
ALTER TABLE public.hotel_reservation_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.hotel_reservation_audit_logs FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.hotel_reservation_audit_logs FROM nexestate_app;
GRANT SELECT, INSERT ON TABLE public.hotel_reservation_audit_logs TO nexestate_app;

DROP POLICY IF EXISTS tenant_isolation_hotel_reservation_audit_logs_select ON public.hotel_reservation_audit_logs;
CREATE POLICY tenant_isolation_hotel_reservation_audit_logs_select ON public.hotel_reservation_audit_logs
    FOR SELECT TO nexestate_app
    USING (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_hotel_reservation_audit_logs_insert ON public.hotel_reservation_audit_logs;
CREATE POLICY tenant_isolation_hotel_reservation_audit_logs_insert ON public.hotel_reservation_audit_logs
    FOR INSERT TO nexestate_app
    WITH CHECK (organization_id = public.current_organization_id());
