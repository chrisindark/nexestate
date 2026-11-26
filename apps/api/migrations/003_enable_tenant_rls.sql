-- ============================================================================
-- Migration: 003_enable_tenant_rls.sql
-- Purpose:
--   Enable PostgreSQL Row Level Security (RLS) on all tenant-scoped tables in
--   public and enforce organization isolation for role "nexestate_app".
--   Superuser "postgres" bypasses RLS automatically for migrations and admin access.
--
-- Usage by API (per request / transaction):
--   SELECT set_config('app.current_organization_id', $1, true);
-- ============================================================================

-- Helper returning the active organization ID from transaction/session config.
-- Returns NULL when unset or blank so policies fail closed.
CREATE OR REPLACE FUNCTION public.current_organization_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT NULLIF(pg_catalog.current_setting('app.current_organization_id', true), '');
$$;

REVOKE ALL ON FUNCTION public.current_organization_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_organization_id() TO nexestate_app;

-- Supportive indexes for parent-join RLS checks
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_business_id
    ON public.inventory_transactions(business_id);
CREATE INDEX IF NOT EXISTS idx_sales_order_items_sales_order_id
    ON public.sales_order_items(sales_order_id);

-- Enable RLS on all tenant tables
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.floors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_space_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_expenses ENABLE ROW LEVEL SECURITY;

-- Tenant isolation policies for nexestate_app
DROP POLICY IF EXISTS tenant_isolation_organizations ON public.organizations;
CREATE POLICY tenant_isolation_organizations ON public.organizations
    FOR ALL
    TO nexestate_app
    USING (id = public.current_organization_id())
    WITH CHECK (id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_properties ON public.properties;
CREATE POLICY tenant_isolation_properties ON public.properties
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_buildings ON public.buildings;
CREATE POLICY tenant_isolation_buildings ON public.buildings
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_floors ON public.floors;
CREATE POLICY tenant_isolation_floors ON public.floors
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_spaces ON public.spaces;
CREATE POLICY tenant_isolation_spaces ON public.spaces
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_businesses ON public.businesses;
CREATE POLICY tenant_isolation_businesses ON public.businesses
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_business_space_assignments ON public.business_space_assignments;
CREATE POLICY tenant_isolation_business_space_assignments ON public.business_space_assignments
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_products ON public.products;
CREATE POLICY tenant_isolation_products ON public.products
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_inventory_transactions ON public.inventory_transactions;
CREATE POLICY tenant_isolation_inventory_transactions ON public.inventory_transactions
    FOR ALL
    TO nexestate_app
    USING (
        EXISTS (
            SELECT 1
            FROM public.businesses b
            WHERE b.id = inventory_transactions.business_id
              AND b.organization_id = public.current_organization_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.businesses b
            WHERE b.id = inventory_transactions.business_id
              AND b.organization_id = public.current_organization_id()
        )
    );

DROP POLICY IF EXISTS tenant_isolation_sales_orders ON public.sales_orders;
CREATE POLICY tenant_isolation_sales_orders ON public.sales_orders
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS tenant_isolation_sales_order_items ON public.sales_order_items;
CREATE POLICY tenant_isolation_sales_order_items ON public.sales_order_items
    FOR ALL
    TO nexestate_app
    USING (
        EXISTS (
            SELECT 1
            FROM public.sales_orders so
            WHERE so.id = sales_order_items.sales_order_id
              AND so.organization_id = public.current_organization_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.sales_orders so
            WHERE so.id = sales_order_items.sales_order_id
              AND so.organization_id = public.current_organization_id()
        )
    );

DROP POLICY IF EXISTS tenant_isolation_shop_expenses ON public.shop_expenses;
CREATE POLICY tenant_isolation_shop_expenses ON public.shop_expenses
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
