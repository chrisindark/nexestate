import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { RentCharge } from '../common/types.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { RentService } from './rent.service.js';

function makeCharge(overrides: Partial<RentCharge> = {}): RentCharge {
  return {
    id: 'chg-1',
    organizationId: 'org-1',
    leaseId: 'lse-1',
    tenantId: 'ten-1',
    chargeNumber: 'CHG-202612-0001',
    chargeType: 'rent',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    dueDate: '2026-12-05',
    baseAmountPaise: 1_000_000,
    adjustmentPaise: 0,
    netAmountPaise: 1_000_000,
    paidAmountPaise: 0,
    balancePaise: 1_000_000,
    status: 'pending',
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function setup() {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [] as Record<string, unknown>[] };
    }),
  };
  const db = {
    tenantQuery: vi.fn(),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const funnel = {
    recordMilestone: vi.fn().mockResolvedValue(undefined),
  } as unknown as FunnelService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;
  const service = new RentService(db as never, funnel, audit);
  return { service, db, client, queries, funnel, audit };
}

describe('RentService.voidCharge', () => {
  it('voids an unpaid charge and records the reason', async () => {
    const { service, client, queries } = setup();
    vi.spyOn(service, 'getChargeById').mockResolvedValue(
      makeCharge({ status: 'void', notes: '[Voided: Test entry]' }),
    );

    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM rent_charges')) {
        return {
          rows: [
            {
              id: 'chg-1',
              status: 'pending',
              paid_amount_paise: 0,
              notes: null,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const result = await service.voidCharge('org-1', 'chg-1', {
      reason: 'Test entry',
    });
    expect(result.status).toBe('void');

    const update = queries.find((q) => q.sql.includes("SET status = 'void'"));
    expect(update).toBeDefined();
    expect(update?.params).toEqual(['[Voided: Test entry]', 'org-1', 'chg-1']);
  });

  it('rejects voiding when payments are applied or charge is already void', async () => {
    const { service, client } = setup();

    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM rent_charges')) {
        return {
          rows: [
            {
              id: 'chg-1',
              status: 'partially_paid',
              paid_amount_paise: 50_000,
              notes: null,
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.voidCharge('org-1', 'chg-1', { reason: 'Attempt while paid' }),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM rent_charges')) {
        return {
          rows: [
            { id: 'chg-1', status: 'void', paid_amount_paise: 0, notes: null },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.voidCharge('org-1', 'chg-1', { reason: 'Duplicate void' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('RentService.bulkVoidCharges & pagination', () => {
  it('bulk-voids unpaid charges in one transaction and rejects batches containing paid charges', async () => {
    const { service, db, client, queries } = setup();

    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM rent_charges') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'chg-1',
              charge_number: 'CHG-1',
              status: 'pending',
              paid_amount_paise: 0,
            },
            {
              id: 'chg-2',
              charge_number: 'CHG-2',
              status: 'pending',
              paid_amount_paise: 0,
            },
          ],
        };
      }
      return { rows: [] };
    });

    db.tenantQuery.mockResolvedValue({
      rows: [
        {
          id: 'chg-1',
          organizationId: 'org-1',
          leaseId: 'lse-1',
          tenantId: 'ten-1',
          chargeNumber: 'CHG-1',
          chargeType: 'rent',
          periodStart: '2026-12-01',
          periodEnd: '2026-12-31',
          dueDate: '2026-12-05',
          baseAmountPaise: 1_000_000,
          adjustmentPaise: 0,
          netAmountPaise: 1_000_000,
          paidAmountPaise: 0,
          status: 'void',
          notes: '[Voided: Cleanup]',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'chg-2',
          organizationId: 'org-1',
          leaseId: 'lse-1',
          tenantId: 'ten-1',
          chargeNumber: 'CHG-2',
          chargeType: 'rent',
          periodStart: '2027-01-01',
          periodEnd: '2027-01-31',
          dueDate: '2027-01-05',
          baseAmountPaise: 1_000_000,
          adjustmentPaise: 0,
          netAmountPaise: 1_000_000,
          paidAmountPaise: 0,
          status: 'void',
          notes: '[Voided: Cleanup]',
          createdAt: '',
          updatedAt: '',
        },
      ],
    });

    const result = await service.bulkVoidCharges('org-1', {
      chargeIds: ['chg-1', 'chg-2', 'chg-1'],
      reason: 'Cleanup',
    });
    expect(result.voidedCount).toBe(2);
    expect(result.charges).toHaveLength(2);

    // Reject if any charge in the batch is partially paid
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM rent_charges') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'chg-1',
              charge_number: 'CHG-1',
              status: 'pending',
              paid_amount_paise: 0,
            },
            {
              id: 'chg-2',
              charge_number: 'CHG-2',
              status: 'partially_paid',
              paid_amount_paise: 25_000,
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.bulkVoidCharges('org-1', {
        chargeIds: ['chg-1', 'chg-2'],
        reason: 'Should fail atomically',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('computes clamped page metadata for getChargesPaginated', async () => {
    const { service, db } = setup();
    db.tenantQuery
      .mockResolvedValueOnce({ rows: [{ total: 3 }] })
      .mockResolvedValueOnce({ rows: [] });

    const pageRes = await service.getChargesPaginated('org-1', {
      page: 5,
      limit: 2,
    });
    expect(pageRes.total).toBe(3);
    expect(pageRes.totalPages).toBe(2);
    expect(pageRes.page).toBe(2);
    expect(pageRes.limit).toBe(2);
  });
});
