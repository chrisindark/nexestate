-- ============================================================================
-- Migration: 052_utility_submetering.sql
-- P3.2: Electricity, water, and gas sub-metering per space / lodge room /
--       dorm bed, using integer thousandths (milli-units) and integer paise
--       for zero floating-point rounding drift.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.utility_meters (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    meter_code VARCHAR(64) NOT NULL,
    meter_type VARCHAR(24) NOT NULL
        CHECK (meter_type IN ('electricity', 'water', 'gas', 'internet', 'other')),
    unit_label VARCHAR(16) NOT NULL DEFAULT 'kWh',
    target_type VARCHAR(24) NOT NULL
        CHECK (target_type IN ('space', 'lodge_room', 'dorm_bed')),
    space_id VARCHAR(36)
        REFERENCES public.spaces(id) ON DELETE RESTRICT,
    lodge_room_id VARCHAR(36)
        REFERENCES public.lodge_rooms(id) ON DELETE RESTRICT,
    dorm_bed_id VARCHAR(36)
        REFERENCES public.dorm_beds(id) ON DELETE RESTRICT,
    rate_per_unit_paise BIGINT NOT NULL
        CHECK (rate_per_unit_paise >= 0),
    fixed_charge_paise BIGINT NOT NULL DEFAULT 0
        CHECK (fixed_charge_paise >= 0),
    initial_reading_milli BIGINT NOT NULL DEFAULT 0
        CHECK (initial_reading_milli >= 0),
    last_reading_milli BIGINT NOT NULL DEFAULT 0
        CHECK (last_reading_milli >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_utility_meter_code UNIQUE (organization_id, meter_code),
    CONSTRAINT chk_utility_meter_target CHECK (
        (target_type = 'space' AND space_id IS NOT NULL AND lodge_room_id IS NULL AND dorm_bed_id IS NULL)
        OR (target_type = 'lodge_room' AND lodge_room_id IS NOT NULL AND space_id IS NULL AND dorm_bed_id IS NULL)
        OR (target_type = 'dorm_bed' AND dorm_bed_id IS NOT NULL AND space_id IS NULL AND lodge_room_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_utility_meters_org_active
    ON public.utility_meters (organization_id, is_active, target_type);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.utility_meters TO nexestate_app;
ALTER TABLE public.utility_meters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_utility_meters ON public.utility_meters;
CREATE POLICY tenant_isolation_utility_meters ON public.utility_meters
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.utility_readings (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    meter_id VARCHAR(36) NOT NULL
        REFERENCES public.utility_meters(id) ON DELETE RESTRICT,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    reading_date DATE NOT NULL,
    previous_reading_milli BIGINT NOT NULL
        CHECK (previous_reading_milli >= 0),
    current_reading_milli BIGINT NOT NULL,
    consumption_milli BIGINT NOT NULL
        CHECK (consumption_milli >= 0),
    rate_per_unit_paise BIGINT NOT NULL
        CHECK (rate_per_unit_paise >= 0),
    fixed_charge_paise BIGINT NOT NULL DEFAULT 0
        CHECK (fixed_charge_paise >= 0),
    amount_paise BIGINT NOT NULL
        CHECK (amount_paise >= 0),
    status VARCHAR(24) NOT NULL DEFAULT 'recorded'
        CHECK (status IN ('recorded', 'billed', 'void')),
    billed_charge_type VARCHAR(24)
        CHECK (billed_charge_type IN ('rent_charge', 'lodge_charge', 'dorm_fee_charge')),
    billed_charge_id VARCHAR(36),
    billed_at TIMESTAMP WITH TIME ZONE,
    notes TEXT,
    recorded_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_utility_reading_period CHECK (period_end >= period_start),
    CONSTRAINT chk_utility_reading_monotonic CHECK (current_reading_milli >= previous_reading_milli),
    CONSTRAINT chk_utility_reading_consumption CHECK (consumption_milli = current_reading_milli - previous_reading_milli)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_utility_reading_period_active
    ON public.utility_readings (organization_id, meter_id, period_start, period_end)
    WHERE status != 'void';

CREATE INDEX IF NOT EXISTS idx_utility_readings_org_meter
    ON public.utility_readings (organization_id, meter_id, period_end DESC);

CREATE INDEX IF NOT EXISTS idx_utility_readings_org_status
    ON public.utility_readings (organization_id, status, reading_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.utility_readings TO nexestate_app;
ALTER TABLE public.utility_readings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_utility_readings ON public.utility_readings;
CREATE POLICY tenant_isolation_utility_readings ON public.utility_readings
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
