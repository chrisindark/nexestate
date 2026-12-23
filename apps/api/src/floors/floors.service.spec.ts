import { ConflictException, NotFoundException } from '@nestjs/common';
import type pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { FloorsService } from './floors.service.js';

const floorRow = {
  id: 'flr-1',
  name: 'Ground floor',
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

function setup(
  overrides: Partial<Dependencies> = {},
  options: {
    floorExists?: boolean;
    emptyDeps?: boolean;
    deleteError?: unknown;
  } = {},
) {
  const client = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('DELETE FROM floors')) {
        if (options.deleteError) {
          throw options.deleteError;
        }
        return { rows: [] };
      }
      if (sql.includes('FROM floors')) {
        return { rows: options.floorExists === false ? [] : [floorRow] };
      }
      if (sql.includes('AS "hasActiveLeases"')) {
        return {
          rows: options.emptyDeps ? [] : [{ ...noDependencies, ...overrides }],
        };
      }
      return { rows: [] };
    }),
  };
  const db = {
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: pg.PoolClient) => Promise<unknown>) =>
        fn(client as unknown as pg.PoolClient),
    ),
  };
  const service = new FloorsService(db as unknown as DatabaseService);
  return { service, client, db };
}

describe('FloorsService.deleteFloor', () => {
  it('throws NotFoundException when the floor does not exist', async () => {
    const { service, client } = setup({}, { floorExists: false });

    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      NotFoundException,
    );
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('deletes a floor inside one transaction once it has no dependent records', async () => {
    const { service, client, db } = setup();

    await expect(
      service.deleteFloor('org-1', 'flr-1'),
    ).resolves.toBeUndefined();

    expect(db.tenantTransaction).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(client.query).toHaveBeenLastCalledWith(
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
    ['dormitory rooms', { hasDormBeds: true }, /dormitory rooms/],
    ['active spaces', { hasActiveSpaces: true }, /active spaces/],
  ])('refuses to delete a floor with %s', async (_label, flags, message) => {
    const { service, client } = setup(flags);

    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      ConflictException,
    );
    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      message,
    );

    expect(
      client.query.mock.calls.some((call) =>
        String(call[0]).includes('DELETE FROM floors'),
      ),
    ).toBe(false);
  });

  it('fails closed when the dependency check returns no row', async () => {
    const { service } = setup({}, { emptyDeps: true });

    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('translates concurrent foreign key violations (23503) into ConflictException', async () => {
    const fkError = Object.assign(new Error('restrict violation'), {
      code: '23503',
    });
    const { service } = setup({}, { deleteError: fkError });

    await expect(service.deleteFloor('org-1', 'flr-1')).rejects.toThrow(
      ConflictException,
    );
  });
});
