import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { CacheService } from '../cache/cache.service.js';
import type { MemberScope } from '../common/types.js';
import { makeCacheHarness } from '../../test/support/cache-test-doubles.js';
import { DashboardService } from './dashboard.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: null,
  fullName: null,
  role: 'owner',
  memberRole: 'owner',
};

function scope(overrides: Partial<MemberScope>): MemberScope {
  return {
    id: 'scope-1',
    module: 'properties',
    scopeType: 'organization',
    scopeId: null,
    accessLevel: 'read',
    ...overrides,
  };
}

function setup(cache?: CacheService) {
  const deps = {
    db: { tenantQuery: vi.fn().mockResolvedValue({ rows: [{}] }) },
    propertiesService: {
      getAllProperties: vi.fn().mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]),
    },
    businessesService: { getAllBusinesses: vi.fn().mockResolvedValue([]) },
    spacesService: { getAllSpaces: vi.fn().mockResolvedValue([]) },
    rentService: { getSummary: vi.fn().mockResolvedValue({}) },
    financeService: { getSummary: vi.fn().mockResolvedValue({}) },
    lodgeService: { getSummary: vi.fn().mockResolvedValue({}) },
    dormitoryService: { getSummary: vi.fn().mockResolvedValue({}) },
  };
  const service = new DashboardService(
    deps.db as never,
    deps.propertiesService as never,
    deps.businessesService as never,
    deps.spacesService as never,
    deps.rentService as never,
    deps.financeService as never,
    deps.lodgeService as never,
    deps.dormitoryService as never,
    cache,
  );
  return { service, deps };
}

describe('DashboardService.getOverview', () => {
  it('returns only the requested sections and loads nothing else', async () => {
    const { service, deps } = setup();

    const result = await service.getOverview('org-1', owner, [
      'summary',
      'properties',
    ]);

    expect(Object.keys(result).sort()).toEqual(['properties', 'summary']);
    expect(deps.propertiesService.getAllProperties).toHaveBeenCalledWith(
      'org-1',
    );
    expect(deps.financeService.getSummary).not.toHaveBeenCalled();
    expect(deps.rentService.getSummary).not.toHaveBeenCalled();
  });

  it('rejects a section the member has no module access to', async () => {
    const { service, deps } = setup();
    const limited: AuthenticatedUser = {
      ...owner,
      memberRole: 'staff',
      enabledModules: ['pos'],
      scopes: [scope({ module: 'pos' })],
    };

    await expect(
      service.getOverview('org-1', limited, ['finance']),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(deps.financeService.getSummary).not.toHaveBeenCalled();
  });

  it('applies the same property scope filter as the standalone route', async () => {
    const { service } = setup();
    const scoped: AuthenticatedUser = {
      ...owner,
      memberRole: 'manager',
      enabledModules: ['properties'],
      scopes: [
        scope({
          scopeType: 'property',
          scopeId: 'p2',
          module: 'properties',
        }),
      ],
    };

    const result = await service.getOverview('org-1', scoped, ['properties']);
    expect(result.properties).toEqual([{ id: 'p2' }]);
  });

  it('deduplicates repeated section names', async () => {
    const { service, deps } = setup();

    const result = await service.getOverview('org-1', owner, [
      'properties',
      'properties',
    ]);

    expect(Object.keys(result)).toEqual(['properties']);
    expect(deps.propertiesService.getAllProperties).toHaveBeenCalledTimes(1);
  });

  it('isolates non-auth failures on optional sections while preserving summary', async () => {
    const { service, deps } = setup();
    deps.financeService.getSummary.mockRejectedValueOnce(new Error('timeout'));
    deps.propertiesService.getAllProperties.mockRejectedValueOnce(
      new Error('db busy'),
    );

    const result = await service.getOverview('org-1', owner, [
      'summary',
      'properties',
      'finance',
    ]);

    expect(result.summary).toBeDefined();
    expect(result.properties).toEqual([]);
    expect(result.finance).toBeUndefined();
  });

  it('still propagates summary failures', async () => {
    const { service, deps } = setup();
    deps.db.tenantQuery.mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.getOverview('org-1', owner, ['summary']),
    ).rejects.toThrow('db down');
  });
});

describe('DashboardService caching', () => {
  it('caches summary per organization and permission scope', async () => {
    const { cache } = makeCacheHarness();
    const { service, deps } = setup(cache);

    await service.getSummary('org-1', owner);
    await service.getSummary('org-1', owner);
    expect(deps.db.tenantQuery).toHaveBeenCalledTimes(1);

    const scoped: AuthenticatedUser = {
      ...owner,
      memberRole: 'manager',
      enabledModules: ['properties'],
      scopes: [
        scope({ module: 'properties', scopeType: 'property', scopeId: 'p2' }),
      ],
    };
    await service.getSummary('org-1', scoped);
    await service.getSummary('org-1', scoped);
    expect(deps.db.tenantQuery).toHaveBeenCalledTimes(2);
  });

  it('caches successful overviews and reloads after org invalidation', async () => {
    const { cache } = makeCacheHarness();
    const { service, deps } = setup(cache);

    await service.getOverview('org-1', owner, ['properties']);
    await service.getOverview('org-1', owner, ['properties']);
    expect(deps.propertiesService.getAllProperties).toHaveBeenCalledTimes(1);

    await service.getOverview('org-1', owner, ['businesses']);
    await service.getOverview('org-1', owner, ['businesses']);
    expect(deps.businessesService.getAllBusinesses).toHaveBeenCalledTimes(1);

    await cache.invalidateOrg('org-1');
    await service.getOverview('org-1', owner, ['properties']);
    expect(deps.propertiesService.getAllProperties).toHaveBeenCalledTimes(2);
  });

  it('does not cache overviews that fell back on a failed section', async () => {
    const { cache } = makeCacheHarness();
    const { service, deps } = setup(cache);
    deps.financeService.getSummary
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue({ total: 1 });

    await service.getOverview('org-1', owner, ['finance']);
    await service.getOverview('org-1', owner, ['finance']);
    await service.getOverview('org-1', owner, ['finance']);

    expect(deps.financeService.getSummary).toHaveBeenCalledTimes(2);
  });
});
