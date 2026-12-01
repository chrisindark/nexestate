-- ============================================================================
-- Migration: 014_workspaces_standalone_and_access.sql
-- Milestone A: Modular Workspaces, Standalone Lodge/Dorm, Multi-Owner & Scoped Access
-- Notes:
--   - Adds enabled_modules + onboarding metadata to organizations (defaults keep
--     all 7 modules enabled for existing organizations).
--   - Extends organization_members with is_primary_owner and 'partner' role.
--   - Adds organization_invitations and member_scopes with strict RLS.
--   - Relaxes lodge_rooms.space_id & dorm_beds.space_id to nullable with
--     optional business_id and direct room/bed identifiers for standalone mode.
-- ============================================================================

-- 1. Organization module configuration & onboarding state
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS enabled_modules JSONB NOT NULL
        DEFAULT '["properties","businesses","tenancy","finance","lodge","dormitory","pos"]'::jsonb,
    ADD COLUMN IF NOT EXISTS onboarding_preset VARCHAR(32) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Extend organization_members for primary owner, co-owners, and partners
ALTER TABLE public.organization_members
    ADD COLUMN IF NOT EXISTS is_primary_owner BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.organization_members
    DROP CONSTRAINT IF EXISTS organization_members_role_check;

ALTER TABLE public.organization_members
    ADD CONSTRAINT organization_members_role_check
    CHECK (role IN ('owner', 'partner', 'manager', 'accountant', 'staff'));

