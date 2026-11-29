-- ============================================================================
-- Migration: 002_create_app_role_and_grants.sql
-- Purpose:
--   1. Create the non-superuser application role "nexestate_app" (NOBYPASSRLS)
--      used by the API for all tenant-scoped database interactions.
--   2. Reserve a dedicated "admin" schema (and schema_migrations) exclusively
--      for the postgres superuser / migration role without RLS.
--   3. Grant least-privilege DML permissions on tenant tables in "public".
-- ============================================================================

-- 1. Create the application role if it does not already exist
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexestate_app') THEN
        CREATE ROLE nexestate_app WITH
            LOGIN
            PASSWORD 'nexestate_app'
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOREPLICATION
            NOBYPASSRLS;
    ELSE
        -- Ensure security attributes remain enforced even if role pre-existed
        ALTER ROLE nexestate_app WITH
            LOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOREPLICATION
            NOBYPASSRLS;
    END IF;
END
$$;

-- 2. Database & public schema usage (no DDL rights for nexestate_app)
DO $$
BEGIN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO nexestate_app', current_database());
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM nexestate_app;
GRANT USAGE ON SCHEMA public TO nexestate_app;

-- 3. Dedicated admin schema (unrestricted by RLS, inaccessible to nexestate_app)
CREATE SCHEMA IF NOT EXISTS admin;
REVOKE ALL ON SCHEMA admin FROM PUBLIC;
REVOKE ALL ON SCHEMA admin FROM nexestate_app;

-- 4. Lock down migration tracking table to superuser/migrator only
REVOKE ALL ON TABLE public.schema_migrations FROM PUBLIC;
REVOKE ALL ON TABLE public.schema_migrations FROM nexestate_app;

-- 5. Grant DML privileges on existing tenant tables in public
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.organizations,
    public.properties,
    public.buildings,
    public.floors,
    public.spaces,
    public.businesses,
    public.business_space_assignments,
    public.products,
    public.inventory_transactions,
    public.sales_orders,
    public.sales_order_items,
    public.shop_expenses
TO nexestate_app;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nexestate_app;

-- 6. Default privileges for future tenant tables/sequences created by postgres in public
--    (Note: future admin-only tables should live in schema "admin" or explicitly revoke grants)
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nexestate_app;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO nexestate_app;
