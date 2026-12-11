import { describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import { QuotaExceededException } from './quota-exceeded.exception.js';
import { QuotasService } from './quotas.service.js';

interface FakeCounts {
  properties: number;
  spaces: number;
  seats: number;
  pendingInvites: number;
  posOrdersPerMonth: number;
}

function setup(options: {
  plan?: string | null;
  billingExempt?: boolean;
  counts?: Partial<FakeCounts>;
}) {
  const counts: FakeCounts = {
    properties: 0,
    spaces: 0,
    seats: 0,
    pendingInvites: 0,
    posOrdersPerMonth: 0,
    ...options.counts,
  };
  const queries: Array<{ sql: string; params?: unknown[] }> = [];

  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (sql.includes('FROM organizations')) {
        return {
          rows: [
            {
              plan: options.plan ?? 'free',
              billingExempt: options.billingExempt ?? false,
            },
          ],
        };
      }
      if (sql.includes('to_char')) return { rows: [{ month: '2026-12' }] };
      if (sql.includes('FROM organization_invitations')) {
        return { rows: [{ cnt: counts.pendingInvites }] };
      }
      if (sql.includes('FROM organization_members')) {
        return { rows: [{ cnt: counts.seats }] };
      }
      if (sql.includes('FROM sales_orders')) {
        return { rows: [{ cnt: counts.posOrdersPerMonth }] };
      }
      if (sql.includes('FROM properties')) {
        return { rows: [{ cnt: counts.properties }] };
      }
      if (sql.includes('FROM spaces')) {
        return { rows: [{ cnt: counts.spaces }] };
      }
      return { rows: [] };
    }),
  };

  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params?: unknown[]) =>
        client.query(sql, params),
    ),
    tenantTransaction: vi.fn(
      async <T>(_orgId: string, fn: (c: pg.PoolClient) => Promise<T>) =>
        fn(client as unknown as pg.PoolClient),
    ),
  };

  const service = new QuotasService(db as never);
  return {
    service,
    client: client as unknown as pg.PoolClient,
    queries,
    counts,
  };
}

describe('QuotasService plan resolution', () => {
  it('falls back to the free tier for unknown or missing plans', async () => {
    const { service } = setup({ plan: 'enterprise' });
    const ctx = await service.getQuotaContext('org-1');
    expect(ctx.plan).toBe('free');
    expect(ctx.limits.seats).toBe(1);

    const missing = setup({ plan: null });
    expect((await missing.service.getQuotaContext('org-1')).plan).toBe('free');
  });

  it('billing-exempt organizations are unlimited on every resource', async () => {
    const { service, client } = setup({
      plan: 'free',
      billingExempt: true,
      counts: { properties: 999, seats: 999 },
    });
    const ctx = await service.getQuotaContext('org-1', client);
    expect(ctx.billingExempt).toBe(true);
    expect(ctx.limits).toEqual({
      properties: null,
      spaces: null,
      seats: null,
      posOrdersPerMonth: null,
      storageMb: null,
    });
    await expect(
      service.assertCanCreate('org-1', 'properties', client),
    ).resolves.toBeUndefined();
  });
});

describe('QuotasService.assertCanCreate', () => {
  it('rejects with a structured QUOTA_EXCEEDED 403 at the free property limit', async () => {
    const { service, client } = setup({ counts: { properties: 1 } });
    const error = await service
      .assertCanCreate('org-1', 'properties', client)
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(QuotaExceededException);
    const quotaError = error as QuotaExceededException;
    expect(quotaError.getStatus()).toBe(403);
    expect(quotaError.details).toEqual({
      code: 'QUOTA_EXCEEDED',
      message: expect.stringContaining('properties'),
      resource: 'properties',
      limit: 1,
      used: 1,
      plan: 'free',
    });
  });

  it('allows creates below the limit', async () => {
    const { service, client } = setup({ counts: { spaces: 9 } });
    await expect(
      service.assertCanCreate('org-1', 'spaces', client),
    ).resolves.toBeUndefined();
  });

  it('pro tier is unlimited for properties but caps seats at 25', async () => {
    const atSeatLimit = setup({
      plan: 'pro',
      counts: { properties: 500, seats: 25 },
    });
    await expect(
      atSeatLimit.service.assertCanCreate(
        'org-1',
        'properties',
        atSeatLimit.client,
      ),
    ).resolves.toBeUndefined();
    await expect(
      atSeatLimit.service.assertCanCreate('org-1', 'seats', atSeatLimit.client),
    ).rejects.toBeInstanceOf(QuotaExceededException);
  });

  it('reserves seats for pending invitations only when asked', async () => {
    const { service, client } = setup({
      counts: { seats: 0, pendingInvites: 1 },
    });
    await expect(
      service.assertCanCreate('org-1', 'seats', client),
    ).resolves.toBeUndefined();
    await expect(
      service.assertCanCreate('org-1', 'seats', client, {
        includePendingInvites: true,
      }),
    ).rejects.toBeInstanceOf(QuotaExceededException);
  });

  it('storage quota is recorded but not yet enforced', async () => {
    const { service, client } = setup({});
    await expect(
      service.assertCanCreate('org-1', 'storageMb', client),
    ).resolves.toBeUndefined();
  });
});

describe('QuotasService locking and usage', () => {
  it('serializes checks with a per-org advisory lock', async () => {
    const { service, client, queries } = setup({});
    await service.lockQuotaSlot(client, 'org-1', 'seats');
    expect(queries[0].sql).toContain('pg_advisory_xact_lock');
    expect(queries[0].params).toEqual(['quota:org-1:seats']);
  });

  it('reports usage with limits, month window, and untracked storage', async () => {
    const { service } = setup({
      plan: 'starter',
      counts: {
        properties: 2,
        spaces: 51,
        seats: 2,
        pendingInvites: 1,
        posOrdersPerMonth: 120,
      },
    });
    const usage = await service.getUsage('org-1');
    expect(usage.plan).toBe('starter');
    expect(usage.billingExempt).toBe(false);
    expect(usage.usage.properties).toEqual({ used: 2, limit: 3 });
    expect(usage.usage.spaces).toEqual({ used: 51, limit: 50 });
    expect(usage.usage.seats).toEqual({
      used: 2,
      limit: 3,
      pendingInvites: 1,
    });
    expect(usage.usage.posOrdersPerMonth).toEqual({
      used: 120,
      limit: 1000,
      month: '2026-12',
    });
    expect(usage.usage.storageMb).toEqual({
      used: null,
      limit: 1024,
      tracked: false,
    });
  });
});
