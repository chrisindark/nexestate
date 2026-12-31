import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { CacheService } from '../cache/cache.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { BuildingsService } from './buildings.service.js';

const building = {
  id: 'bld-1',
  organizationId: 'org-1',
  propertyId: 'prop-1',
  name: 'Block A',
  status: 'active',
};

function setup(options: { cache?: boolean; rows?: unknown[] } = {}) {
  const db = {
    tenantQuery: vi.fn(async () => ({ rows: options.rows ?? [building] })),
  };
  const cache = options.cache
    ? {
        remember: vi.fn(async (_key: unknown, loader: () => Promise<unknown>) =>
          loader(),
        ),
      }
    : undefined;
  const service = new BuildingsService(
    db as unknown as DatabaseService,
    cache as unknown as CacheService | undefined,
  );
  return { service, db, cache };
}

describe('BuildingsService', () => {
  it('loads buildings directly when no cache is configured', async () => {
    const { service, db } = setup();

    await expect(
      service.getBuildingsByProperty('org-1', 'prop-1'),
    ).resolves.toEqual([building]);
    expect(db.tenantQuery).toHaveBeenCalledWith(
      'org-1',
      expect.stringContaining('property_id = $2'),
      ['org-1', 'prop-1'],
    );
  });

  it('uses the cache wrapper when available', async () => {
    const { service, cache } = setup({ cache: true });

    await service.getBuildingsByProperty('org-1', 'prop-1');
    await service.getBuildingById('org-1', 'bld-1');

    expect(cache?.remember).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: 'org-1', key: 'by-property:prop-1' }),
      expect.any(Function),
    );
    expect(cache?.remember).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: 'org-1', key: 'by-id:bld-1' }),
      expect.any(Function),
    );
  });

  it('returns a building and throws when it is missing', async () => {
    const found = setup();
    await expect(
      found.service.getBuildingById('org-1', 'bld-1'),
    ).resolves.toEqual(building);

    const missing = setup({ rows: [] });
    await expect(
      missing.service.getBuildingById('org-1', 'bld-404'),
    ).rejects.toThrow(NotFoundException);
  });

  it('requires the parent property to exist when creating', async () => {
    const { service, db } = setup({ rows: [] });
    db.tenantQuery.mockResolvedValueOnce({ rows: [] });

    await expect(
      service.createBuilding('org-1', 'prop-404', { name: 'Block A' } as never),
    ).rejects.toThrow(NotFoundException);
  });

  it('creates a building with an explicit or default status', async () => {
    const { service, db } = setup();
    db.tenantQuery
      .mockResolvedValueOnce({ rows: [{ id: 'prop-1' }] })
      .mockResolvedValueOnce({ rows: [{ ...building, status: 'active' }] });
    const created = await service.createBuilding('org-1', 'prop-1', {
      name: 'Block A',
    } as never);
    expect(created.status).toBe('active');
    expect(db.tenantQuery.mock.calls[1][2]).toEqual([
      expect.stringMatching(/^bld-/),
      'org-1',
      'prop-1',
      'Block A',
      'active',
    ]);

    db.tenantQuery
      .mockResolvedValueOnce({ rows: [{ id: 'prop-1' }] })
      .mockResolvedValueOnce({ rows: [{ ...building, status: 'inactive' }] });
    const inactive = await service.createBuilding('org-1', 'prop-1', {
      name: 'Block B',
      status: 'inactive',
    } as never);
    expect(inactive.status).toBe('inactive');
  });

  it('returns the current building when update has no fields', async () => {
    const { service, db } = setup();
    const result = await service.updateBuilding('org-1', 'bld-1', {});
    expect(result).toEqual(building);
    expect(db.tenantQuery).toHaveBeenCalledTimes(2);
  });

  it('updates name and status when provided', async () => {
    const { service, db } = setup();
    db.tenantQuery
      .mockResolvedValueOnce({ rows: [building] })
      .mockResolvedValueOnce({
        rows: [{ ...building, name: 'Block B', status: 'inactive' }],
      });

    const result = await service.updateBuilding('org-1', 'bld-1', {
      name: 'Block B',
      status: 'inactive',
    });
    expect(result.name).toBe('Block B');
    expect(db.tenantQuery.mock.calls[1][1]).toContain('name = $1');
    expect(db.tenantQuery.mock.calls[1][1]).toContain('status = $2');
  });

  it('soft-deletes an existing building', async () => {
    const { service, db } = setup();
    db.tenantQuery
      .mockResolvedValueOnce({ rows: [building] })
      .mockResolvedValueOnce({ rows: [] });

    await service.deleteBuilding('org-1', 'bld-1');

    expect(db.tenantQuery).toHaveBeenLastCalledWith(
      'org-1',
      expect.stringContaining("SET status = 'inactive'"),
      ['org-1', 'bld-1'],
    );
  });
});
