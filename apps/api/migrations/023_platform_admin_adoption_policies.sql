-- Platform-admin SELECT policies for module-adoption metrics in the
-- superadmin overview (P1.4). Same model as 022: permissive policies
-- that apply only when app.is_platform_admin = 'on' (set server-side
-- solely on PlatformAdminGuard-gated code paths). Tenant traffic is
-- unaffected.

DROP POLICY IF EXISTS platform_admin_tenants ON public.tenants;
CREATE POLICY platform_admin_tenants ON public.tenants
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_lodge_reservations ON public.lodge_reservations;
CREATE POLICY platform_admin_lodge_reservations ON public.lodge_reservations
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());

DROP POLICY IF EXISTS platform_admin_dorm_allocations ON public.dorm_allocations;
CREATE POLICY platform_admin_dorm_allocations ON public.dorm_allocations
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());