-- Mark earliest owner per existing organization as primary owner if none marked yet
WITH ranked_owners AS (
    SELECT
        id,
        organization_id,
        ROW_NUMBER() OVER (PARTITION BY organization_id ORDER BY created_at ASC, id ASC) AS rn
    FROM public.organization_members
    WHERE role = 'owner'
)
UPDATE public.organization_members m
SET is_primary_owner = TRUE
FROM ranked_owners r
WHERE m.id = r.id
  AND r.rn = 1
  AND NOT EXISTS (
      SELECT 1 FROM public.organization_members existing
      WHERE existing.organization_id = m.organization_id
        AND existing.is_primary_owner = TRUE
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_primary_owner_per_org
    ON public.organization_members(organization_id)
    WHERE is_primary_owner = TRUE;

-- 3. Scoped permissions per non-owner member
CREATE TABLE IF NOT EXISTS public.member_scopes (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    member_id VARCHAR(36) NOT NULL REFERENCES public.organization_members(id) ON DELETE CASCADE,
    module VARCHAR(32) NOT NULL
        CHECK (module IN ('properties', 'businesses', 'tenancy', 'finance', 'lodge', 'dormitory', 'pos')),
    scope_type VARCHAR(32) NOT NULL
        CHECK (scope_type IN ('organization', 'property', 'business')),
    scope_id VARCHAR(36),
    access_level VARCHAR(16) NOT NULL
        CHECK (access_level IN ('read', 'operate', 'manage')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_member_scope_target CHECK (
        (scope_type = 'organization' AND scope_id IS NULL)
        OR (scope_type IN ('property', 'business') AND scope_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_member_scopes_member
    ON public.member_scopes(member_id);
CREATE INDEX IF NOT EXISTS idx_member_scopes_org_module
    ON public.member_scopes(organization_id, module);

-- 4. Organization invitations (supports Supabase email invite + copyable link)
CREATE TABLE IF NOT EXISTS public.organization_invitations (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    invited_role VARCHAR(32) NOT NULL
        CHECK (invited_role IN ('owner', 'partner', 'manager', 'accountant', 'staff')),
    role_template VARCHAR(64),
    scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    status VARCHAR(32) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    invited_by VARCHAR(64) NOT NULL,
    accepted_by VARCHAR(64),
    accepted_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_org_invitations_org_status
    ON public.organization_invitations(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_org_invitations_email_pending
    ON public.organization_invitations(lower(email), status);

-- 5. Standalone support for Lodge Rooms & Dormitory Beds (no Properties required)
ALTER TABLE public.lodge_rooms
    ALTER COLUMN space_id DROP NOT NULL;

ALTER TABLE public.lodge_rooms
    ADD COLUMN IF NOT EXISTS business_id VARCHAR(36) REFERENCES public.businesses(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS room_number VARCHAR(64),
    ADD COLUMN IF NOT EXISTS room_name VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uq_lodge_room_standalone_number
    ON public.lodge_rooms(organization_id, room_number)
    WHERE space_id IS NULL AND room_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lodge_rooms_business
    ON public.lodge_rooms(organization_id, business_id);

ALTER TABLE public.dorm_beds
    ALTER COLUMN space_id DROP NOT NULL;

ALTER TABLE public.dorm_beds
    ADD COLUMN IF NOT EXISTS business_id VARCHAR(36) REFERENCES public.businesses(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS bed_identifier VARCHAR(64),
    ADD COLUMN IF NOT EXISTS bed_name VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uq_dorm_bed_standalone_identifier
    ON public.dorm_beds(organization_id, room_label, bed_identifier)
    WHERE space_id IS NULL AND bed_identifier IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dorm_beds_business
    ON public.dorm_beds(organization_id, business_id);

-- 6. RLS helpers & policies for multi-org membership lookup and invitations
CREATE OR REPLACE FUNCTION public.current_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT NULLIF(pg_catalog.current_setting('app.current_user_id', true), '');
$$;

CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT NULLIF(pg_catalog.current_setting('app.current_user_email', true), '');
$$;

CREATE OR REPLACE FUNCTION public.current_invite_token_hash()
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT NULLIF(pg_catalog.current_setting('app.invite_token_hash', true), '');
$$;

REVOKE ALL ON FUNCTION public.current_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_id() TO nexestate_app;

REVOKE ALL ON FUNCTION public.current_user_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_email() TO nexestate_app;

REVOKE ALL ON FUNCTION public.current_invite_token_hash() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_invite_token_hash() TO nexestate_app;

-- Update organizations & organization_members SELECT policies so an authenticated user
-- can discover all workspaces they belong to while preserving strict write isolation.
DROP POLICY IF EXISTS tenant_isolation_organizations ON public.organizations;
DROP POLICY IF EXISTS tenant_isolation_organizations_select ON public.organizations;
DROP POLICY IF EXISTS tenant_isolation_organizations_write ON public.organizations;

CREATE POLICY tenant_isolation_organizations_select ON public.organizations
    FOR SELECT TO nexestate_app
    USING (
        id = public.current_organization_id()
        OR EXISTS (
            SELECT 1
            FROM public.organization_members m
            WHERE m.organization_id = organizations.id
              AND m.user_id = public.current_user_id()
              AND m.status = 'active'
        )
    );

CREATE POLICY tenant_isolation_organizations_write ON public.organizations
    FOR ALL TO nexestate_app
    USING (id = public.current_organization_id())
    WITH CHECK (id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_organization_members ON public.organization_members;
DROP POLICY IF EXISTS tenant_isolation_organization_members_select ON public.organization_members;
DROP POLICY IF EXISTS tenant_isolation_organization_members_write ON public.organization_members;

CREATE POLICY tenant_isolation_organization_members_select ON public.organization_members
    FOR SELECT TO nexestate_app
    USING (
        organization_id = public.current_organization_id()
        OR user_id = public.current_user_id()
    );

CREATE POLICY tenant_isolation_organization_members_write ON public.organization_members
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

-- Grants & RLS for member_scopes and organization_invitations
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.member_scopes,
    public.organization_invitations
TO nexestate_app;

ALTER TABLE public.member_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_member_scopes_select ON public.member_scopes;
DROP POLICY IF EXISTS tenant_isolation_member_scopes_write ON public.member_scopes;

CREATE POLICY tenant_isolation_member_scopes_select ON public.member_scopes
    FOR SELECT TO nexestate_app
    USING (
        organization_id = public.current_organization_id()
        OR EXISTS (
            SELECT 1
            FROM public.organization_members m
            WHERE m.id = member_scopes.member_id
              AND m.user_id = public.current_user_id()
              AND m.status = 'active'
        )
    );

CREATE POLICY tenant_isolation_member_scopes_write ON public.member_scopes
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_org_invitations_select ON public.organization_invitations;
DROP POLICY IF EXISTS tenant_isolation_org_invitations_write ON public.organization_invitations;

CREATE POLICY tenant_isolation_org_invitations_select ON public.organization_invitations
    FOR SELECT TO nexestate_app
    USING (
        organization_id = public.current_organization_id()
        OR (
            lower(email) = lower(public.current_user_email())
            AND status = 'pending'
        )
        OR token_hash = public.current_invite_token_hash()
    );

CREATE POLICY tenant_isolation_org_invitations_write ON public.organization_invitations
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
