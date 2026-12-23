-- ============================================================================
-- Migration: 064_accommodation_dorm_rooms_and_room_lifecycle.sql
-- Usage-driven accommodation spaces (Lodge room OR Dormitory room, never both),
-- first-class dormitory rooms containing many beds, and support for unlinking /
-- reassigning rooms from their physical spaces.
-- ============================================================================

-- 1. Physical space type becomes neutral "accommodation".
--    Operational usage is decided by the attached lodge_rooms / dorm_rooms row.
UPDATE public.spaces
SET space_type = 'accommodation',
    updated_at = CURRENT_TIMESTAMP
WHERE space_type IN ('lodge_room', 'dorm_bed');

-- 2. First-class dormitory rooms (1 room = 1 physical space or standalone)
CREATE TABLE IF NOT EXISTS public.dorm_rooms (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) REFERENCES public.businesses(id) ON DELETE SET NULL,
    space_id VARCHAR(36) REFERENCES public.spaces(id) ON DELETE RESTRICT,
    room_number VARCHAR(64),
    room_name VARCHAR(128),
    gender_policy VARCHAR(16) NOT NULL DEFAULT 'mixed'
        CHECK (gender_policy IN ('mixed', 'male', 'female')),
    operational_status VARCHAR(32) NOT NULL DEFAULT 'available'
        CHECK (operational_status IN ('available', 'occupied', 'maintenance')),
    housekeeping_status VARCHAR(32) NOT NULL DEFAULT 'clean'
        CHECK (housekeeping_status IN ('clean', 'dirty', 'out_of_order')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_dorm_room_space UNIQUE (organization_id, space_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_room_standalone_number
    ON public.dorm_rooms(organization_id, room_number)
    WHERE space_id IS NULL AND room_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dorm_rooms_org_status
    ON public.dorm_rooms(organization_id, operational_status, housekeeping_status);

CREATE INDEX IF NOT EXISTS idx_dorm_rooms_business
    ON public.dorm_rooms(organization_id, business_id);

-- 3. Attach beds to dormitory rooms, backfilling from the previous
--    one-space-per-bed / free-text room_label model.
ALTER TABLE public.dorm_beds
    ADD COLUMN IF NOT EXISTS dorm_room_id VARCHAR(36)
    REFERENCES public.dorm_rooms(id) ON DELETE RESTRICT;

-- 3a. Beds previously linked to a space: each linked space becomes a room.
INSERT INTO public.dorm_rooms (
    id, organization_id, business_id, space_id, room_number, room_name,
    gender_policy, operational_status, housekeeping_status, notes, created_at
)
SELECT
    'drm-' || substr(md5(db.organization_id || ':space:' || db.space_id), 1, 12),
    db.organization_id,
    db.business_id,
    db.space_id,
    COALESCE(NULLIF(s.identifier, ''), db.bed_identifier),
    COALESCE(NULLIF(db.room_label, ''), s.display_name, 'General Dorm'),
    db.gender_policy,
    db.operational_status,
    db.housekeeping_status,
    'Migrated from space-linked dormitory bed',
    db.created_at
FROM public.dorm_beds db
JOIN public.spaces s ON s.id = db.space_id
WHERE db.space_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- 3b. Standalone beds grouped by (organization, business, room_label) become rooms.
INSERT INTO public.dorm_rooms (
    id, organization_id, business_id, space_id, room_number, room_name,
    gender_policy, operational_status, housekeeping_status, notes, created_at
)
SELECT
    'drm-' || substr(
        md5(db.organization_id || ':standalone:' || COALESCE(db.business_id, '-') || ':' || COALESCE(db.room_label, 'General Dorm')),
        1,
        12
    ),
    db.organization_id,
    db.business_id,
    NULL,
    NULL,
    COALESCE(NULLIF(db.room_label, ''), 'General Dorm'),
    CASE
        WHEN COUNT(DISTINCT db.gender_policy) = 1 THEN MIN(db.gender_policy)
        ELSE 'mixed'
    END,
    'available',
    'clean',
    'Migrated from standalone dormitory beds',
    MIN(db.created_at)
FROM public.dorm_beds db
WHERE db.space_id IS NULL
GROUP BY db.organization_id, db.business_id, db.room_label
ON CONFLICT DO NOTHING;

-- 3c. Link space-backed beds to the room created from their space.
UPDATE public.dorm_beds db
SET dorm_room_id = dr.id
FROM public.dorm_rooms dr
WHERE db.space_id IS NOT NULL
  AND db.dorm_room_id IS NULL
  AND dr.organization_id = db.organization_id
  AND dr.space_id = db.space_id;

-- 3d. Link standalone beds to their grouped room.
UPDATE public.dorm_beds db
SET dorm_room_id = dr.id
FROM public.dorm_rooms dr
WHERE db.space_id IS NULL
  AND db.dorm_room_id IS NULL
  AND dr.organization_id = db.organization_id
  AND dr.space_id IS NULL
  AND dr.room_name = COALESCE(NULLIF(db.room_label, ''), 'General Dorm')
  AND dr.business_id IS NOT DISTINCT FROM db.business_id;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.dorm_beds WHERE dorm_room_id IS NULL) THEN
        RAISE EXCEPTION 'Migration 064 failed to attach one or more dormitory beds to a dorm room.';
    END IF;
END $$;

ALTER TABLE public.dorm_beds
    ALTER COLUMN dorm_room_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_bed_identifier_per_room
    ON public.dorm_beds(organization_id, dorm_room_id, bed_identifier)
    WHERE bed_identifier IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dorm_beds_room
    ON public.dorm_beds(organization_id, dorm_room_id);

-- 3e. Remove the legacy bed-level space/business/label linkage now that the
--    room owns the physical space and business.
ALTER TABLE public.dorm_beds
    DROP CONSTRAINT IF EXISTS uq_dorm_bed_space;

DROP INDEX IF EXISTS public.uq_dorm_bed_standalone_identifier;
DROP INDEX IF EXISTS public.idx_dorm_beds_business;

ALTER TABLE public.dorm_beds
    DROP COLUMN IF EXISTS space_id,
    DROP COLUMN IF EXISTS room_label,
    DROP COLUMN IF EXISTS business_id;

-- 4. Grants and RLS for dorm_rooms
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.dorm_rooms
TO nexestate_app;

ALTER TABLE public.dorm_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_dorm_rooms ON public.dorm_rooms;
CREATE POLICY tenant_isolation_dorm_rooms ON public.dorm_rooms
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
