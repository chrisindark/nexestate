-- ============================================================================
-- Migration: 011_lodge_operations.sql
-- Phase 4: Lodge / Guesthouse Operations
-- Notes:
--   - Models lodge rooms on top of existing spaces (space_type = 'lodge_room').
--   - All monetary amounts stored as BIGINT integer paise (1 INR = 100 paise).
--   - All date-only concepts stored as DATE (calendar dates in Asia/Kolkata).
--   - Supports room inventory, guests, non-overlapping reservations, check-in/out,
--     folios/charges, immutable payment receipts, housekeeping, and Finance linkage.
-- ============================================================================

-- 1. Lodge Rooms (attributes & operational/housekeeping state linked 1:1 to spaces)
CREATE TABLE IF NOT EXISTS public.lodge_rooms (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    space_id VARCHAR(36) NOT NULL REFERENCES public.spaces(id) ON DELETE RESTRICT,
    room_category VARCHAR(32) NOT NULL DEFAULT 'standard'
        CHECK (room_category IN ('standard', 'deluxe', 'suite', 'family', 'single', 'double')),
    bed_count INT NOT NULL DEFAULT 1 CHECK (bed_count >= 1),
    max_occupancy INT NOT NULL DEFAULT 2 CHECK (max_occupancy >= 1),
    base_nightly_rate_paise BIGINT NOT NULL DEFAULT 0 CHECK (base_nightly_rate_paise >= 0),
    is_sellable BOOLEAN NOT NULL DEFAULT TRUE,
    operational_status VARCHAR(32) NOT NULL DEFAULT 'available'
        CHECK (operational_status IN ('available', 'occupied', 'maintenance')),
    housekeeping_status VARCHAR(32) NOT NULL DEFAULT 'clean'
        CHECK (housekeeping_status IN ('clean', 'dirty', 'inspecting', 'out_of_order')),
    amenities TEXT,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_lodge_room_space UNIQUE (organization_id, space_id)
);

CREATE INDEX IF NOT EXISTS idx_lodge_rooms_org_status
    ON public.lodge_rooms(organization_id, operational_status, housekeeping_status);

