import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { isValidGtin } from '../inventory/barcode.util.js';
import { QuotaExceededException } from '../quotas/quota-exceeded.exception.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import { DemoService } from './demo.service.js';

const ownerUser: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-1',
  email: 'owner@example.in',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
  isPrimaryOwner: true,
};

const staffUser: AuthenticatedUser = {
  ...ownerUser,
  userId: 'user-staff',
  memberRole: 'staff',
  isPrimaryOwner: false,
};

function setup(
  options: {
    enabledModules?: string[];
    alreadySeeded?: boolean;
    usedSpaces?: number;
    spaceLimit?: number | null;
    blockDeleteTables?: string[];
    trackedRecords?: Array<{ table_name: string; record_id: string }>;
  } = {},
) {
  let demoSeededAt: Date | null = options.alreadySeeded
    ? new Date('2026-12-14T10:00:00.000Z')
    : null;
  let demoMode: string | null = options.alreadySeeded ? 'full' : null;
  const tracked: Array<{ table_name: string; record_id: string }> = [
    ...(options.trackedRecords ??
      (options.alreadySeeded
        ? [
            { table_name: 'properties', record_id: 'prop-demo-1' },
            { table_name: 'businesses', record_id: 'biz-demo-1' },
          ]
        : [])),
  ];
  const insertedBarcodes: string[] = [];

  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (sql.includes('SAVEPOINT')) return { rows: [] };
      if (sql.includes('SELECT demo_seeded_at')) {
        return { rows: [{ demoSeededAt, demoMode }] };
      }
      if (
        sql.includes('FROM public.demo_seed_records') &&
        sql.includes('GROUP BY')
      ) {
        const counts = new Map<string, number>();
        for (const r of tracked) {
          counts.set(r.table_name, (counts.get(r.table_name) ?? 0) + 1);
        }
        return {
          rows: Array.from(counts.entries()).map(([table_name, cnt]) => ({
            table_name,
            cnt,
          })),
        };
      }
      if (
        sql.includes('SELECT') &&
        sql.includes('FROM public.demo_seed_records') &&
        !sql.includes('GROUP BY')
      ) {
        return { rows: [...tracked] };
      }
      if (sql.includes('AS "hasProperty"')) {
        return {
          rows: [
            {
              hasProperty: tracked.some((t) => t.table_name === 'properties'),
              hasSpace: tracked.some((t) => t.table_name === 'spaces'),
              hasBusiness: tracked.some((t) => t.table_name === 'businesses'),
              hasTenantOrLease: tracked.some((t) => t.table_name === 'tenants'),
              hasRentPayment: false,
              hasPosProduct: tracked.some((t) => t.table_name === 'products'),
              hasPosCheckout: false,
            },
          ],
        };
      }
      if (sql.includes('SELECT enabled_modules')) {
        return {
          rows: [
            {
              enabled_modules: options.enabledModules ?? [
                'properties',
                'businesses',
                'tenancy',
                'finance',
                'lodge',
                'dormitory',
                'pos',
              ],
            },
          ],
        };
      }
      if (sql.includes('FROM public.spaces')) {
        return { rows: [{ cnt: options.usedSpaces ?? 0 }] };
      }
      if (sql.includes('INSERT INTO public.products')) {
        insertedBarcodes.push(String(params[5]));
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO public.demo_seed_records')) {
        tracked.push({
          table_name: String(params[2]),
          record_id: String(params[3]),
        });
        return { rows: [] };
      }
      if (sql.includes('demo_seeded_at = NULL')) {
        demoSeededAt = null;
        demoMode = null;
        return { rows: [] };
      }
      if (sql.includes('demo_seeded_at = CURRENT_TIMESTAMP')) {
        demoSeededAt = new Date();
        demoMode = String(params[1]);
        return { rows: [] };
      }
      if (sql.includes('DELETE FROM public.demo_seed_records')) {
        if (sql.includes('ANY')) {
          const keep = new Set(params[1] as string[]);
          for (let i = tracked.length - 1; i >= 0; i--) {
            if (!keep.has(tracked[i].table_name)) tracked.splice(i, 1);
          }
        } else if (params.length >= 3) {
          const idx = tracked.findIndex(
            (t) =>
              t.table_name === String(params[1]) &&
              t.record_id === String(params[2]),
          );
          if (idx >= 0) tracked.splice(idx, 1);
        } else {
          tracked.length = 0;
        }
        return { rows: [] };
      }
      if (sql.startsWith('DELETE FROM public.')) {
        const match = sql.match(/DELETE FROM public\.([a-z_]+)/);
        const table = match?.[1] ?? '';
        if (options.blockDeleteTables?.includes(table)) {
          throw new Error('violates foreign key constraint');
        }
        return { rowCount: 1, rows: [] };
      }
      if (sql.startsWith('UPDATE public.')) {
        return { rowCount: 1, rows: [] };
      }
      return { rows: [] };
    }),
  };

  const db = {
    tenantTransaction: vi.fn(
      async <T>(_orgId: string, fn: (c: pg.PoolClient) => Promise<T>) =>
        fn(client as unknown as pg.PoolClient),
    ),
  };

  const quotas = {
    lockQuotaSlot: vi.fn().mockResolvedValue(undefined),
    assertCanCreate: vi.fn().mockResolvedValue(undefined),
    getQuotaContext: vi.fn().mockResolvedValue({
      plan: 'free',
      propertyPlan: 'free',
      posPlan: 'free',
      billingExempt: false,
      limits: {
        properties: 1,
        spaces: options.spaceLimit === undefined ? 10 : options.spaceLimit,
        seats: 1,
        posOrdersPerMonth: 100,
        storageMb: 100,
      },
    }),
  };

  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const funnel = { recordMilestone: vi.fn().mockResolvedValue(undefined) };

  const service = new DemoService(
    db as unknown as DatabaseService,
    quotas as unknown as QuotasService,
    audit as unknown as AuditService,
    funnel as unknown as FunnelService,
  );

  return {
    service,
    client,
    quotas,
    audit,
    funnel,
    tracked,
    insertedBarcodes,
  };
}

