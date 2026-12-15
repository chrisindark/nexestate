import { describe, expect, it, vi } from 'vitest';
import type { FunnelService } from '../funnel/funnel.service.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import { PropertiesService } from './properties.service.js';

function setup() {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] as Record<string, unknown>[] };
      },
    ),
  };
  const quotas = {
    lockQuotaSlot: vi.fn().mockResolvedValue(undefined),
    assertCanCreate: vi.fn().mockResolvedValue(undefined),
  } as unknown as QuotasService;
  const funnel = {
    recordMilestone: vi.fn().mockResolvedValue(undefined),
  } as unknown as FunnelService;
  const service = new PropertiesService(db as never, quotas, funnel);
  return { service, db, queries, funnel };
}

describe('PropertiesService pagination and summary', () => {
  it('paginates properties with clamped page/limit and sort options', async () => {
    const { service, db, queries } = setup();
    db.tenantQuery
      .mockImplementationOnce(
        async (_orgId: string, sql: string, params?: unknown[]) => {
          queries.push({ sql, params });
          return { rows: [{ total: 30 }] };
        },
      )
      .mockImplementationOnce(
        async (_orgId: string, sql: string, params?: unknown[]) => {
          queries.push({ sql, params });
          return {
            rows: [
              {
                id: 'prop-1',
                organizationId: 'org-1',
                name: 'Alpha Tower',
                addressLine1: 'MG Road',
                city: 'Bengaluru',
                state: 'Karnataka',
                pincode: '560001',
                status: 'active',
                buildingCount: 1,
                spaceCount: 10,
                occupiedSpaceCount: 7,
                createdAt: '2026-12-01T00:00:00Z',
                updatedAt: '2026-12-01T00:00:00Z',
              },
            ],
          };
        },
      );

    const result = await service.getPropertiesPaginated('org-1', {
      page: 5,
      limit: 25,
      search: 'Alpha',
      status: 'all',
      sortBy: 'occupancy-desc',
    });

    expect(result.total).toBe(30);
    expect(result.totalPages).toBe(2);
    expect(result.page).toBe(2);
    expect(result.limit).toBe(25);
    expect(result.items).toHaveLength(1);
    expect(queries[1].sql).toContain('LIMIT $3 OFFSET $4');
    expect(queries[1].params).toEqual(['org-1', '%Alpha%', 25, 25]);
  });

  it('returns empty summary and page when allowedPropertyIds is empty', async () => {
    const { service, db } = setup();

    const summary = await service.getPropertiesSummary('org-1', []);
    const pageRes = await service.getPropertiesPaginated('org-1', {
      page: 1,
      limit: 25,
      allowedPropertyIds: [],
    });

    expect(summary).toEqual({
      totalProperties: 0,
      totalBuildings: 0,
      totalSpaces: 0,
      totalOccupied: 0,
    });
    expect(pageRes).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: 25,
      totalPages: 1,
    });
    expect(db.tenantQuery).not.toHaveBeenCalled();
  });
});
