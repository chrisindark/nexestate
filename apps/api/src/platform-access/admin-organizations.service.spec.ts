import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { AdminOrganizationsService } from './admin-organizations.service.js';

const sampleRow = {
  id: 'org-1',
  name: 'Alpha Portfolio',
  plan: 'starter',
  propertyPlan: 'starter',
  posPlan: 'starter',
  billingExempt: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  lastActiveAt: '2026-12-10T05:00:00.000Z',
  propertyCount: 2,
  spaceCount: 42,
  seatCount: 3,
  posOrderCount: 120,
};

function setup(options?: { updateFound?: boolean; row?: unknown }) {
  const calls: Array<{
    ctx: Record<string, unknown>;
    sql: string;
    params?: unknown[];
  }> = [];
  const db = {
    userContextQuery: vi.fn(
      async (ctx: Record<string, unknown>, sql: string, params?: unknown[]) => {
        calls.push({ ctx, sql, params });
        if (sql.startsWith('SELECT COUNT(*)')) {
          return { rows: [{ total: 1 }] };
        }
        if (sql.startsWith('UPDATE organizations')) {
          return {
            rows: options?.updateFound === false ? [] : [{ id: 'org-1' }],
          };
        }
        return { rows: [options?.row ?? sampleRow] };
      },
    ),
  };
  const service = new AdminOrganizationsService(
    db as unknown as DatabaseService,
  );
  return { service, calls };
}

describe('AdminOrganizationsService.listOrganizations', () => {
  it('maps plan limits and usage counts under the platform-admin context', async () => {
    const { service, calls } = setup();
    const result = await service.listOrganizations({ page: 1, limit: 50 });

    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({
      id: 'org-1',
      plan: 'starter',
      propertyPlan: 'starter',
      posPlan: 'starter',
      billingExempt: false,
      limits: { properties: 3, spaces: 50, seats: 3 },
      usage: {
        properties: 2,
        spaces: 42,
        seats: 3,
        posOrdersPerMonth: 120,
      },
    });
    expect(calls[0].ctx).toEqual({ platformAdmin: true });
    // Pagination params are appended after any search param.
    expect(calls[1].params).toEqual([50, 0]);
  });

  it('billing-exempt organizations report unlimited limits', async () => {
    const { service } = setup({
      row: {
        ...sampleRow,
        plan: 'free',
        propertyPlan: 'free',
        posPlan: 'free',
        billingExempt: true,
      },
    });
    const result = await service.listOrganizations({});
    expect(result.items[0].limits).toEqual({
      properties: null,
      spaces: null,
      seats: null,
      posOrdersPerMonth: null,
      storageMb: null,
    });
  });
});

describe('AdminOrganizationsService.updateQuota', () => {
  it('updates both dual plans when legacy plan is passed and returns refreshed row', async () => {
    const { service, calls } = setup({
      row: { ...sampleRow, plan: 'pro', propertyPlan: 'pro', posPlan: 'pro' },
    });
    const updated = await service.updateQuota('org-1', { plan: 'pro' });

    expect(updated.plan).toBe('pro');
    expect(updated.propertyPlan).toBe('pro');
    expect(updated.posPlan).toBe('pro');
    const updateCall = calls.find((c) => c.sql.startsWith('UPDATE'));
    expect(updateCall?.sql).toContain('plan = $2');
    expect(updateCall?.sql).toContain('property_plan = $3');
    expect(updateCall?.sql).toContain('pos_plan = $4');
    expect(updateCall?.sql).not.toContain('billing_exempt =');
    expect(updateCall?.params).toEqual(['org-1', 'pro', 'pro', 'pro', 'org-1']);
  });

  it('updates posPlan independently without altering propertyPlan', async () => {
    const { service, calls } = setup({
      row: {
        ...sampleRow,
        plan: 'starter',
        propertyPlan: 'starter',
        posPlan: 'pro',
      },
    });
    const updated = await service.updateQuota('org-1', { posPlan: 'pro' });

    expect(updated.propertyPlan).toBe('starter');
    expect(updated.posPlan).toBe('pro');
    expect(updated.limits.posOrdersPerMonth).toBeNull();
    expect(updated.limits.properties).toBe(3);
    const updateCall = calls.find((c) => c.sql.startsWith('UPDATE'));
    expect(updateCall?.sql).toContain('pos_plan = $2');
    expect(updateCall?.sql).not.toContain('property_plan =');
  });

  it('rejects an empty update', async () => {
    const { service, calls } = setup();
    await expect(service.updateQuota('org-1', {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(calls).toHaveLength(0);
  });

  it('404s when the organization does not exist', async () => {
    const { service } = setup({ updateFound: false });
    await expect(
      service.updateQuota('org-missing', { billingExempt: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
