-- ============================================================================
-- Migration: 004_property_foundation_refinements.sql
-- Purpose:
--   1. Add sort_order to floors for natural building floor ordering.
--   2. Add area_sqft and notes to spaces.
--   3. Change spaces default status to 'available'.
--   4. Add performance indexes for property hierarchy drill-down and assignments.
-- ============================================================================

-- 1. Floor ordering
ALTER TABLE public.floors
    ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;

-- 2. Space attributes
ALTER TABLE public.spaces
    ADD COLUMN IF NOT EXISTS area_sqft INT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT NULL;

-- 3. Default space status is 'available'
ALTER TABLE public.spaces
    ALTER COLUMN status SET DEFAULT 'available';

-- 4. Indexes for fast hierarchy queries
CREATE INDEX IF NOT EXISTS idx_buildings_property
    ON public.buildings(property_id);

CREATE INDEX IF NOT EXISTS idx_floors_building
    ON public.floors(building_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_spaces_floor
    ON public.spaces(floor_id);

CREATE INDEX IF NOT EXISTS idx_spaces_type_status
    ON public.spaces(organization_id, space_type, status);

CREATE INDEX IF NOT EXISTS idx_business_assignments_lookup
    ON public.business_space_assignments(space_id, status);

CREATE INDEX IF NOT EXISTS idx_business_assignments_business
    ON public.business_space_assignments(business_id);
