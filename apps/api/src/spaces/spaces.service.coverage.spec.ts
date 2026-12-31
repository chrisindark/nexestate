import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { CacheService } from '../cache/cache.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import { SpacesService } from './spaces.service.js';

function spaceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'spc-1',
    organizationId: 'org-1',
    floorId: 'floor-1',
    identifier: '101',
    displayName: 'Office 101',
    spaceType: 'office',
    status: 'available',
    areaSqFt: 400,
    notes: null,
    floorName: 'First Floor',
    buildingId: 'bld-1',
    buildingName: 'Tower A',
    propertyId: 'prop-1',
    propertyName: 'Sunrise',
    bizId: null,
    bizName: null,
    bizStartDate: null,
    bizAssignmentType: null,
    leaseId: null,
    leaseNumber: null,
    leaseTenantName: null,
    leaseStartDate: null,
    lodgeRoomId: null,
    lodgeRoomLabel: null,
    dormRoomId: null,
    dormRoomLabel: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

interface State {
  listRows: Record<string, unknown>[];
  byIdRows: Record<string, unknown>[];
  floorRows: Record<string, unknown>[];
  dupFloorRows: Record<string, unknown>[];
  dupRows: Record<string, unknown>[];
  leaseRows: Record<string, unknown>[];
  propertyRows: Record<string, unknown>[];
}

function makeState(): State {
  return {
    listRows: [],
    byIdRows: [spaceRow()],
    floorRows: [{ id: 'floor-1' }],
    dupFloorRows: [],
    dupRows: [],
    leaseRows: [],
    propertyRows: [],
  };
}

function setup(options: { state?: State; cache?: boolean } = {}) {
  const state = options.state ?? makeState();
  const client = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('SELECT id FROM floors')) {
        return { rows: state.floorRows };
      }
      if (sql.includes('SELECT id FROM spaces')) {
        return { rows: state.dupFloorRows };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, _params: unknown[] = []) => {
      if (sql.includes('SELECT b.property_id')) {
        return { rows: state.propertyRows };
      }
      if (sql.includes('SELECT l.lease_number')) {
        return { rows: state.leaseRows };
      }
      if (sql.includes('SELECT id FROM spaces')) {
        return { rows: state.dupRows };
      }
      if (sql.includes('WHERE s.organization_id = $1 AND s.id = $2')) {
        return { rows: state.byIdRows };
      }
      if (sql.includes('ORDER BY p.name ASC')) {
        return { rows: state.listRows };
      }
      return { rows: [] };
    },
  );
  const db = {
    tenantQuery,
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const quotas = {
    lockQuotaSlot: vi.fn(async () => undefined),
    assertCanCreate: vi.fn(async () => undefined),
  };
  const cache = options.cache
    ? {
        remember: vi.fn(async (_key: unknown, loader: () => Promise<unknown>) =>
          loader(),
        ),
      }
    : undefined;
  const service = new SpacesService(
    db as unknown as DatabaseService,
    quotas as unknown as QuotasService,
    cache as unknown as CacheService | undefined,
  );
  return { service, db, client, quotas, cache, state, tenantQuery };
}

