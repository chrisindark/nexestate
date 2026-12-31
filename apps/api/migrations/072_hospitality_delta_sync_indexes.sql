-- Delta-sync indexes for hospitality list endpoints filtered by updatedSince.
CREATE INDEX IF NOT EXISTS idx_lodge_reservations_org_updated
    ON public.lodge_reservations (organization_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_dorm_allocations_org_updated
    ON public.dorm_allocations (organization_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_dorm_rooms_org_updated
    ON public.dorm_rooms (organization_id, updated_at DESC);
