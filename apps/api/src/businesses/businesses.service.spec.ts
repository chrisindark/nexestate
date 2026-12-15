import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { FunnelService } from '../funnel/funnel.service.js';
import { BusinessesService } from './businesses.service.js';

function setup() {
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
  const funnel = {
    recordMilestone: vi.fn().mockResolvedValue(undefined),
  } as unknown as FunnelService;
  const service = new BusinessesService(db as never, funnel);
  return { service, db, client, queries, funnel };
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
      if (sql.includes('FROM spaces')) {
        return {
          rows: [
            { id: 'spc-1', status: 'occupied', space_type: 'commercial_food' },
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

    // Lodge room with active lease is still blocked
    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM spaces')) {
        return {
          rows: [
            { id: 'spc-room', status: 'occupied', space_type: 'lodge_room' },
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
});
