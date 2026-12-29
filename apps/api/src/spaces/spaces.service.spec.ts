import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { makeCacheHarness } from '../../test/support/cache-test-doubles.js';
import type { CacheService } from '../cache/cache.service.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import type { Space } from '../common/types.js';
import { SpacesService } from './spaces.service.js';

const linkedSpace: Space = {
  id: 'spc-1',
  organizationId: 'org-1',
  floorId: 'flr-1',
  identifier: 'Room 101',
  displayName: 'Deluxe 101',
  spaceType: 'accommodation',
  status: 'available',
  propertyId: 'prop-1',
  propertyName: 'Hillview',
  accommodationLink: {
    kind: 'lodge_room',
    id: 'lrm-1',
    label: 'Room 101',
  },
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

function setup(cache?: CacheService) {
  const exec = vi.fn().mockResolvedValue({ rows: [] });
  const client = { query: exec };
  const db = {
    tenantQuery: vi.fn().mockResolvedValue({ rows: [] }),
    tenantTransaction: vi
      .fn()
      .mockImplementation(
        async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
          fn(client),
      ),
  };
  const quotas = {
    lockQuotaSlot: vi.fn().mockResolvedValue(undefined),
    assertCanCreate: vi.fn().mockResolvedValue(undefined),
  } as unknown as QuotasService;
  const service = new SpacesService(db as never, quotas, cache);
  return { service, db, exec };
}

describe('SpacesService accommodation lifecycle guards', () => {
  it('blocks changing space type while a lodge/dorm room is linked', async () => {
    const { service } = setup();
    vi.spyOn(service, 'getSpaceById').mockResolvedValue(linkedSpace);

    await expect(
      service.updateSpace('org-1', 'spc-1', { spaceType: 'commercial_retail' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('blocks changing status or deactivating a linked accommodation space', async () => {
    const { service } = setup();
    vi.spyOn(service, 'getSpaceById').mockResolvedValue(linkedSpace);

    await expect(
      service.updateSpace('org-1', 'spc-1', { status: 'maintenance' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.updateSpace('org-1', 'spc-1', { status: 'inactive' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('blocks deleting a space while a lodge/dorm room is linked', async () => {
    const { service } = setup();
    vi.spyOn(service, 'getSpaceById').mockResolvedValue(linkedSpace);

    await expect(service.deleteSpace('org-1', 'spc-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('preserves legacy lodge_room/dorm_bed types on create', async () => {
    const { service, exec } = setup();
    vi.spyOn(service, 'getSpaceById').mockResolvedValue(linkedSpace);
    exec.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM floors')) {
        return { rows: [{ id: 'flr-1' }] };
      }
      return { rows: [] };
    });

    await service.createSpace('org-1', 'flr-1', {
      identifier: 'Room 102',
      displayName: 'Room 102',
      spaceType: 'lodge_room',
    });

    const insertCall = exec.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO spaces'),
    );
    expect(insertCall).toBeTruthy();
    expect(insertCall?.[1]).toEqual(expect.arrayContaining(['lodge_room']));
  });

  it.each(['lodge_room', 'dorm_bed'] as const)(
    'saves legacy %s space type on update',
    async (spaceType) => {
      const { service, db } = setup();
      const existing = {
        ...linkedSpace,
        accommodationLink: null,
        spaceType: 'residential' as const,
      };
      vi.spyOn(service, 'getSpaceById').mockResolvedValue(existing);

      await service.updateSpace('org-1', 'spc-1', { spaceType });

      const updateCall = db.tenantQuery.mock.calls.find(([, sql]) =>
        String(sql).includes('UPDATE spaces'),
      );
      expect(updateCall).toBeTruthy();
      expect(updateCall?.[2]).toEqual(expect.arrayContaining([spaceType]));
    },
  );
});

describe('SpacesService caching', () => {
  it('caches list and detail reads until the organization is invalidated', async () => {
    const { cache } = makeCacheHarness();
    const { service, db } = setup(cache);
    db.tenantQuery.mockResolvedValue({ rows: [] });

    await service.getAllSpaces('org-1', { floorId: 'flr-1' });
    await service.getAllSpaces('org-1', { floorId: 'flr-1' });
    expect(db.tenantQuery).toHaveBeenCalledTimes(1);

    await service.getAllSpaces('org-1', { floorId: 'flr-2' });
    expect(db.tenantQuery).toHaveBeenCalledTimes(2);

    await service.getSpacesByFloor('org-1', 'flr-1');
    expect(db.tenantQuery).toHaveBeenCalledTimes(2);

    await cache.invalidateOrg('org-1');
    await service.getAllSpaces('org-1', { floorId: 'flr-1' });
    expect(db.tenantQuery).toHaveBeenCalledTimes(3);
  });

  it('caches space details by id', async () => {
    const { cache } = makeCacheHarness();
    const { service, db } = setup(cache);
    db.tenantQuery.mockResolvedValue({ rows: [{ id: 'spc-1' }] });

    await service.getSpaceById('org-1', 'spc-1');
    await service.getSpaceById('org-1', 'spc-1');
    expect(db.tenantQuery).toHaveBeenCalledTimes(1);
  });
});
