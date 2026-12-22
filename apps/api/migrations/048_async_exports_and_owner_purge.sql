-- ============================================================================
-- Migration: 048_async_exports_and_owner_purge.sql
-- P1.2: Async background workspace data exports + owner self-serve hard delete.
--
-- 1. Adds progress, claim/retry, and download tracking columns to
--    `public.organization_exports` so exports return 202 immediately, execute
--    asynchronously with durable retry/recovery via `export-jobs`, and record
--    when a backup snapshot was downloaded prior to workspace deletion.
-- 2. Adds `public.owner_purge_organization_workspace(...)` SECURITY DEFINER
--    function mirroring `046_fix_purge_sales_order_items.sql`, strictly scoped
--    to `public.current_organization_id()` and requiring:
--      - Active primary owner membership (`role = 'owner' AND is_primary_owner`)
--      - DB-level 2FA enabled (`user_two_factors.status = 'enabled'`)
--    Pre-deletes POS return/order items before cascading `organizations` so
--    `043`/`008` check constraint conflicts cannot abort purge.
-- ============================================================================

ALTER TABLE public.organization_exports
    ADD COLUMN IF NOT EXISTS progress_tables INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_tables INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS downloaded_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_org_exports_pending
    ON public.organization_exports (status, created_at)
    WHERE status IN ('pending', 'running');

-- Existing tenant policy on organization_exports is FOR ALL; platform_admin
-- select/update policies already exist from 026_organization_exports.sql.

CREATE OR REPLACE FUNCTION public.owner_purge_organization_workspace(
    p_owner_user_id VARCHAR(255),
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
    v_is_primary_owner BOOLEAN := FALSE;
    v_member_user_ids VARCHAR(255)[];
    v_orphan_user_ids VARCHAR(255)[];
    v_storage_objects JSONB := '[]'::jsonb;
    v_2fa_status VARCHAR(16);
BEGIN
    IF public.current_organization_id() IS NULL
       OR public.current_organization_id() != p_organization_id THEN
        RAISE EXCEPTION 'Tenant context mismatch for self-serve workspace deletion'
            USING ERRCODE = '42501';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = p_organization_id
          AND m.user_id = p_owner_user_id
          AND m.role = 'owner'
          AND m.is_primary_owner = TRUE
          AND m.status = 'active'
    ) INTO v_is_primary_owner;

    IF NOT v_is_primary_owner THEN
        RAISE EXCEPTION 'Only the active primary workspace owner can permanently delete this workspace'
            USING ERRCODE = '42501';
    END IF;

    -- DB-level 2FA gate: owner must have TOTP 2FA enabled.
    SELECT status INTO v_2fa_status
    FROM public.user_two_factors
    WHERE user_id = p_owner_user_id;

    IF v_2fa_status IS NULL OR v_2fa_status != 'enabled' THEN
        RAISE EXCEPTION 'Two-factor authentication must be enabled before permanently deleting a workspace'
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

    -- Avoid the products -> sales_order_items SET NULL cascade tripping
    -- chk_sales_order_item_type (see 046_fix_purge_sales_order_items.sql).
    DELETE FROM public.sales_return_items sri
    USING public.sales_returns sr
    WHERE sr.id = sri.sales_return_id
      AND sr.organization_id = p_organization_id;

    DELETE FROM public.sales_order_items soi
    USING public.sales_orders so
    WHERE so.id = soi.sales_order_id
      AND so.organization_id = p_organization_id;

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

        DELETE FROM public.user_sessions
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

REVOKE ALL ON FUNCTION public.owner_purge_organization_workspace(VARCHAR, VARCHAR, VARCHAR[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.owner_purge_organization_workspace(VARCHAR, VARCHAR, VARCHAR[]) TO nexestate_app;
