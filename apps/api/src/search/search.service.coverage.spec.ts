import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import { SearchService } from './search.service.js';

function setup(rowsFor: (sql: string) => unknown[] = () => []) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows: rowsFor(sql) };
    },
  );
  const service = new SearchService({
    tenantQuery,
  } as unknown as DatabaseService);
  return { service, calls, tenantQuery };
}

const scopedUser: AuthenticatedUser = {
  userId: 'u-1',
  organizationId: 'org-1',
  email: 'staff@example.com',
  fullName: 'Staff',
  role: 'staff',
  memberRole: 'staff',
  enabledModules: [
    'properties',
    'tenancy',
    'businesses',
    'pos',
    'lodge',
    'dormitory',
  ],
  scopes: [
    {
      id: 's-prop',
      module: 'properties',
      scopeType: 'property',
      scopeId: 'prop-1',
      accessLevel: 'read',
    },
    {
      id: 's-ten',
      module: 'tenancy',
      scopeType: 'property',
      scopeId: 'prop-2',
      accessLevel: 'read',
    },
    {
      id: 's-biz',
      module: 'businesses',
      scopeType: 'business',
      scopeId: 'biz-1',
      accessLevel: 'read',
    },
    {
      id: 's-pos',
      module: 'pos',
      scopeType: 'business',
      scopeId: 'biz-2',
      accessLevel: 'read',
    },
    {
      id: 's-lodge',
      module: 'lodge',
      scopeType: 'property',
      scopeId: 'prop-3',
      accessLevel: 'read',
    },
    {
      id: 's-dorm',
      module: 'dormitory',
      scopeType: 'property',
      scopeId: 'prop-4',
      accessLevel: 'read',
    },
  ],
};

const emptyScopedUser: AuthenticatedUser = {
  userId: 'u-2',
  organizationId: 'org-1',
  email: null,
  fullName: null,
  role: 'staff',
  memberRole: 'staff',
  enabledModules: [
    'properties',
    'tenancy',
    'businesses',
    'pos',
    'lodge',
    'dormitory',
  ],
  scopes: [],
};

const orgScopeUser: AuthenticatedUser = {
  userId: 'u-3',
  organizationId: 'org-1',
  email: null,
  fullName: null,
  role: 'staff',
  memberRole: 'staff',
  enabledModules: ['businesses', 'pos'],
  scopes: [
    {
      id: 's-biz-org',
      module: 'businesses',
      scopeType: 'organization',
      scopeId: 'org-1',
      accessLevel: 'read',
    },
    {
      id: 's-pos-org',
      module: 'pos',
      scopeType: 'organization',
      scopeId: 'org-1',
      accessLevel: 'read',
    },
  ],
};

