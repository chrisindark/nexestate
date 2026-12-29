import { describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from './database.service.js';
import { isMutatingSql } from './mutation.util.js';

describe('isMutatingSql', () => {
  it('detects write statements regardless of leading whitespace or case', () => {
    expect(isMutatingSql('INSERT INTO properties VALUES (1)')).toBe(true);
    expect(isMutatingSql('\n  update properties set name = $1')).toBe(true);
    expect(isMutatingSql('DELETE FROM properties WHERE id = $1')).toBe(true);
    expect(isMutatingSql('TRUNCATE TABLE spaces')).toBe(true);
    expect(isMutatingSql('-- note\nUPDATE spaces SET status = $1')).toBe(true);
    expect(isMutatingSql({ text: 'insert into x values (1)' })).toBe(true);
  });

  it('treats reads and locking reads as non-mutating', () => {
    expect(isMutatingSql('SELECT * FROM properties')).toBe(false);
    expect(isMutatingSql('SELECT * FROM properties FOR UPDATE')).toBe(false);
    expect(
      isMutatingSql({ text: '  WITH x AS (SELECT 1) SELECT * FROM x' }),
    ).toBe(false);
    expect(isMutatingSql('')).toBe(false);
    expect(isMutatingSql(null)).toBe(false);
  });
});

function setup(cache = { invalidateOrg: vi.fn(async () => undefined) }) {
  const config = {
    get: vi.fn(() => ({})),
  } as unknown as AppConfigService;
  const service = new DatabaseService(config, cache as never);
  const queries: string[] = [];
  const client = {
    query: vi.fn(async (sql: unknown) => {
      queries.push(typeof sql === 'string' ? sql : String(sql));
      return { rows: [], rowCount: 0 };
    }),
    release: vi.fn(),
  };
  (service as unknown as { pool: unknown }).pool = {
    connect: vi.fn(async () => client),
    query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
  };
  return { service, cache, client, queries };
}

describe('DatabaseService tenant cache invalidation', () => {
  it('bumps the organization version after a committed write', async () => {
    const { service, cache, client } = setup();

    await service.tenantTransaction('org-1', async (tx) => {
      await tx.query('UPDATE properties SET name = $1 WHERE id = $2', [
        'New',
        'prop-1',
      ]);
      return 'done';
    });

    expect(cache.invalidateOrg).toHaveBeenCalledWith('org-1');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('invalidates when a write happens through tenantQuery', async () => {
    const { service, cache } = setup();
    await service.tenantQuery(
      'org-1',
      'INSERT INTO properties (id) VALUES ($1)',
      ['prop-1'],
    );
    expect(cache.invalidateOrg).toHaveBeenCalledWith('org-1');
  });

  it('does not invalidate on reads', async () => {
    const { service, cache } = setup();
    await service.tenantTransaction('org-1', async (tx) => {
      await tx.query('SELECT * FROM properties WHERE organization_id = $1', [
        'org-1',
      ]);
    });
    expect(cache.invalidateOrg).not.toHaveBeenCalled();
  });

  it('does not invalidate when the transaction rolls back', async () => {
    const { service, cache } = setup();
    await expect(
      service.tenantTransaction('org-1', async (tx) => {
        await tx.query('UPDATE properties SET name = $1', ['Boom']);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(cache.invalidateOrg).not.toHaveBeenCalled();
  });

  it('still commits the write when cache invalidation throws', async () => {
    const cache = {
      invalidateOrg: vi.fn(async () => {
        throw new Error('cache down');
      }),
    };
    const { service } = setup(cache);
    await expect(
      service.tenantTransaction('org-1', async (tx) => {
        await tx.query('DELETE FROM properties WHERE id = $1', ['prop-1']);
      }),
    ).resolves.toBeUndefined();
    expect(cache.invalidateOrg).toHaveBeenCalledWith('org-1');
  });
});
