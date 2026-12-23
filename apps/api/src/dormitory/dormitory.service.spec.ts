import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import {
  DORM_RECURRING_BILLING_JOB,
  DormitoryService,
} from './dormitory.service.js';

function makeService() {
  const client = {
    query: vi.fn(async () => ({ rows: [] })),
  };
  const db = {
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
    tenantQuery: vi.fn(async () => ({ rows: [] })),
    userContextQuery: vi.fn(async () => ({ rows: [] })),
  };
  const registerJob = vi.fn();
  const service = new DormitoryService(
    db as unknown as DatabaseService,
    { registerJob } as never,
  );
  return { service, db, client, registerJob };
}

const baseAllocation = {
  id: 'dalc-1',
  allocationNumber: 'DALL-202612-0001',
  residentId: 'dres-1',
  startDate: '2026-12-01',
  endDate: null,
  billingCycle: 'daily',
  feeAmountPaise: 500,
  dueDay: 5,
  sacCode: null,
  gstRateBps: 0,
  taxInclusive: false,
};

describe('DormitoryService', () => {
  it('registers the recurring billing job on module init', () => {
    const { service, registerJob } = makeService();
    service.onModuleInit();
    expect(registerJob).toHaveBeenCalledWith(
      DORM_RECURRING_BILLING_JOB,
      expect.any(Function),
    );
  });

  it('builds daily and weekly gap charge plans', () => {
    const { service } = makeService();
    const plan = (
      service as unknown as {
        buildCycleChargePlan: (
          alloc: typeof baseAllocation,
          gapStart: string,
          throughDate: string,
        ) => Array<{ periodEnd: string; baseAmountPaise: number }>;
      }
    ).buildCycleChargePlan.bind(service);

    const daily = plan(
      { ...baseAllocation, billingCycle: 'daily' },
      '2026-12-02',
      '2026-12-04',
    );
    expect(daily).toHaveLength(1);
    expect(daily[0]?.baseAmountPaise).toBe(1500);
    expect(daily[0]?.periodEnd).toBe('2026-12-04');

    const weekly = plan(
      { ...baseAllocation, billingCycle: 'weekly', feeAmountPaise: 3000 },
      '2026-12-08',
      '2026-12-17',
    );
    expect(weekly).toHaveLength(2);
    expect(weekly.map((item) => item.baseAmountPaise)).toEqual([3000, 3000]);
  });

  it('prorates the final partial month in a monthly gap plan', () => {
    const { service } = makeService();
    const plan = (
      service as unknown as {
        buildCycleChargePlan: (
          alloc: typeof baseAllocation,
          gapStart: string,
          throughDate: string,
        ) => Array<{ baseAmountPaise: number; chargeType: string }>;
      }
    ).buildCycleChargePlan.bind(service);

    const items = plan(
      {
        ...baseAllocation,
        billingCycle: 'monthly',
        feeAmountPaise: 30000,
        endDate: '2027-01-15',
      },
      '2027-01-01',
      '2027-01-15',
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.chargeType).toBe('prorated_fee');
    expect(items[0]?.baseAmountPaise).toBe(14516);
  });

  it('requires explicit balance acknowledgement on move-out and posts settlement charges', async () => {
    const { service, client } = makeService();
    let inserted = false;
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return {
          rows: [
            {
              id: 'dalc-1',
              allocation_number: 'DALL-1',
              resident_id: 'dres-1',
              bed_id: 'dbed-1',
              start_date: '2026-12-01',
              end_date: '2026-12-01',
              billing_cycle: 'daily',
              fee_amount_paise: 500,
              due_day: 5,
              sac_code: null,
              gst_rate_bps: 0,
              tax_inclusive: false,
              status: 'active',
              notes: null,
            },
          ],
        };
      }
      if (text.includes('MAX(period_end)')) {
        return { rows: [{ coveredThrough: '2026-12-01' }] };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 1 }] };
      }
      if (text.includes('INSERT INTO dorm_fee_charges')) {
        inserted = true;
        return { rows: [] };
      }
      if (text.includes('"totalChargesPaise"')) {
        return {
          rows: [{ totalChargesPaise: 1500, totalPaymentsPaise: 0 }],
        };
      }
      if (text.includes('SELECT id, dorm_room_id FROM dorm_beds')) {
        return { rows: [{ id: 'dbed-1', dorm_room_id: 'droom-1' }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await expect(
      service.moveOutAllocation('org-1', 'dalc-1', {
        moveOutDate: '2026-12-03',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(inserted).toBe(true);

    await expect(
      service.moveOutAllocation('org-1', 'dalc-1', {
        moveOutDate: '2026-12-03',
        allowOutstandingBalance: true,
      }),
    ).resolves.toBeDefined();
  });
});
