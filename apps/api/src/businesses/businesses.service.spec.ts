import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { makeCacheHarness } from '../../test/support/cache-test-doubles.js';
import {
  assertCanManageBusinesses,
  assertCanReadBusinesses,
} from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { CacheService } from '../cache/cache.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { BusinessesService } from './businesses.service.js';

function setup(cache?: CacheService) {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [] as Record<string, unknown>[] };
    }),
  };
  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] as Record<string, unknown>[] };
      },
    ),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const recordMilestone = vi.fn().mockResolvedValue(undefined);
  const funnel = {
    recordMilestone,
  } as unknown as FunnelService;
  const service = new BusinessesService(db as never, funnel, cache);
  return { service, db, client, queries, funnel, recordMilestone };
}

describe('BusinessesService space assignment & lease coexistence', () => {
  it('allows assigning a business to an already leased commercial space, while blocking lodge rooms', async () => {
    const { service, db } = setup();
    vi.spyOn(service, 'getBusinessById').mockResolvedValue({
      id: 'biz-1',
      organizationId: 'org-1',
      name: 'Co-owned Cafe',
      businessType: 'food_beverage',
      status: 'active',
      assignedSpaces: [],
      createdAt: '',
      updatedAt: '',
    });

    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes("sp.space_type IN ('accommodation'")) {
        return { rows: [] };
      }
      if (sql.includes('FROM spaces')) {
        return {
          rows: [
            {
              id: 'spc-1',
              identifier: 'Shop G-01',
              status: 'occupied',
              space_type: 'commercial_food',
            },
          ],
        };
      }
      if (sql.includes('FROM business_space_assignments')) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    await expect(
      service.assignSpace('org-1', 'biz-1', {
        spaceId: 'spc-1',
        startDate: '2026-12-01',
        assignmentType: 'internal_operation',
      }),
    ).resolves.toMatchObject({ id: 'biz-1' });

    // Legacy lodge space is blocked as accommodation
    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes("sp.space_type IN ('accommodation'")) {
        return { rows: [{ '?column?': 1 }] };
      }
      if (sql.includes('FROM spaces')) {
        return {
          rows: [
            {
              id: 'spc-room',
              identifier: 'Room 102',
              status: 'occupied',
              space_type: 'lodge_room',
            },
          ],
        };
      }
      if (sql.includes('FROM business_space_assignments')) {
        return { rows: [] };
      }
      if (sql.includes('FROM lease_spaces')) {
        return { rows: [{ id: 'lsp-1' }] };
      }
      return { rows: [] };
    });

    await expect(
      service.assignSpace('org-1', 'biz-1', {
        spaceId: 'spc-room',
        startDate: '2026-12-01',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('keeps space occupied on terminateAssignment when an active lease remains', async () => {
    const { service, db, client, queries } = setup();
    vi.spyOn(service, 'getBusinessById').mockResolvedValue({
      id: 'biz-1',
      organizationId: 'org-1',
      name: 'Co-owned Cafe',
      businessType: 'food_beverage',
      status: 'active',
      assignedSpaces: [],
      createdAt: '',
      updatedAt: '',
    });

    db.tenantQuery.mockResolvedValue({ rows: [{ space_id: 'spc-1' }] });
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (
        sql.includes('FROM business_space_assignments') &&
        sql.includes('UNION ALL')
      ) {
        return { rows: [{ '?column?': 1 }] }; // active lease still exists
      }
      return { rows: [] };
    });

    await service.terminateAssignment('org-1', 'biz-1', 'bsa-1');
    const releasedToAvailable = queries.find((q) =>
      q.sql.includes("SET status = 'available'"),
    );
    expect(releasedToAvailable).toBeUndefined();
  });

  it('paginates businesses with filters and returns summary totals', async () => {
    const { service, db, queries } = setup();
    db.tenantQuery
      .mockImplementationOnce(
        async (_orgId: string, sql: string, params?: unknown[]) => {
          queries.push({ sql, params });
          return { rows: [{ total: 28 }] };
        },
      )
      .mockImplementationOnce(
        async (_orgId: string, sql: string, params?: unknown[]) => {
          queries.push({ sql, params });
          return {
            rows: [
              {
                id: 'biz-2',
                organizationId: 'org-1',
                name: 'Corner Mart',
                businessType: 'retail_fmcg',
                status: 'active',
                assignedSpaces: [],
                createdAt: '2026-12-01T00:00:00Z',
                updatedAt: '2026-12-01T00:00:00Z',
              },
            ],
          };
        },
      );

    const pageRes = await service.getBusinessesPaginated('org-1', {
      page: 2,
      limit: 25,
      businessType: 'retail_fmcg',
      status: 'active',
      search: 'Corner',
    });

    expect(pageRes.total).toBe(28);
    expect(pageRes.totalPages).toBe(2);
    expect(pageRes.page).toBe(2);
    expect(pageRes.items).toHaveLength(1);
    expect(queries[1].params).toEqual([
      'org-1',
      'active',
      'retail_fmcg',
      '%Corner%',
      25,
      25,
    ]);
  });

  it('returns inactive businesses so they remain editable', async () => {
    const { service, db, queries } = setup();
    db.tenantQuery.mockImplementation(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: [
            {
              id: 'biz-1',
              organizationId: 'org-1',
              name: 'Future Cafe',
              businessType: 'food_beverage',
              status: 'inactive',
              assignedSpaces: [],
              createdAt: '',
              updatedAt: '',
            },
          ],
        };
      },
    );

    const business = await service.getBusinessById('org-1', 'biz-1');

    expect(business.status).toBe('inactive');
    expect(queries[0].sql).not.toContain("b.status != 'inactive'");
  });

  it('reports the updated business after changing its status to inactive', async () => {
    const { service, db } = setup();
    db.tenantQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'biz-1',
            organizationId: 'org-1',
            name: 'Future Cafe',
            businessType: 'food_beverage',
            status: 'active',
            assignedSpaces: [],
            createdAt: '',
            updatedAt: '',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'biz-1',
            organizationId: 'org-1',
            name: 'Future Cafe',
            businessType: 'food_beverage',
            status: 'inactive',
            assignedSpaces: [],
            createdAt: '',
            updatedAt: '',
          },
        ],
      });

    await expect(
      service.updateBusiness('org-1', 'biz-1', { status: 'inactive' }),
    ).resolves.toMatchObject({ id: 'biz-1', status: 'inactive' });
  });

  it('rejects assigning a space to an inactive business', async () => {
    const { service } = setup();
    vi.spyOn(service, 'getBusinessById').mockResolvedValue({
      id: 'biz-1',
      organizationId: 'org-1',
      name: 'Future Cafe',
      businessType: 'food_beverage',
      status: 'inactive',
      assignedSpaces: [],
      createdAt: '',
      updatedAt: '',
    });

    await expect(
      service.assignSpace('org-1', 'biz-1', {
        spaceId: 'spc-1',
        startDate: '2026-12-01',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('creates a standalone business with self-contained GSTIN, address, and state with zero properties', async () => {
    const { service, db, recordMilestone } = setup();
    db.tenantQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({
      rows: [
        {
          id: 'biz-new',
          organizationId: 'org-1',
          name: 'Corner Mart',
          businessType: 'retail_fmcg',
          gstin: '29AABCU9603R1ZJ',
          address: '100 Feet Road, Indiranagar, Bengaluru 560038',
          stateName: 'Karnataka',
          status: 'active',
          assignedSpaces: [],
          createdAt: '',
          updatedAt: '',
        },
      ],
    });

    const created = await service.createBusiness('org-1', {
      name: 'Corner Mart',
      businessType: 'retail_fmcg',
      gstin: '29aabcu9603r1zj',
      address: ' 100 Feet Road, Indiranagar, Bengaluru 560038 ',
      stateName: ' Karnataka ',
    });

    expect(created.gstin).toBe('29AABCU9603R1ZJ');
    expect(created.assignedSpaces).toEqual([]);
    const insertCall = db.tenantQuery.mock.calls.find(([, sql]) =>
      sql.startsWith('INSERT INTO businesses'),
    );
    expect(insertCall?.[2]?.[6]).toBe('29AABCU9603R1ZJ');
    expect(insertCall?.[2]?.[7]).toBe(
      '100 Feet Road, Indiranagar, Bengaluru 560038',
    );
    expect(insertCall?.[2]?.[8]).toBe('Karnataka');
    expect(recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'first_business_created',
      expect.any(Object),
    );
  });

  it('allows pos-only owners and pos:manage staff to manage standalone businesses while blocking cashiers', () => {
    const posOwner: AuthenticatedUser = {
      userId: 'u-1',
      email: 'owner@shop.in',
      organizationId: 'org-1',
      memberRole: 'owner',
      enabledModules: ['pos'],
      scopes: [],
    };
    expect(() => assertCanManageBusinesses(posOwner)).not.toThrow();
    expect(() =>
      assertCanManageBusinesses(posOwner, { businessId: 'biz-1' }),
    ).not.toThrow();

    const posManager: AuthenticatedUser = {
      userId: 'u-2',
      email: 'mgr@shop.in',
      organizationId: 'org-1',
      memberRole: 'staff',
      enabledModules: ['pos'],
      scopes: [
        {
          scopeType: 'business',
          scopeId: 'biz-1',
          module: 'pos',
          accessLevel: 'manage',
        },
      ],
    };
    expect(() =>
      assertCanManageBusinesses(posManager, { businessId: 'biz-1' }),
    ).not.toThrow();
    expect(() => assertCanManageBusinesses(posManager)).toThrow(
      ForbiddenException,
    );

    const posCashier: AuthenticatedUser = {
      userId: 'u-3',
      email: 'cashier@shop.in',
      organizationId: 'org-1',
      memberRole: 'staff',
      enabledModules: ['pos'],
      scopes: [
        {
          scopeType: 'organization',
          scopeId: null,
          module: 'pos',
          accessLevel: 'operate',
        },
      ],
    };
    expect(() =>
      assertCanManageBusinesses(posCashier, { businessId: 'biz-1' }),
    ).toThrow(ForbiddenException);
  });

  it('denies finance-only managers business management but allows reads', () => {
    const financeManager: AuthenticatedUser = {
      userId: 'u-4',
      email: 'fin@shop.in',
      organizationId: 'org-1',
      memberRole: 'staff',
      enabledModules: ['finance'],
      scopes: [
        {
          id: 'scope-fin-1',
          module: 'finance',
          scopeType: 'organization',
          scopeId: null,
          accessLevel: 'manage',
        },
      ],
    };

    expect(() => assertCanReadBusinesses(financeManager)).not.toThrow();
    expect(() => assertCanManageBusinesses(financeManager)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      assertCanManageBusinesses(financeManager, { businessId: 'biz-1' }),
    ).toThrow(ForbiddenException);
  });

  it('allows hotel owners and hotel:manage staff to manage hotel businesses', () => {
    const hotelOwner: AuthenticatedUser = {
      userId: 'u-5',
      email: 'owner@hotel.in',
      organizationId: 'org-1',
      memberRole: 'owner',
      enabledModules: ['hotel', 'finance'],
      scopes: [],
    };
    expect(() => assertCanReadBusinesses(hotelOwner)).not.toThrow();
    expect(() => assertCanManageBusinesses(hotelOwner)).not.toThrow();
    expect(() =>
      assertCanManageBusinesses(hotelOwner, { businessId: 'biz-hotel' }),
    ).not.toThrow();

    const hotelManager: AuthenticatedUser = {
      userId: 'u-6',
      email: 'manager@hotel.in',
      organizationId: 'org-1',
      memberRole: 'staff',
      enabledModules: ['hotel', 'finance'],
      scopes: [
        {
          id: 'scope-hotel-1',
          module: 'hotel',
          scopeType: 'business',
          scopeId: 'biz-hotel',
          accessLevel: 'manage',
        },
      ],
    };
    expect(() =>
      assertCanManageBusinesses(hotelManager, { businessId: 'biz-hotel' }),
    ).not.toThrow();
    expect(() =>
      assertCanManageBusinesses(hotelManager, { businessId: 'biz-other' }),
    ).toThrow(ForbiddenException);
    expect(() => assertCanManageBusinesses(hotelManager)).toThrow(
      ForbiddenException,
    );

    const hotelFrontDesk: AuthenticatedUser = {
      userId: 'u-7',
      email: 'desk@hotel.in',
      organizationId: 'org-1',
      memberRole: 'staff',
      enabledModules: ['hotel', 'finance'],
      scopes: [
        {
          id: 'scope-hotel-2',
          module: 'hotel',
          scopeType: 'business',
          scopeId: 'biz-hotel',
          accessLevel: 'operate',
        },
      ],
    };
    expect(() =>
      assertCanManageBusinesses(hotelFrontDesk, { businessId: 'biz-hotel' }),
    ).toThrow(ForbiddenException);
  });
});

describe('BusinessesService caching', () => {
  it('caches list reads per organization and reloads after invalidation', async () => {
    const { cache } = makeCacheHarness();
    const { service, db } = setup(cache);
    db.tenantQuery.mockResolvedValue({ rows: [] });

    await service.getAllBusinesses('org-1');
    await service.getAllBusinesses('org-1');
    expect(db.tenantQuery).toHaveBeenCalledTimes(1);

    await cache.invalidateOrg('org-1');
    await service.getAllBusinesses('org-1');
    expect(db.tenantQuery).toHaveBeenCalledTimes(2);
  });

  it('keeps paginated entries separate per scope and filter', async () => {
    const { cache } = makeCacheHarness();
    const { service, db } = setup(cache);
    db.tenantQuery.mockResolvedValue({ rows: [] });

    const filters = { page: 1, limit: 25 };
    await service.getBusinessesPaginated('org-1', {
      ...filters,
      allowedBusinessIds: ['biz-1'],
    });
    await service.getBusinessesPaginated('org-1', {
      ...filters,
      allowedBusinessIds: ['biz-1'],
    });
    await service.getBusinessesPaginated('org-1', {
      ...filters,
      allowedBusinessIds: ['biz-2'],
    });
    await service.getBusinessesPaginated('org-1', {
      ...filters,
      allowedBusinessIds: ['biz-2'],
      search: 'cafe',
    });

    expect(db.tenantQuery).toHaveBeenCalledTimes(6);
    await service.getBusinessesPaginated('org-1', {
      ...filters,
      allowedBusinessIds: ['biz-2'],
    });
    expect(db.tenantQuery).toHaveBeenCalledTimes(6);
  });
});
