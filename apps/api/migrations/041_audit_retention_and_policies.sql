-- ============================================================================
-- Migration: 041_audit_retention_and_policies.sql
-- Phase 4 / Slice 4B (P2.1): Global & Tenant Audit Log Retention Policies.
--
-- Keeps public.audit_logs append-only for nexestate_app (SELECT, INSERT only),
-- adds per-organization configurable retention (`audit_retention_days`), an
-- ascending created_at index for fast oldest-row batch pruning, and a bounded
-- SECURITY DEFINER function `public.prune_expired_audit_logs(...)` callable
-- solely under platform-admin context (scheduled retention job).
-- ============================================================================

ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS audit_retention_days INTEGER NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'organizations_audit_retention_days_check'
    ) THEN
        ALTER TABLE public.organizations
            ADD CONSTRAINT organizations_audit_retention_days_check
            CHECK (
                audit_retention_days IS NULL
                OR (audit_retention_days >= 7 AND audit_retention_days <= 3650)
            );
    END IF;
END $$;

COMMENT ON COLUMN public.organizations.audit_retention_days IS
    'Optional tenant-level audit log retention in days (7..3650). NULL inherits the tier/global default; clamped by plan & global ceiling at runtime.';

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at_asc
    ON public.audit_logs (created_at ASC);

CREATE OR REPLACE FUNCTION public.prune_expired_audit_logs(
    p_global_max_days INTEGER,
    p_system_days INTEGER,
    p_free_days INTEGER,
    p_starter_days INTEGER,
    p_pro_days INTEGER,
    p_batch_limit INTEGER DEFAULT 5000
)
RETURNS TABLE (
    deleted_count INTEGER,
    org_rows_deleted INTEGER,
    system_rows_deleted INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_global_max INTEGER := LEAST(GREATEST(COALESCE(p_global_max_days, 365), 7), 3650);
    v_system_days INTEGER := LEAST(GREATEST(COALESCE(p_system_days, 90), 7), v_global_max);
    v_free_days INTEGER := LEAST(GREATEST(COALESCE(p_free_days, 30), 7), v_global_max);
    v_starter_days INTEGER := LEAST(GREATEST(COALESCE(p_starter_days, 90), 7), v_global_max);
    v_pro_days INTEGER := LEAST(GREATEST(COALESCE(p_pro_days, 365), 7), v_global_max);
    v_batch INTEGER := LEAST(GREATEST(COALESCE(p_batch_limit, 5000), 1), 25000);
    v_org_deleted INTEGER := 0;
    v_sys_deleted INTEGER := 0;
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Platform admin context required to prune audit logs'
            USING ERRCODE = '42501';
    END IF;

    WITH org_policies AS (
        SELECT
            o.id AS organization_id,
            CASE
                WHEN COALESCE(o.billing_exempt, FALSE) THEN
                    LEAST(GREATEST(COALESCE(o.audit_retention_days, v_global_max), 7), v_global_max)
                ELSE
                    LEAST(
                        GREATEST(
                            COALESCE(
                                o.audit_retention_days,
                                CASE
                                    WHEN o.property_plan = 'pro' OR o.pos_plan = 'pro' THEN v_pro_days
                                    WHEN o.property_plan = 'starter' OR o.pos_plan = 'starter' THEN v_starter_days
                                    ELSE v_free_days
                                END
                            ),
                            7
                        ),
                        CASE
                            WHEN o.property_plan = 'pro' OR o.pos_plan = 'pro' THEN v_pro_days
                            WHEN o.property_plan = 'starter' OR o.pos_plan = 'starter' THEN v_starter_days
                            ELSE v_free_days
                        END,
                        v_global_max
                    )
            END AS effective_days
        FROM public.organizations o
    ),
    candidates AS (
        SELECT
            al.id,
            (al.organization_id IS NOT NULL) AS is_org_row
        FROM public.audit_logs al
        LEFT JOIN org_policies op ON op.organization_id = al.organization_id
        WHERE (
            al.organization_id IS NULL
            AND al.created_at < (CURRENT_TIMESTAMP - pg_catalog.make_interval(days => v_system_days))
        ) OR (
            al.organization_id IS NOT NULL
            AND al.created_at < (
                CURRENT_TIMESTAMP - pg_catalog.make_interval(days => COALESCE(op.effective_days, v_free_days))
            )
        )
        ORDER BY al.created_at ASC
        LIMIT v_batch
    ),
    deleted AS (
        DELETE FROM public.audit_logs target
        USING candidates c
        WHERE target.id = c.id
        RETURNING c.is_org_row
    )
    SELECT
        COUNT(*) FILTER (WHERE is_org_row)::INTEGER,
        COUNT(*) FILTER (WHERE NOT is_org_row)::INTEGER
    INTO v_org_deleted, v_sys_deleted
    FROM deleted;

    RETURN QUERY
    SELECT
        (v_org_deleted + v_sys_deleted)::INTEGER,
        v_org_deleted,
        v_sys_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_expired_audit_logs(INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.prune_expired_audit_logs(INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO nexestate_app;
