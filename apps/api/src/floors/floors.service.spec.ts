import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Floor } from '../common/types.js';
import type { DatabaseService } from '../database/database.service.js';
import { FloorsService } from './floors.service.js';

const floor: Floor = {
  id: 'flr-1',
  organizationId: 'org-1',
  buildingId: 'bld-1',
  floorNumber: 0,
  name: 'Ground floor',
  sortOrder: 0,
  spaceCount: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

type Dependencies = {
  hasActiveLeases: boolean;
  hasLeaseHistory: boolean;
  hasActiveAssignments: boolean;
  hasLodgeRooms: boolean;
  hasDormBeds: boolean;
  hasActiveSpaces: boolean;
};

const noDependencies: Dependencies = {
  hasActiveLeases: false,
  hasLeaseHistory: false,
  hasActiveAssignments: false,
  hasLodgeRooms: false,
  hasDormBeds: false,
  hasActiveSpaces: false,
};

function setup(overrides: Partial<Dependencies> = {}) {
  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, _params: unknown[]) => {
        if (sql.includes('AS "hasActiveLeases"')) {
          return { rows: [{ ...noDependencies, ...overrides }] };
        }
        return { rows: [] };
      },
    ),
  };
  const service = new FloorsService(db as unknown as DatabaseService);
  vi.spyOn(service, 'getFloorById').mockResolvedValue(floor);
  return { service, db };
}

describe('FloorsService.deleteFloor', () => {
  it('deletes a floor once it has no dependent records', async () => {
    const { service, db } = setup();

    await expect(
      service.deleteFloor('org-1', 'flr-1'),
    ).resolves.toBeUndefined();

    expect(db.tenantQuery).toHaveBeenCalledTimes(2);
    expect(db.tenantQuery).toHaveBeenLastCalledWith(
      'org-1',
      expect.stringContaining('DELETE FROM floors'),
      ['org-1', 'flr-1'],
    );
  });

  it.each([
    [
      'an active lease',
      { hasActiveLeases: true },
      /allocated to an active lease/,
    ],
    ['past lease records', { hasLeaseHistory: true }, /lease records/],
    [
      'an active business assignment',
      { hasActiveAssignments: true },
      /assigned to a business/,
    ],
    ['lodge rooms', { hasLodgeRooms: true }, /lodge rooms/],
    ['dormitory beds', { hasDormBeds: true }, /dormitory beds/],
    ['active spaces', { hasActiveSpaces: true }, /active spaces/],
  ])('refuses to delete a floor with %s', async (_label, flags, message) => {
    const { service, db } = setup(flags);

    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      ConflictException,
    );
    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      message,
    );

    expect(
      db.tenantQuery.mock.calls.some((call) =>
        String(call[1]).includes('DELETE FROM floors'),
      ),
    ).toBe(false);
  });

  it('fails closed when the dependency check returns no row', async () => {
    const db = {
      tenantQuery: vi.fn(async () => ({ rows: [] })),
    };
    const service = new FloorsService(db as unknown as DatabaseService);
    vi.spyOn(service, 'getFloorById').mockResolvedValue(floor);

    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      ConflictException,
    );
  });
});
