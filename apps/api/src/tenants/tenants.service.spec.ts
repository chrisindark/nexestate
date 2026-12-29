import { describe, expect, it, vi } from 'vitest';
import { makeCacheHarness } from '../../test/support/cache-test-doubles.js';
import type { CacheService } from '../cache/cache.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { TenantsService } from './tenants.service.js';

function setup(cache?: CacheService) {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] as Record<string, unknown>[] };
      },
    ),
  };
  const funnel = {
    recordMilestone: vi.fn().mockResolvedValue(undefined),
  } as unknown as FunnelService;
  const service = new TenantsService(db as never, funnel, cache);
  return { service, db, queries, funnel };
}

describe('TenantsService pagination', () => {
  it('supports status="all", tenantType, search, and page clamping', async () => {
    const { service, db, queries } = setup();
    db.tenantQuery
      .mockImplementationOnce(
        async (_orgId: string, sql: string, params?: unknown[]) => {
          queries.push({ sql, params });
          return { rows: [{ total: 26 }] };
        },
      )
      .mockImplementationOnce(
        async (_orgId: string, sql: string, params?: unknown[]) => {
          queries.push({ sql, params });
          return {
            rows: [
              {
                id: 'ten-1',
                organizationId: 'org-1',
                tenantType: 'company',
                name: 'Acme Retail',
                status: 'inactive',
                activeLeaseCount: 0,
                outstandingPaise: 0,
                createdAt: '2026-12-01T00:00:00Z',
                updatedAt: '2026-12-01T00:00:00Z',
              },
            ],
          };
        },
      );

    const result = await service.getTenantsPaginated('org-1', {
      status: 'all',
      tenantType: 'company',
      search: 'Acme',
      page: 4,
      limit: 25,
    });

    expect(result.total).toBe(26);
    expect(result.totalPages).toBe(2);
    expect(result.page).toBe(2);
    expect(result.items).toHaveLength(1);
    expect(queries[0].sql).not.toContain("t.status != 'inactive'");
    expect(queries[1].params).toEqual(['org-1', 'company', '%Acme%', 25, 25]);
  });

  it('returns empty page when allowedPropertyIds is empty', async () => {
    const { service, db } = setup();

    const result = await service.getTenantsPaginated('org-1', {
      page: 1,
      limit: 25,
      allowedPropertyIds: [],
    });

    expect(result).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: 25,
      totalPages: 1,
    });
    expect(db.tenantQuery).not.toHaveBeenCalled();
  });
});

describe('TenantsService caching', () => {
  it('caches list reads per organization, filter, and property scope', async () => {
    const { cache } = makeCacheHarness();
    const { service, db } = setup(cache);
    db.tenantQuery.mockResolvedValue({ rows: [] });

    await service.getAllTenants('org-1', { allowedPropertyIds: ['p1'] });
    await service.getAllTenants('org-1', { allowedPropertyIds: ['p1'] });
    expect(db.tenantQuery).toHaveBeenCalledTimes(1);

    await service.getAllTenants('org-1', { allowedPropertyIds: ['p2'] });
    await service.getAllTenants('org-1', {
      allowedPropertyIds: ['p1'],
      search: 'acme',
    });
    expect(db.tenantQuery).toHaveBeenCalledTimes(3);

    await cache.invalidateOrg('org-1');
    await service.getAllTenants('org-1', { allowedPropertyIds: ['p1'] });
    expect(db.tenantQuery).toHaveBeenCalledTimes(4);
  });
});
