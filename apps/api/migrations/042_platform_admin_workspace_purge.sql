-- ============================================================================
-- Migration: 042_platform_admin_workspace_purge.sql
-- Platform-admin 2FA-guarded workspace termination & hard purge.
--
-- Why SECURITY DEFINER:
--   - Tenant tables enforce organization_id = current_organization_id() RLS.
--   - Several child tables (pos_cashiers, activation_funnel_events, audit_logs)
--     revoke DELETE/UPDATE from nexestate_app to protect normal runtime traffic.
--   - account_approvals and user_two_factors restrict cross-user deletes.
--
-- This function runs strictly under public.is_platform_admin(), additionally
-- requires the calling admin to have 2FA enabled (user_two_factors status =
-- 'enabled'), atomically revokes active impersonation sessions, collects
-- Storage paths before cascade, deletes the organization (cascading all tenant
-- data while setting audit_logs.organization_id = NULL via ON DELETE SET
-- NULL), and cleans up orphaned account_approvals / user_two_factors rows for
-- users with zero remaining workspace memberships.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.purge_organization_workspace(
    p_admin_user_id VARCHAR(255),
    p_organization_id VARCHAR(36),
    p_protected_user_ids VARCHAR(255)[] DEFAULT ARRAY[]::VARCHAR(255)[]
)
RETURNS TABLE (
    deleted_organization_id VARCHAR(36),
    deleted_organization_name VARCHAR(255),
    orphan_user_ids VARCHAR(255)[],
    storage_objects JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_org_name VARCHAR(255);
    v_member_user_ids VARCHAR(255)[];
    v_orphan_user_ids VARCHAR(255)[];
    v_storage_objects JSONB := '[]'::jsonb;
    v_2fa_status VARCHAR(16);
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Platform admin context required to purge workspaces'
            USING ERRCODE = '42501';
    END IF;

    -- DB-level 2FA gate: the calling admin must have 2FA enabled.
    SELECT status INTO v_2fa_status
    FROM public.user_two_factors
    WHERE user_id = p_admin_user_id;

    IF v_2fa_status IS NULL OR v_2fa_status != 'enabled' THEN
        RAISE EXCEPTION 'Two-factor authentication must be enabled on the admin account before purging workspaces'
            USING ERRCODE = '42501';
    END IF;

    SELECT o.name
    INTO v_org_name
    FROM public.organizations o
    WHERE o.id = p_organization_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    SELECT COALESCE(ARRAY_AGG(DISTINCT m.user_id), ARRAY[]::VARCHAR(255)[])
    INTO v_member_user_ids
    FROM public.organization_members m
    WHERE m.organization_id = p_organization_id;

    SELECT COALESCE(
        jsonb_agg(obj),
        '[]'::jsonb
    )
    INTO v_storage_objects
    FROM (
        SELECT jsonb_build_object(
            'bucketName', d.bucket_name,
            'objectPath', d.object_path
        ) AS obj
        FROM public.documents d
        WHERE d.organization_id = p_organization_id
          AND d.object_path IS NOT NULL
          AND d.status != 'deleted'
        UNION ALL
        SELECT jsonb_build_object(
            'bucketName', e.bucket_name,
            'objectPath', e.object_path
        ) AS obj
        FROM public.organization_exports e
        WHERE e.organization_id = p_organization_id
          AND e.object_path IS NOT NULL
    ) collected;

    UPDATE public.impersonation_sessions
    SET revoked_at = CURRENT_TIMESTAMP
    WHERE subject_organization_id = p_organization_id
      AND revoked_at IS NULL;

    DELETE FROM public.organizations
    WHERE id = p_organization_id;

    SELECT COALESCE(ARRAY_AGG(uid), ARRAY[]::VARCHAR(255)[])
    INTO v_orphan_user_ids
    FROM unnest(COALESCE(v_member_user_ids, ARRAY[]::VARCHAR(255)[])) AS uid
    WHERE uid IS NOT NULL
      AND NOT (uid = ANY(COALESCE(p_protected_user_ids, ARRAY[]::VARCHAR(255)[])))
      AND NOT EXISTS (
          SELECT 1
          FROM public.organization_members m
          WHERE m.user_id = uid
      );

    IF COALESCE(array_length(v_orphan_user_ids, 1), 0) > 0 THEN
        DELETE FROM public.account_approvals
        WHERE user_id = ANY(v_orphan_user_ids);

        DELETE FROM public.user_two_factors
        WHERE user_id = ANY(v_orphan_user_ids);
    END IF;

    RETURN QUERY
    SELECT
        p_organization_id,
        v_org_name,
        COALESCE(v_orphan_user_ids, ARRAY[]::VARCHAR(255)[]),
        COALESCE(v_storage_objects, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.purge_organization_workspace(VARCHAR, VARCHAR, VARCHAR[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_organization_workspace(VARCHAR, VARCHAR, VARCHAR[]) TO nexestate_app;