describe('SearchService category mapping', () => {
  it('maps every category row into search result items', async () => {
    const { service } = setup((sql) => {
      if (sql.includes('FROM public.properties'))
        return [
          {
            id: 'prop-1',
            name: 'Lake View',
            city: 'Pune',
            address_line1: '12 Main',
          },
          { id: 'prop-2', name: 'Hill', city: null, address_line1: null },
        ];
      if (sql.includes('FROM public.buildings'))
        return [
          {
            id: 'bld-1',
            name: 'Tower A',
            property_id: 'prop-1',
            property_name: 'Lake View',
          },
        ];
      if (sql.includes('FROM public.spaces'))
        return [
          {
            id: 'space-1',
            identifier: 'A-101',
            display_name: 'Flat A-101',
            property_id: 'prop-1',
            building_name: 'Tower A',
          },
          {
            id: 'space-2',
            identifier: 'A-102',
            display_name: null,
            property_id: 'prop-1',
            building_name: null,
          },
        ];
      if (sql.includes('FROM public.tenants'))
        return [
          { id: 't-1', name: 'Asha', phone: '999', email: 'a@b.c' },
          { id: 't-2', name: 'Ravi', phone: null, email: null },
        ];
      if (sql.includes('FROM public.leases'))
        return [
          {
            id: 'l-1',
            lease_number: 'L-1',
            tenant_name: 'Asha',
            status: 'active',
          },
        ];
      if (sql.includes('FROM public.businesses'))
        return [
          {
            id: 'biz-1',
            name: 'Cafe',
            business_type: 'cafe',
            contact_phone: '123',
          },
          {
            id: 'biz-2',
            name: 'Shop',
            business_type: 'retail',
            contact_phone: null,
          },
        ];
      if (sql.includes('FROM public.products'))
        return [
          {
            id: 'p-1',
            business_id: 'biz-1',
            name: 'Tea',
            sku: 'TEA-1',
            barcode: null,
            business_name: 'Cafe',
          },
        ];
      if (sql.includes('FROM public.sales_orders'))
        return [
          {
            id: 'o-1',
            business_id: 'biz-1',
            order_number: 'ORD-1',
            invoice_number: 'INV-1',
            status: 'COMPLETED',
            business_name: 'Cafe',
          },
          {
            id: 'o-2',
            business_id: 'biz-1',
            order_number: 'ORD-2',
            invoice_number: null,
            status: 'VOID',
            business_name: 'Cafe',
          },
        ];
      if (sql.includes('FROM public.lodge_guests'))
        return [
          { id: 'g-1', name: 'Guest', phone: '1', email: 'g@x.y' },
          { id: 'g-2', name: 'Guest 2', phone: null, email: null },
        ];
      if (sql.includes('FROM public.lodge_reservations'))
        return [
          {
            id: 'r-1',
            reservation_number: 'R-1',
            guest_name: 'Guest',
            status: 'checked_in',
          },
        ];
      if (sql.includes('FROM public.dorm_residents'))
        return [
          { id: 'd-1', name: 'Res', phone: '2', email: 'r@x.y' },
          { id: 'd-2', name: 'Res 2', phone: null, email: null },
        ];
      if (sql.includes('FROM public.maintenance_tickets'))
        return [
          {
            id: 'm-1',
            ticket_number: 'MNT-1',
            title: 'Leak',
            status: 'open',
            priority: 'high',
          },
        ];
      return [];
    });

    const res = await service.search('org-1', undefined, '  tea  ', 5);
    expect(res.query).toBe('tea');
    const byId = new Map(res.results.map((r) => [r.id, r]));

    expect(byId.get('prop-1')).toMatchObject({
      title: 'Lake View',
      subtitle: '12 Main, Pune',
      href: '/properties/prop-1',
    });
    expect(byId.get('bld-1')).toMatchObject({
      title: 'Tower A',
      subtitle: 'Lake View',
      href: '/properties/prop-1',
    });
    expect(byId.get('space-1')).toMatchObject({
      title: 'Flat A-101',
      subtitle: 'A-101 · Tower A',
    });
    expect(byId.get('t-1')).toMatchObject({
      title: 'Asha',
      subtitle: '999 · a@b.c',
      href: '/tenants',
    });
    expect(byId.get('l-1')).toMatchObject({
      title: 'L-1',
      subtitle: 'Asha · active',
      href: '/leases',
    });
    expect(byId.get('biz-1')).toMatchObject({
      title: 'Cafe',
      subtitle: 'cafe · 123',
      href: '/pos/biz-1',
    });
    expect(byId.get('p-1')).toMatchObject({
      title: 'Tea',
      subtitle: 'TEA-1 · Cafe',
      href: '/pos/biz-1?tab=inventory',
    });
    expect(byId.get('o-1')).toMatchObject({
      title: 'INV-1',
      subtitle: 'Cafe · COMPLETED',
      href: '/pos/biz-1?tab=orders',
    });
    expect(byId.get('g-1')).toMatchObject({
      title: 'Guest',
      subtitle: '1 · g@x.y',
    });
    expect(byId.get('r-1')).toMatchObject({
      title: 'R-1',
      subtitle: 'Guest · checked_in',
    });
    expect(byId.get('d-1')).toMatchObject({
      title: 'Res',
      subtitle: '2 · r@x.y',
    });
    expect(byId.get('m-1')).toMatchObject({
      title: 'MNT-1 · Leak',
      subtitle: 'high · open',
      href: '/maintenance',
    });

    // Fallback subtitles when optional fields are absent
    expect(res.results.find((r) => r.id === 'prop-2')?.subtitle).toBeNull();
    expect(res.results.find((r) => r.id === 'space-2')?.title).toBe('A-102');
    expect(res.results.find((r) => r.id === 'space-2')?.subtitle).toBe('A-102');
    expect(res.results.find((r) => r.id === 't-2')?.subtitle).toBeNull();
    expect(res.results.find((r) => r.id === 'biz-2')?.subtitle).toBe('retail');
    expect(res.results.find((r) => r.id === 'o-2')?.title).toBe('ORD-2');
    expect(res.results.find((r) => r.id === 'g-2')?.subtitle).toBeNull();
    expect(res.results.find((r) => r.id === 'd-2')?.subtitle).toBeNull();
  });

  it('clamps per-category limits and truncates long queries', async () => {
    const { service, calls } = setup();

    const first = calls.length;
    const clamped = await service.search(
      'org-1',
      undefined,
      'x'.repeat(150),
      0,
    );
    expect(calls[first].params[2]).toBe(5);
    expect(clamped.query).toHaveLength(100);

    const second = calls.length;
    await service.search('org-1', undefined, 'ab', 99);
    expect(calls[second].params[2]).toBe(10);

    const third = calls.length;
    await service.search('org-1', undefined, 'abcdefghij', 3);
    expect(calls[third].params[2]).toBe(3);
  });
});