describe('SpacesService reads', () => {
  it('lists spaces with all filters and maps accommodation, business, and lease fields', async () => {
    const state = makeState();
    state.listRows = [
      spaceRow({
        bizId: 'biz-1',
        bizName: 'Cafe',
        bizStartDate: '2026-01-01',
        bizAssignmentType: 'lease',
        leaseId: 'lease-1',
        leaseNumber: 'L-1',
        leaseTenantName: 'Asha',
        leaseStartDate: '2026-01-01',
        lodgeRoomId: 'lrm-1',
        lodgeRoomLabel: 'Room 1',
      }),
      spaceRow({
        id: 'spc-2',
        identifier: '102',
        dormRoomId: 'drm-1',
        dormRoomLabel: null,
      }),
      spaceRow({ id: 'spc-3', identifier: '103' }),
    ];
    const { service, tenantQuery } = setup({ state });

    const rows = await service.getAllSpaces('org-1', {
      propertyId: 'prop-1',
      buildingId: 'bld-1',
      floorId: 'floor-1',
      spaceType: 'office',
      status: 'available',
    });

    const call = tenantQuery.mock.calls.at(-1);
    expect(String(call?.[1])).toContain('b.property_id = $2');
    expect(String(call?.[1])).toContain('f.building_id = $3');
    expect(String(call?.[1])).toContain('s.floor_id = $4');
    expect(String(call?.[1])).toContain('s.space_type = $5');
    expect(String(call?.[1])).toContain('s.status = $6');
    expect(call?.[2]).toEqual([
      'org-1',
      'prop-1',
      'bld-1',
      'floor-1',
      'office',
      'available',
    ]);

    expect(rows[0]).toMatchObject({
      assignedBusiness: {
        id: 'biz-1',
        name: 'Cafe',
        startDate: '2026-01-01',
        assignmentType: 'lease',
      },
      activeLease: {
        id: 'lease-1',
        leaseNumber: 'L-1',
        tenantName: 'Asha',
        startDate: '2026-01-01',
      },
      accommodationLink: {
        kind: 'lodge_room',
        id: 'lrm-1',
        label: 'Room 1',
      },
    });
    expect(rows[1].accommodationLink).toEqual({
      kind: 'dorm_room',
      id: 'drm-1',
      label: '102',
    });
    expect(rows[2]).toMatchObject({
      assignedBusiness: null,
      activeLease: null,
      accommodationLink: null,
    });

    await service.getAllSpaces('org-1');
    expect(String(tenantQuery.mock.calls.at(-1)?.[1])).not.toContain(
      'b.property_id =',
    );
  });

  it('delegates getSpacesByFloor and getSpaceById, maps links, and rejects missing spaces', async () => {
    const state = makeState();
    state.byIdRows = [
      spaceRow({
        lodgeRoomId: 'lrm-1',
        lodgeRoomLabel: null,
        identifier: '101',
      }),
    ];
    const { service } = setup({ state });

    await expect(
      service.getSpacesByFloor('org-1', 'floor-1'),
    ).resolves.toBeDefined();

    const found = await service.getSpaceById('org-1', 'spc-1');
    expect(found.accommodationLink).toEqual({
      kind: 'lodge_room',
      id: 'lrm-1',
      label: '101',
    });

    state.byIdRows = [
      spaceRow({ dormRoomId: 'drm-1', dormRoomLabel: 'Dorm 1' }),
    ];
    await expect(service.getSpaceById('org-1', 'spc-2')).resolves.toMatchObject(
      {
        accommodationLink: {
          kind: 'dorm_room',
          id: 'drm-1',
          label: 'Dorm 1',
        },
      },
    );

    state.byIdRows = [];
    await expect(service.getSpaceById('org-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('uses cache when provided and returns property id for floor', async () => {
    const state = makeState();
    state.propertyRows = [{ property_id: 'prop-1' }];
    const { service, cache } = setup({ state, cache: true });

    await service.getAllSpaces('org-1');
    await service.getSpaceById('org-1', 'spc-1');
    expect(cache?.remember).toHaveBeenCalledTimes(2);
    await expect(
      service.getPropertyIdForFloor('org-1', 'floor-1'),
    ).resolves.toBe('prop-1');

    state.propertyRows = [];
    await expect(
      service.getPropertyIdForFloor('org-1', 'missing'),
    ).resolves.toBeNull();
  });
});

describe('SpacesService mutations', () => {
  it('creates spaces with quota checks and rejects missing floors or duplicates', async () => {
    const { service, client, quotas } = setup();
    await service.createSpace('org-1', 'floor-1', {
      identifier: '101',
      displayName: 'Office 101',
      spaceType: 'office',
    } as never);

    const insert = client.query.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO spaces'),
    );
    expect(insert?.[1]).toEqual([
      expect.stringMatching(/^spc-/),
      'org-1',
      'floor-1',
      '101',
      'Office 101',
      'office',
      'available',
      null,
      null,
    ]);
    expect(quotas.lockQuotaSlot).toHaveBeenCalledWith(
      client,
      'org-1',
      'spaces',
    );
    expect(quotas.assertCanCreate).toHaveBeenCalledWith(
      'org-1',
      'spaces',
      client,
    );

    const missingFloor = setup();
    missingFloor.state.floorRows = [];
    await expect(
      missingFloor.service.createSpace('org-1', 'missing', {
        identifier: '101',
        displayName: 'Office',
        spaceType: 'office',
      } as never),
    ).rejects.toThrow(NotFoundException);

    const duplicate = setup();
    duplicate.state.dupFloorRows = [{ id: 'spc-existing' }];
    await expect(
      duplicate.service.createSpace('org-1', 'floor-1', {
        identifier: '101',
        displayName: 'Office',
        spaceType: 'office',
      } as never),
    ).rejects.toThrow(ConflictException);

    const custom = setup();
    await custom.service.createSpace('org-1', 'floor-1', {
      identifier: '201',
      displayName: 'Room',
      spaceType: 'lodge_room',
      status: 'occupied',
      areaSqFt: 120,
      notes: 'corner',
    } as never);
    const customInsert = custom.client.query.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO spaces'),
    );
    expect(customInsert?.[1]).toEqual(
      expect.arrayContaining(['occupied', 120, 'corner']),
    );
  });

  it('blocks accommodation-linked type/status changes and updates all fields', async () => {
    const state = makeState();
    state.byIdRows = [
      spaceRow({
        lodgeRoomId: 'lrm-1',
        lodgeRoomLabel: 'Room 1',
        status: 'occupied',
      }),
    ];
    const { service, tenantQuery } = setup({ state });

    await expect(
      service.updateSpace('org-1', 'spc-1', { spaceType: 'office' } as never),
    ).rejects.toThrow(/linked to a lodge room/);
    await expect(
      service.updateSpace('org-1', 'spc-1', { status: 'available' } as never),
    ).rejects.toThrow(/Cannot change space status/);

    // Dorm link message path
    state.byIdRows = [
      spaceRow({
        dormRoomId: 'drm-1',
        dormRoomLabel: 'Dorm',
        status: 'occupied',
      }),
    ];
    await expect(
      service.updateSpace('org-1', 'spc-1', { spaceType: 'office' } as never),
    ).rejects.toThrow(/linked to a dormitory room/);

    // Same status with linked accommodation is allowed, and accommodation types are allowed
    state.byIdRows = [
      spaceRow({ lodgeRoomId: 'lrm-1', lodgeRoomLabel: 'Room 1' }),
    ];
    const allowed = await service.updateSpace('org-1', 'spc-1', {
      status: 'available',
      spaceType: 'lodge_room',
    } as never);
    expect(allowed.id).toBe('spc-1');

    // Duplicate identifier conflict on update
    state.byIdRows = [spaceRow()];
    state.dupRows = [{ id: 'spc-2' }];
    await expect(
      service.updateSpace('org-1', 'spc-1', { identifier: '202' } as never),
    ).rejects.toThrow(ConflictException);

    // Full update without identifier change
    state.dupRows = [];
    await service.updateSpace('org-1', 'spc-1', {
      displayName: 'Updated',
      spaceType: 'shop',
      status: 'maintenance',
      areaSqFt: 500,
      notes: 'updated',
    } as never);
    const update = tenantQuery.mock.calls
      .filter((c) => String(c[1]).includes('UPDATE spaces'))
      .at(-1);
    expect(String(update?.[1])).toContain('display_name = $1');
    expect(update?.[2]).toEqual([
      'Updated',
      'shop',
      'maintenance',
      500,
      'updated',
      'org-1',
      'spc-1',
    ]);

    // Identifier change with no duplicate
    await service.updateSpace('org-1', 'spc-1', {
      identifier: '303',
    } as never);
    const identUpdate = tenantQuery.mock.calls
      .filter((c) => String(c[1]).includes('UPDATE spaces'))
      .at(-1);
    expect(String(identUpdate?.[1])).toContain('identifier = $1');

    // Empty update returns existing without writing
    const before = tenantQuery.mock.calls.filter((c) =>
      String(c[1]).includes('UPDATE spaces'),
    ).length;
    const unchanged = await service.updateSpace('org-1', 'spc-1', {} as never);
    expect(unchanged.id).toBe('spc-1');
    expect(
      tenantQuery.mock.calls.filter((c) =>
        String(c[1]).includes('UPDATE spaces'),
      ).length,
    ).toBe(before);
  });

  it('deletes spaces after guarding links, businesses, and leases', async () => {
    const linked = setup();
    linked.state.byIdRows = [
      spaceRow({ lodgeRoomId: 'lrm-1', lodgeRoomLabel: 'Room 1' }),
    ];
    await expect(linked.service.deleteSpace('org-1', 'spc-1')).rejects.toThrow(
      /linked to a lodge room/,
    );

    const dormLinked = setup();
    dormLinked.state.byIdRows = [
      spaceRow({ dormRoomId: 'drm-1', dormRoomLabel: 'Dorm' }),
    ];
    await expect(
      dormLinked.service.deleteSpace('org-1', 'spc-1'),
    ).rejects.toThrow(/linked to a dormitory room/);

    const assigned = setup();
    assigned.state.byIdRows = [spaceRow({ bizId: 'biz-1', bizName: 'Cafe' })];
    await expect(
      assigned.service.deleteSpace('org-1', 'spc-1'),
    ).rejects.toThrow(/actively assigned to business 'Cafe'/);

    const leased = setup();
    leased.state.leaseRows = [{ lease_number: 'L-1' }];
    await expect(leased.service.deleteSpace('org-1', 'spc-1')).rejects.toThrow(
      /active lease 'L-1'/,
    );

    const ok = setup();
    await ok.service.deleteSpace('org-1', 'spc-1');
    expect(
      ok.tenantQuery.mock.calls.some((c) =>
        String(c[1]).includes("SET status = 'inactive'"),
      ),
    ).toBe(true);
  });
});
