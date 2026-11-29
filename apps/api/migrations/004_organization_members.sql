-- ============================================================================
-- Migration: 004_organization_members.sql
-- Purpose:
--   Add organization_members boundary table (Phase 1 foundation) associating
--   authenticated user IDs with organizations and roles, protected by RLS.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.organization_members (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id VARCHAR(64) NOT NULL,
    email VARCHAR(255),
    full_name VARCHAR(255),
    role VARCHAR(32) NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'manager', 'accountant', 'staff')),
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_organization_member UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_organization_members_user_id
    ON public.organization_members(user_id);

CREATE INDEX IF NOT EXISTS idx_organization_members_org_id
    ON public.organization_members(organization_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_members TO nexestate_app;

ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_organization_members ON public.organization_members;
CREATE POLICY tenant_isolation_organization_members ON public.organization_members
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