describe('DemoService', () => {
  it('blocks non-owners from seeding, resetting, or reading demo status', async () => {
    const { service } = setup();
    await expect(service.seed(staffUser)).rejects.toThrow(ForbiddenException);
    await expect(service.reset(staffUser)).rejects.toThrow(ForbiddenException);
    await expect(service.getStatus(staffUser)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('seeds full portfolio + valid GS1 GTIN POS catalog and records demo_seeded funnel milestone', async () => {
    const { service, tracked, insertedBarcodes, audit, funnel } = setup();

    const result = await service.seed(ownerUser);

    expect(result.seededNow).toBe(true);
    expect(result.demoSeeded).toBe(true);
    expect(result.demoMode).toBe('full');
    expect(result.counts).toMatchObject({
      properties: 1,
      spaces: 5,
      businesses: 1,
      products: 5,
      otcItems: 1,
      tenants: 1,
      leases: 1,
      rentCharges: 1,
      lodgeRooms: 1,
      dormBeds: 1,
    });
    expect(tracked.length).toBeGreaterThan(15);
    expect(insertedBarcodes).toHaveLength(5);
    expect(insertedBarcodes.every((b) => isValidGtin(b))).toBe(true);
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'demo_seeded',
      expect.objectContaining({ metadata: { mode: 'full' } }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'onboarding',
        action: 'onboarding.demo_seeded',
        organizationId: 'org-1',
      }),
    );
  });

  it('auto-selects pos mode for pos_only workspaces and seeds idempotently', async () => {
    const posWorkspace = setup({ enabledModules: ['pos'] });
    const first = await posWorkspace.service.seed(ownerUser);
    expect(first.seededNow).toBe(true);
    expect(first.demoMode).toBe('pos');
    expect(first.counts.properties).toBe(0);
    expect(first.counts.products).toBe(5);
    expect(first.counts.otcItems).toBe(1);
    expect(posWorkspace.quotas.assertCanCreate).not.toHaveBeenCalled();

    const already = setup({ alreadySeeded: true });
    const second = await already.service.seed(ownerUser);
    expect(second.seededNow).toBe(false);
    expect(second.demoSeeded).toBe(true);
    expect(already.funnel.recordMilestone).not.toHaveBeenCalled();
  });

  it('enforces space quota when seeding property demo', async () => {
    const { service } = setup({ usedSpaces: 8, spaceLimit: 10 });
    await expect(service.seed(ownerUser, 'property')).rejects.toThrow(
      QuotaExceededException,
    );
  });

  it('resets tracked demo data cleanly and archives items with real downstream references', async () => {
    const { service, audit } = setup({
      alreadySeeded: true,
      blockDeleteTables: ['properties'],
    });

    const reset = await service.reset(ownerUser);

    expect(reset.demoSeeded).toBe(false);
    expect(reset.demoSeededAt).toBeNull();
    expect(reset.removedCount).toBe(1);
    expect(reset.archivedCount).toBe(1);
    expect(reset.residualCount).toBe(0);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'onboarding',
        action: 'onboarding.demo_reset',
        organizationId: 'org-1',
        metadata: { removedCount: 1, archivedCount: 1, residualCount: 0 },
      }),
    );
  });

  it('archives rent charges that cannot be deleted', async () => {
    const { service, tracked } = setup({
      alreadySeeded: true,
      trackedRecords: [{ table_name: 'rent_charges', record_id: 'chg-demo-1' }],
      blockDeleteTables: ['rent_charges'],
    });

    const reset = await service.reset(ownerUser);

    expect(reset.archivedCount).toBe(1);
    expect(reset.residualCount).toBe(0);
    expect(tracked).toHaveLength(0);
  });

  it('keeps tracking and reports residuals it could neither remove nor archive', async () => {
    const { service, tracked } = setup({
      alreadySeeded: true,
      trackedRecords: [{ table_name: 'floors', record_id: 'flr-demo-1' }],
      blockDeleteTables: ['floors'],
    });

    const reset = await service.reset(ownerUser);

    expect(reset.demoSeeded).toBe(false);
    expect(reset.removedCount).toBe(0);
    expect(reset.archivedCount).toBe(0);
    expect(reset.residualCount).toBe(1);
    expect(tracked).toEqual([
      { table_name: 'floors', record_id: 'flr-demo-1' },
    ]);

    // Residual tracking must not block a fresh seed.
    const seeded = await service.seed(ownerUser);
    expect(seeded.seededNow).toBe(true);
  });

  it('rejects explicitly requested modes the workspace modules do not enable', async () => {
    const posOnly = setup({ enabledModules: ['pos'] });
    await expect(posOnly.service.seed(ownerUser, 'property')).rejects.toThrow(
      BadRequestException,
    );
    await expect(posOnly.service.seed(ownerUser, 'full')).rejects.toThrow(
      BadRequestException,
    );

    const propertyOnly = setup({ enabledModules: ['properties'] });
    await expect(propertyOnly.service.seed(ownerUser, 'pos')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('defaults lodge-only workspaces to the property sample', async () => {
    const lodgeOnly = setup({ enabledModules: ['lodge', 'finance'] });
    const seeded = await lodgeOnly.service.seed(ownerUser);
    expect(seeded.seededNow).toBe(true);
    expect(seeded.demoMode).toBe('property');
  });
});
