import { Injectable } from '@nestjs/common';
import {
  getAllowedScopeIds,
  hasScopeAccess,
  isModuleEnabledForUser,
} from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type {
  SearchResultItem,
  UniversalSearchResponse,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';

export function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

@Injectable()
export class SearchService {
  constructor(private readonly db: DatabaseService) {}

  async search(
    orgId: string,
    user: AuthenticatedUser | undefined,
    rawQuery: string | undefined,
    perCategoryLimit = 5,
  ): Promise<UniversalSearchResponse> {
    const query = (rawQuery ?? '').trim().slice(0, 100);
    if (query.length < 2) {
      return { query, results: [] };
    }

    const limit = Math.min(Math.max(Math.trunc(perCategoryLimit || 5), 1), 10);
    const pattern = `%${escapeIlikePattern(query)}%`;

    const tasks: Array<Promise<SearchResultItem[]>> = [];

    // Properties, Buildings, Spaces, Maintenance Tickets (properties module)
    if (
      isModuleEnabledForUser(user, 'properties') &&
      hasScopeAccess(user, 'properties', 'read')
    ) {
      const propIds = getAllowedScopeIds(
        user,
        'properties',
        'property',
        'read',
      );
      if (propIds === 'all' || propIds.length > 0) {
        tasks.push(this.searchProperties(orgId, pattern, limit, propIds));
        tasks.push(this.searchBuildings(orgId, pattern, limit, propIds));
        tasks.push(this.searchSpaces(orgId, pattern, limit, propIds));
        tasks.push(
          this.searchMaintenanceTickets(orgId, pattern, limit, propIds),
        );
      }
    }

    // Tenants & Leases (tenancy module)
    if (
      isModuleEnabledForUser(user, 'tenancy') &&
      hasScopeAccess(user, 'tenancy', 'read')
    ) {
      const tenancyPropIds = getAllowedScopeIds(
        user,
        'tenancy',
        'property',
        'read',
      );
      if (tenancyPropIds === 'all' || tenancyPropIds.length > 0) {
        tasks.push(this.searchTenants(orgId, pattern, limit, tenancyPropIds));
        tasks.push(this.searchLeases(orgId, pattern, limit, tenancyPropIds));
      }
    }

    // Businesses (businesses or pos module, each limited to the scopes of
    // modules the member actually has enabled and read access to)
    const businessScopeSources: Array<'all' | string[]> = [];
    if (
      isModuleEnabledForUser(user, 'businesses') &&
      hasScopeAccess(user, 'businesses', 'read')
    ) {
      businessScopeSources.push(
        getAllowedScopeIds(user, 'businesses', 'business', 'read'),
      );
    }
    if (
      isModuleEnabledForUser(user, 'pos') &&
      hasScopeAccess(user, 'pos', 'read')
    ) {
      businessScopeSources.push(
        getAllowedScopeIds(user, 'pos', 'business', 'read'),
      );
    }
    if (businessScopeSources.length > 0) {
      const bizIds: 'all' | string[] = businessScopeSources.includes('all')
        ? 'all'
        : Array.from(
            new Set(
              businessScopeSources.flatMap((ids) => (ids === 'all' ? [] : ids)),
            ),
          );
      if (bizIds === 'all' || bizIds.length > 0) {
        tasks.push(this.searchBusinesses(orgId, pattern, limit, bizIds));
      }
    }

    // Products & Sales Orders (pos module)
    if (
      isModuleEnabledForUser(user, 'pos') &&
      hasScopeAccess(user, 'pos', 'read')
    ) {
      const posBizIds = getAllowedScopeIds(user, 'pos', 'business', 'read');
      if (posBizIds === 'all' || posBizIds.length > 0) {
        tasks.push(this.searchProducts(orgId, pattern, limit, posBizIds));
        tasks.push(this.searchOrders(orgId, pattern, limit, posBizIds));
      }
    }

    // Lodge Guests & Reservations (lodge module — fail-closed to org-wide read scope)
    if (
      isModuleEnabledForUser(user, 'lodge') &&
      hasScopeAccess(user, 'lodge', 'read')
    ) {
      const lodgePropIds = getAllowedScopeIds(
        user,
        'lodge',
        'property',
        'read',
      );
      if (lodgePropIds === 'all') {
        tasks.push(this.searchLodgeGuests(orgId, pattern, limit));
        tasks.push(this.searchLodgeReservations(orgId, pattern, limit));
      }
    }

    // Dormitory Residents (dormitory module — fail-closed to org-wide read scope)
    if (
      isModuleEnabledForUser(user, 'dormitory') &&
      hasScopeAccess(user, 'dormitory', 'read')
    ) {
      const dormPropIds = getAllowedScopeIds(
        user,
        'dormitory',
        'property',
        'read',
      );
      if (dormPropIds === 'all') {
        tasks.push(this.searchDormResidents(orgId, pattern, limit));
      }
    }

    const batches = await Promise.all(tasks);
    return {
      query,
      results: batches.flat(),
    };
  }

  private async searchProperties(
    orgId: string,
    pattern: string,
    limit: number,
    propIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      propIds === 'all'
        ? ''
        : `AND id = ANY($${params.push(propIds)}::varchar[])`;
    const res = await this.db.tenantQuery<{
      id: string;
      name: string;
      city: string;
      address_line1: string;
    }>(
      orgId,
      `SELECT id, name, city, address_line1
       FROM public.properties
       WHERE organization_id = $1
         AND (name ILIKE $2 ESCAPE '\\' OR city ILIKE $2 ESCAPE '\\' OR address_line1 ILIKE $2 ESCAPE '\\')
         ${scopeSql}
       ORDER BY name ASC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'property',
      title: r.name,
      subtitle: [r.address_line1, r.city].filter(Boolean).join(', ') || null,
      href: `/properties/${encodeURIComponent(r.id)}`,
    }));
  }

  private async searchBuildings(
    orgId: string,
    pattern: string,
    limit: number,
    propIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      propIds === 'all'
        ? ''
        : `AND b.property_id = ANY($${params.push(propIds)}::varchar[])`;
    const res = await this.db.tenantQuery<{
      id: string;
      name: string;
      property_id: string;
      property_name: string;
    }>(
      orgId,
      `SELECT b.id, b.name, b.property_id, p.name AS property_name
       FROM public.buildings b
       JOIN public.properties p ON p.id = b.property_id
       WHERE b.organization_id = $1
         AND b.name ILIKE $2 ESCAPE '\\'
         ${scopeSql}
       ORDER BY b.name ASC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'building',
      title: r.name,
      subtitle: r.property_name,
      href: `/properties/${encodeURIComponent(r.property_id)}`,
    }));
  }

  private async searchSpaces(
    orgId: string,
    pattern: string,
    limit: number,
    propIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      propIds === 'all'
        ? ''
        : `AND b.property_id = ANY($${params.push(propIds)}::varchar[])`;
    const res = await this.db.tenantQuery<{
      id: string;
      identifier: string;
      display_name: string;
      property_id: string;
      building_name: string;
    }>(
      orgId,
      `SELECT s.id, s.identifier, s.display_name, b.property_id, b.name AS building_name
       FROM public.spaces s
       JOIN public.floors f ON f.id = s.floor_id
       JOIN public.buildings b ON b.id = f.building_id
       WHERE s.organization_id = $1
         AND (s.identifier ILIKE $2 ESCAPE '\\' OR s.display_name ILIKE $2 ESCAPE '\\')
         ${scopeSql}
       ORDER BY s.identifier ASC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'space',
      title: r.display_name || r.identifier,
      subtitle: [r.identifier, r.building_name].filter(Boolean).join(' · '),
      href: `/properties/${encodeURIComponent(r.property_id)}`,
    }));
  }

  private async searchTenants(
    orgId: string,
    pattern: string,
    limit: number,
    propIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      propIds === 'all'
        ? ''
        : `AND EXISTS (
             SELECT 1
             FROM public.leases l
             JOIN public.lease_spaces ls ON ls.lease_id = l.id
             JOIN public.spaces s ON s.id = ls.space_id
             JOIN public.floors f ON f.id = s.floor_id
             JOIN public.buildings b ON b.id = f.building_id
             WHERE l.organization_id = t.organization_id
               AND l.tenant_id = t.id
               AND b.property_id = ANY($${params.push(propIds)}::varchar[])
           )`;
    const res = await this.db.tenantQuery<{
      id: string;
      name: string;
      phone: string | null;
      email: string | null;
    }>(
      orgId,
      `SELECT t.id, t.name, t.phone, t.email
       FROM public.tenants t
       WHERE t.organization_id = $1
         AND (
           t.name ILIKE $2 ESCAPE '\\'
           OR COALESCE(t.phone, '') ILIKE $2 ESCAPE '\\'
           OR COALESCE(t.email, '') ILIKE $2 ESCAPE '\\'
         )
         ${scopeSql}
       ORDER BY t.name ASC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'tenant',
      title: r.name,
      subtitle: [r.phone, r.email].filter(Boolean).join(' · ') || null,
      href: `/tenants`,
    }));
  }

  private async searchLeases(
    orgId: string,
    pattern: string,
    limit: number,
    propIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      propIds === 'all'
        ? ''
        : `AND EXISTS (
             SELECT 1
             FROM public.lease_spaces ls
             JOIN public.spaces s ON s.id = ls.space_id
             JOIN public.floors f ON f.id = s.floor_id
             JOIN public.buildings b ON b.id = f.building_id
             WHERE ls.lease_id = l.id
               AND b.property_id = ANY($${params.push(propIds)}::varchar[])
           )`;
    const res = await this.db.tenantQuery<{
      id: string;
      lease_number: string;
      tenant_name: string;
      status: string;
    }>(
      orgId,
      `SELECT l.id, l.lease_number, t.name AS tenant_name, l.status
       FROM public.leases l
       JOIN public.tenants t ON t.id = l.tenant_id
       WHERE l.organization_id = $1
         AND (
           l.lease_number ILIKE $2 ESCAPE '\\'
           OR t.name ILIKE $2 ESCAPE '\\'
         )
         ${scopeSql}
       ORDER BY l.created_at DESC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'lease',
      title: r.lease_number,
      subtitle: `${r.tenant_name} · ${r.status}`,
      href: `/leases`,
    }));
  }

  private async searchBusinesses(
    orgId: string,
    pattern: string,
    limit: number,
    bizIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      bizIds === 'all'
        ? ''
        : `AND id = ANY($${params.push(bizIds)}::varchar[])`;
    const res = await this.db.tenantQuery<{
      id: string;
      name: string;
      business_type: string;
      contact_phone: string | null;
    }>(
      orgId,
      `SELECT id, name, business_type, contact_phone
       FROM public.businesses
       WHERE organization_id = $1
         AND (
           name ILIKE $2 ESCAPE '\\'
           OR COALESCE(contact_name, '') ILIKE $2 ESCAPE '\\'
           OR COALESCE(contact_phone, '') ILIKE $2 ESCAPE '\\'
         )
         ${scopeSql}
       ORDER BY name ASC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'business',
      title: r.name,
      subtitle: [r.business_type, r.contact_phone].filter(Boolean).join(' · '),
      href: `/pos/${encodeURIComponent(r.id)}`,
    }));
  }

  private async searchProducts(
    orgId: string,
    pattern: string,
    limit: number,
    bizIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      bizIds === 'all'
        ? ''
        : `AND p.business_id = ANY($${params.push(bizIds)}::varchar[])`;
    const res = await this.db.tenantQuery<{
      id: string;
      business_id: string;
      name: string;
      sku: string;
      barcode: string | null;
      business_name: string;
    }>(
      orgId,
      `SELECT p.id, p.business_id, p.name, p.sku, p.barcode, b.name AS business_name
       FROM public.products p
       JOIN public.businesses b ON b.id = p.business_id
       WHERE p.organization_id = $1
         AND p.is_active = TRUE
         AND (
           p.name ILIKE $2 ESCAPE '\\'
           OR p.sku ILIKE $2 ESCAPE '\\'
           OR COALESCE(p.barcode, '') ILIKE $2 ESCAPE '\\'
         )
         ${scopeSql}
       ORDER BY p.name ASC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'product',
      title: r.name,
      subtitle: [r.sku, r.barcode, r.business_name].filter(Boolean).join(' · '),
      href: `/pos/${encodeURIComponent(r.business_id)}?tab=inventory`,
    }));
  }

  private async searchOrders(
    orgId: string,
    pattern: string,
    limit: number,
    bizIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      bizIds === 'all'
        ? ''
        : `AND so.business_id = ANY($${params.push(bizIds)}::varchar[])`;
    const res = await this.db.tenantQuery<{
      id: string;
      business_id: string;
      order_number: string;
      invoice_number: string | null;
      status: string;
      business_name: string;
    }>(
      orgId,
      `SELECT so.id, so.business_id, so.order_number, so.invoice_number, so.status, b.name AS business_name
       FROM public.sales_orders so
       JOIN public.businesses b ON b.id = so.business_id
       WHERE so.organization_id = $1
         AND (
           so.order_number ILIKE $2 ESCAPE '\\'
           OR COALESCE(so.invoice_number, '') ILIKE $2 ESCAPE '\\'
         )
         ${scopeSql}
       ORDER BY so.created_at DESC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'order',
      title: r.invoice_number || r.order_number,
      subtitle: [r.business_name, r.status].filter(Boolean).join(' · '),
      href: `/pos/${encodeURIComponent(r.business_id)}?tab=orders`,
    }));
  }

  private async searchLodgeGuests(
    orgId: string,
    pattern: string,
    limit: number,
  ): Promise<SearchResultItem[]> {
    const res = await this.db.tenantQuery<{
      id: string;
      name: string;
      phone: string | null;
      email: string | null;
    }>(
      orgId,
      `SELECT id, name, phone, email
       FROM public.lodge_guests
       WHERE organization_id = $1
         AND (
           name ILIKE $2 ESCAPE '\\'
           OR COALESCE(phone, '') ILIKE $2 ESCAPE '\\'
           OR COALESCE(email, '') ILIKE $2 ESCAPE '\\'
         )
       ORDER BY name ASC
       LIMIT $3;`,
      [orgId, pattern, limit],
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'lodge_guest',
      title: r.name,
      subtitle: [r.phone, r.email].filter(Boolean).join(' · ') || null,
      href: `/lodge`,
    }));
  }

  private async searchLodgeReservations(
    orgId: string,
    pattern: string,
    limit: number,
  ): Promise<SearchResultItem[]> {
    const res = await this.db.tenantQuery<{
      id: string;
      reservation_number: string;
      guest_name: string;
      status: string;
    }>(
      orgId,
      `SELECT lr.id, lr.reservation_number, lg.name AS guest_name, lr.status
       FROM public.lodge_reservations lr
       JOIN public.lodge_guests lg ON lg.id = lr.guest_id
       WHERE lr.organization_id = $1
         AND (
           lr.reservation_number ILIKE $2 ESCAPE '\\'
           OR lg.name ILIKE $2 ESCAPE '\\'
         )
       ORDER BY lr.created_at DESC
       LIMIT $3;`,
      [orgId, pattern, limit],
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'lodge_reservation',
      title: r.reservation_number,
      subtitle: `${r.guest_name} · ${r.status}`,
      href: `/lodge`,
    }));
  }

  private async searchDormResidents(
    orgId: string,
    pattern: string,
    limit: number,
  ): Promise<SearchResultItem[]> {
    const res = await this.db.tenantQuery<{
      id: string;
      name: string;
      phone: string | null;
      email: string | null;
    }>(
      orgId,
      `SELECT id, name, phone, email
       FROM public.dorm_residents
       WHERE organization_id = $1
         AND (
           name ILIKE $2 ESCAPE '\\'
           OR COALESCE(phone, '') ILIKE $2 ESCAPE '\\'
           OR COALESCE(email, '') ILIKE $2 ESCAPE '\\'
         )
       ORDER BY name ASC
       LIMIT $3;`,
      [orgId, pattern, limit],
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'dorm_resident',
      title: r.name,
      subtitle: [r.phone, r.email].filter(Boolean).join(' · ') || null,
      href: `/dormitory`,
    }));
  }

  private async searchMaintenanceTickets(
    orgId: string,
    pattern: string,
    limit: number,
    propIds: 'all' | string[],
  ): Promise<SearchResultItem[]> {
    const params: unknown[] = [orgId, pattern, limit];
    const scopeSql =
      propIds === 'all'
        ? ''
        : `AND property_id = ANY($${params.push(propIds)}::varchar[])`;
    const res = await this.db.tenantQuery<{
      id: string;
      ticket_number: string;
      title: string;
      status: string;
      priority: string;
    }>(
      orgId,
      `SELECT id, ticket_number, title, status, priority
       FROM public.maintenance_tickets
       WHERE organization_id = $1
         AND (
           ticket_number ILIKE $2 ESCAPE '\\'
           OR title ILIKE $2 ESCAPE '\\'
           OR COALESCE(vendor_name, '') ILIKE $2 ESCAPE '\\'
         )
         ${scopeSql}
       ORDER BY created_at DESC
       LIMIT $3;`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      category: 'maintenance_ticket',
      title: `${r.ticket_number} · ${r.title}`,
      subtitle: `${r.priority} · ${r.status}`,
      href: `/maintenance`,
    }));
  }
}