describe('SearchService scope filtering', () => {
  it('applies array scope filters for every module for scoped users', async () => {
    const { service, calls } = setup();
    await service.search('org-1', scopedUser, 'abc', 5);

    const sqlFor = (table: string) =>
      calls.find((c) => c.sql.includes(`FROM public.${table}`));

    expect(sqlFor('properties')?.sql).toContain('ANY($4::varchar[])');
    expect(sqlFor('properties')?.params[3]).toEqual(['prop-1']);
    expect(sqlFor('buildings')?.params[3]).toEqual(['prop-1']);
    expect(sqlFor('spaces')?.params[3]).toEqual(['prop-1']);
    expect(sqlFor('maintenance_tickets')?.params[3]).toEqual(['prop-1']);
    expect(sqlFor('tenants')?.params[3]).toEqual(['prop-2']);
    expect(sqlFor('leases')?.params[3]).toEqual(['prop-2']);
    expect(sqlFor('businesses')?.params[3]).toEqual(['biz-1', 'biz-2']);
    expect(sqlFor('products')?.params[3]).toEqual(['biz-2']);
    expect(sqlFor('sales_orders')?.params[3]).toEqual(['biz-2']);
    // Lodge and dormitory scopes are not org-wide, so their searches must be skipped.
    expect(sqlFor('lodge_guests')).toBeUndefined();
    expect(sqlFor('lodge_reservations')).toBeUndefined();
    expect(sqlFor('dorm_residents')).toBeUndefined();
  });

  it('skips all module searches when the member has no matching scopes', async () => {
    const { service, tenantQuery } = setup();
    const res = await service.search('org-1', emptyScopedUser, 'abc', 5);
    expect(res).toEqual({ query: 'abc', results: [] });
    expect(tenantQuery).not.toHaveBeenCalled();
  });

  it('uses org-wide business scope when any business-facing source is org-wide', async () => {
    const { service, calls } = setup();
    await service.search('org-1', orgScopeUser, 'abc', 5);
    const bizCall = calls.find((c) => c.sql.includes('FROM public.businesses'));
    expect(bizCall?.sql).not.toContain('ANY(');
    const productCall = calls.find((c) =>
      c.sql.includes('FROM public.products'),
    );
    expect(productCall?.sql).not.toContain('ANY(');
  });

  it('runs lodge and dorm searches only for org-wide read scopes', async () => {
    const { service, calls } = setup();
    const user: AuthenticatedUser = {
      ...emptyScopedUser,
      scopes: [
        {
          id: 's-lodge',
          module: 'lodge',
          scopeType: 'organization',
          scopeId: 'org-1',
          accessLevel: 'read',
        },
        {
          id: 's-dorm',
          module: 'dormitory',
          scopeType: 'organization',
          scopeId: 'org-1',
          accessLevel: 'read',
        },
      ],
    };
    await service.search('org-1', user, 'abc', 5);
    expect(calls.some((c) => c.sql.includes('FROM public.lodge_guests'))).toBe(
      true,
    );
    expect(
      calls.some((c) => c.sql.includes('FROM public.lodge_reservations')),
    ).toBe(true);
    expect(
      calls.some((c) => c.sql.includes('FROM public.dorm_residents')),
    ).toBe(true);
  });
});
