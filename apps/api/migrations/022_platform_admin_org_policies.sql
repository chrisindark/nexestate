-- Platform-admin read/update policies for the admin organizations &
-- quota console.
--
-- Tenant policies (003) only expose rows to the caller's own
-- organization. The admin console lists every organization and its
-- usage counts, and updates organizations.plan / billing_exempt, so it
-- needs cross-organization access on organizations plus SELECT on the
-- counted child tables. These permissive policies apply ONLY when the
-- transaction-local app.is_platform_admin setting is 'on', which the API
-- sets (DatabaseService.userContextTransaction) solely on code paths
-- already gated by PlatformAdminGuard. Regular tenant traffic always
-- runs with the setting 'off' and is unaffected.

DROP POLICY IF EXISTS platform_admin_organizations_select ON public.organizations;
CREATE POLICY platform_admin_organizations_select ON public.organizations
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_organizations_update ON public.organizations;
CREATE POLICY platform_admin_organizations_update ON public.organizations
    FOR UPDATE TO nexestate_app
    USING (public.is_platform_admin())
    WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_properties ON public.properties;
CREATE POLICY platform_admin_properties ON public.properties
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_spaces ON public.spaces;
CREATE POLICY platform_admin_spaces ON public.spaces
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_organization_members ON public.organization_members;
CREATE POLICY platform_admin_organization_members ON public.organization_members
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_sales_orders ON public.sales_orders;
CREATE POLICY platform_admin_sales_orders ON public.sales_orders
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());