-- 2. Lodge Guests
CREATE TABLE IF NOT EXISTS public.lodge_guests (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(32),
    email VARCHAR(255),
    id_proof_type VARCHAR(64),
    id_proof_number VARCHAR(128),
    address TEXT,
    nationality VARCHAR(100) DEFAULT 'Indian',
    notes TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lodge_guests_org_status
    ON public.lodge_guests(organization_id, status);

-- 3. Lodge Reservations & Stays
CREATE TABLE IF NOT EXISTS public.lodge_reservations (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    reservation_number VARCHAR(64) NOT NULL,
    room_id VARCHAR(36) NOT NULL REFERENCES public.lodge_rooms(id) ON DELETE RESTRICT,
    guest_id VARCHAR(36) NOT NULL REFERENCES public.lodge_guests(id) ON DELETE RESTRICT,
    check_in_date DATE NOT NULL,
    check_out_date DATE NOT NULL,
    adults_count INT NOT NULL DEFAULT 1 CHECK (adults_count >= 1),
    children_count INT NOT NULL DEFAULT 0 CHECK (children_count >= 0),
    nightly_rate_paise BIGINT NOT NULL CHECK (nightly_rate_paise >= 0),
    status VARCHAR(32) NOT NULL DEFAULT 'confirmed'
        CHECK (status IN ('confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show')),
    checked_in_at TIMESTAMP WITH TIME ZONE,
    checked_out_at TIMESTAMP WITH TIME ZONE,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    cancellation_reason TEXT,
    notes TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_lodge_reservation_number UNIQUE (organization_id, reservation_number),
    CONSTRAINT chk_lodge_stay_dates CHECK (check_out_date > check_in_date)
);

-- At most one active checked-in stay per room at a time
CREATE UNIQUE INDEX IF NOT EXISTS uq_lodge_checked_in_room
    ON public.lodge_reservations(room_id)
    WHERE status = 'checked_in';

CREATE INDEX IF NOT EXISTS idx_lodge_reservations_org_dates
    ON public.lodge_reservations(organization_id, status, check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_lodge_reservations_room
    ON public.lodge_reservations(room_id, status, check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_lodge_reservations_guest
    ON public.lodge_reservations(organization_id, guest_id);

-- 4. Lodge Folio Charges
CREATE TABLE IF NOT EXISTS public.lodge_charges (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.lodge_reservations(id) ON DELETE RESTRICT,
    guest_id VARCHAR(36) NOT NULL REFERENCES public.lodge_guests(id) ON DELETE RESTRICT,
    charge_date DATE NOT NULL,
    charge_type VARCHAR(32) NOT NULL DEFAULT 'room_tariff'
        CHECK (charge_type IN ('room_tariff', 'extra_bed', 'food_beverage', 'laundry', 'damage', 'discount', 'other')),
    description VARCHAR(255) NOT NULL,
    quantity INT NOT NULL DEFAULT 1 CHECK (quantity >= 1),
    unit_amount_paise BIGINT NOT NULL,
    total_paise BIGINT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'void')),
    void_reason TEXT,
    created_by VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lodge_charges_reservation
    ON public.lodge_charges(reservation_id, status);

-- 5. Lodge Folio Payments / Receipts (immutable; corrected via auditable reversals)
CREATE TABLE IF NOT EXISTS public.lodge_payments (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    reservation_id VARCHAR(36) NOT NULL REFERENCES public.lodge_reservations(id) ON DELETE RESTRICT,
    guest_id VARCHAR(36) NOT NULL REFERENCES public.lodge_guests(id) ON DELETE RESTRICT,
    receipt_number VARCHAR(64) NOT NULL,
    payment_date DATE NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    payment_method VARCHAR(32) NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER')),
    reference_number VARCHAR(128),
    status VARCHAR(32) NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
    reversed_at TIMESTAMP WITH TIME ZONE,
    reversal_reason TEXT,
    reversed_by VARCHAR(64),
    recorded_by VARCHAR(64),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_lodge_receipt_number UNIQUE (organization_id, receipt_number)
);

CREATE INDEX IF NOT EXISTS idx_lodge_payments_org_date
    ON public.lodge_payments(organization_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_lodge_payments_reservation
    ON public.lodge_payments(reservation_id, status);

-- 6. Extend Finance source_type constraint & unique index to support lodge_payment
ALTER TABLE public.finance_transactions
    DROP CONSTRAINT IF EXISTS finance_transactions_source_type_check;

ALTER TABLE public.finance_transactions
    ADD CONSTRAINT finance_transactions_source_type_check CHECK (
        source_type IN (
            'manual',
            'rent_payment',
            'pos_sale',
            'shop_expense',
            'lodge_payment',
            'correction',
            'refund'
        )
    );

DROP INDEX IF EXISTS public.uq_finance_source_posted;

CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_source_posted
    ON public.finance_transactions(organization_id, source_type, source_id)
    WHERE source_id IS NOT NULL
      AND source_type IN ('rent_payment', 'pos_sale', 'shop_expense', 'lodge_payment')
      AND status = 'posted';

-- Grants to least-privilege application role
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.lodge_rooms,
    public.lodge_guests,
    public.lodge_reservations,
    public.lodge_charges,
    public.lodge_payments
TO nexestate_app;

-- Enable Row Level Security & tenant isolation policies
ALTER TABLE public.lodge_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lodge_guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lodge_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lodge_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lodge_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_lodge_rooms ON public.lodge_rooms;
CREATE POLICY tenant_isolation_lodge_rooms ON public.lodge_rooms
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_lodge_guests ON public.lodge_guests;
CREATE POLICY tenant_isolation_lodge_guests ON public.lodge_guests
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_lodge_reservations ON public.lodge_reservations;
CREATE POLICY tenant_isolation_lodge_reservations ON public.lodge_reservations
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_lodge_charges ON public.lodge_charges;
CREATE POLICY tenant_isolation_lodge_charges ON public.lodge_charges
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_lodge_payments ON public.lodge_payments;
CREATE POLICY tenant_isolation_lodge_payments ON public.lodge_payments
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
