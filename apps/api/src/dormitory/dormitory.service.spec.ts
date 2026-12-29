import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import {
  DORM_RECURRING_BILLING_JOB,
  DormitoryService,
} from './dormitory.service.js';

function makeService() {
  const client = {
    query: vi.fn(
      async (
        _sql: string,
        _params?: unknown[],
      ): Promise<{ rows: unknown[] }> => ({
        rows: [],
      }),
    ),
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

interface BaseAllocation {
  id: string;
  allocationNumber: string;
  residentId: string;
  startDate: string;
  endDate: string | null;
  billingCycle: 'monthly' | 'weekly' | 'daily';
  feeAmountPaise: number;
  dueDay: number;
  sacCode: string | null;
  gstRateBps: number;
  taxInclusive: boolean;
}

const baseAllocation: BaseAllocation = {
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
          alloc: BaseAllocation,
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
    expect(weekly.map((item) => item.periodEnd)).toEqual([
      '2026-12-14',
      '2026-12-21',
    ]);

    const weeklyStub = plan(
      { ...baseAllocation, billingCycle: 'weekly', feeAmountPaise: 3000 },
      '2026-12-04',
      '2026-12-07',
    );
    expect(weeklyStub).toHaveLength(1);
    expect(weeklyStub[0]?.periodEnd).toBe('2026-12-07');
    expect(weeklyStub[0]?.baseAmountPaise).toBe(1714);
  });

  it('prorates the final partial month in a monthly gap plan', () => {
    const { service } = makeService();
    const plan = (
      service as unknown as {
        buildCycleChargePlan: (
          alloc: BaseAllocation,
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

  it('aligns initial coverage to paid weekly and monthly cycles', () => {
    const { service } = makeService();
    const helper = service as unknown as {
      deriveInitialPeriodEnd: (
        startDate: string,
        endDate: string | null,
        cycle: BaseAllocation['billingCycle'],
      ) => string;
      initialChargeUnits: (
        startDate: string,
        endDate: string | null,
        cycle: BaseAllocation['billingCycle'],
      ) => number;
    };

    expect(
      helper.deriveInitialPeriodEnd('2026-12-01', '2026-12-03', 'weekly'),
    ).toBe('2026-12-07');
    expect(
      helper.initialChargeUnits('2026-12-01', '2026-12-03', 'weekly'),
    ).toBe(1);
    expect(
      helper.deriveInitialPeriodEnd('2026-12-01', '2026-12-10', 'weekly'),
    ).toBe('2026-12-14');
    expect(
      helper.deriveInitialPeriodEnd('2026-01-10', '2026-01-20', 'monthly'),
    ).toBe('2026-01-31');
    expect(
      helper.deriveInitialPeriodEnd('2026-01-10', '2026-01-20', 'daily'),
    ).toBe('2026-01-20');
  });

  it('derives sane daily and weekly defaults from monthly bed rates', () => {
    const { service } = makeService();
    const getFee = (
      service as unknown as {
        defaultBedFeeForCycle: (
          cycle: BaseAllocation['billingCycle'],
          bed: {
            monthlyFeePaise: number;
            weeklyFeePaise: number;
            dailyFeePaise: number;
          },
        ) => number;
      }
    ).defaultBedFeeForCycle.bind(service);

    const monthlyOnly = {
      monthlyFeePaise: 600_000,
      weeklyFeePaise: 0,
      dailyFeePaise: 0,
    };
    expect(getFee('daily', monthlyOnly)).toBe(20_000);
    expect(getFee('weekly', monthlyOnly)).toBe(140_000);
    expect(
      getFee('weekly', {
        monthlyFeePaise: 600_000,
        weeklyFeePaise: 150_000,
        dailyFeePaise: 20_000,
      }),
    ).toBe(150_000);
  });

  it('finds uncovered date segments around existing charges and prior transfers', () => {
    const { service } = makeService();
    const findUncovered = (
      service as unknown as {
        findUncoveredSegments: (
          startDate: string,
          throughDate: string,
          intervals: Array<{ start: string; end: string }>,
          minStartDate?: string,
        ) => Array<{ start: string; end: string }>;
      }
    ).findUncoveredSegments.bind(service);

    expect(
      findUncovered('2026-12-01', '2026-12-07', [
        { start: '2026-12-01', end: '2026-12-01' },
        { start: '2026-12-03', end: '2026-12-04' },
        { start: '2026-12-06', end: '2026-12-06' },
      ]),
    ).toEqual([
      { start: '2026-12-02', end: '2026-12-02' },
      { start: '2026-12-05', end: '2026-12-05' },
      { start: '2026-12-07', end: '2026-12-07' },
    ]);

    expect(
      findUncovered('2026-12-05', '2027-01-05', [
        { start: '2026-12-01', end: '2026-12-31' },
      ]),
    ).toEqual([{ start: '2027-01-01', end: '2027-01-05' }]);

    expect(findUncovered('2026-12-01', '2026-12-10', [], '2026-12-05')).toEqual(
      [{ start: '2026-12-05', end: '2026-12-10' }],
    );
  });

  it('settles the old allocation and bills the new allocation on transfer', async () => {
    const { service, client } = makeService();
    const oldAllocation = {
      id: 'dalc-old',
      allocation_number: 'DALL-OLD',
      bed_id: 'dbed-1',
      resident_id: 'dres-1',
      start_date: '2026-12-01',
      end_date: '2026-12-10',
      billing_cycle: 'daily',
      fee_amount_paise: 500,
      security_deposit_paise: 0,
      deposit_paid_paise: 0,
      due_day: 5,
      sac_code: '996311',
      gst_rate_bps: 1200,
      tax_inclusive: true,
      status: 'active',
      notes: null,
    };
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [oldAllocation] };
      }
      if (text.includes('SELECT db.id, db.dorm_room_id')) {
        return {
          rows: [
            {
              id: 'dbed-2',
              dorm_room_id: 'droom-2',
              space_id: null,
              is_sellable: true,
              operational_status: 'available',
              housekeeping_status: 'clean',
              room_operational_status: 'available',
              room_housekeeping_status: 'clean',
              monthly_fee_paise: 0,
              weekly_fee_paise: 0,
              daily_fee_paise: 0,
              security_deposit_paise: 0,
            },
          ],
        };
      }
      if (text.includes('SELECT id, dorm_room_id FROM dorm_beds')) {
        return { rows: [{ id: 'dbed-1', dorm_room_id: 'droom-1' }] };
      }
      if (text.includes('allocation_chain')) {
        return {
          rows: [{ periodStart: '2026-12-01', periodEnd: '2026-12-04' }],
        };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.transferBed(
      'org-1',
      'dalc-old',
      {
        targetBedId: 'dbed-2',
        transferDate: '2026-12-05',
        reason: 'Bed change',
      },
      'user-1',
    );

    const allocInsert = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_allocations'),
    );
    expect(allocInsert).toBeTruthy();
    expect(allocInsert?.[1]).toContain('996311');
    expect(allocInsert?.[1]).toContain(1200);
    expect(allocInsert?.[1]).toContain(true);

    const chargeInserts = client.query.mock.calls.filter(([sql]) =>
      String(sql).includes('INSERT INTO dorm_fee_charges'),
    );
    expect(chargeInserts).toHaveLength(1);
    expect(chargeInserts[0]?.[1]).toEqual(
      expect.arrayContaining([
        '2026-12-05',
        '2026-12-10',
        '2026-12-05',
        '996311',
        1200,
        true,
      ]),
    );
  });

  it('does not rebill a prepaid period when a recurring charge is voided', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('allocation_chain')) {
        return {
          rows: [
            { periodStart: '2026-12-01', periodEnd: '2026-12-02' },
            { periodStart: '2026-12-04', periodEnd: '2026-12-05' },
          ],
        };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [] };
    });

    const items = await (
      service as unknown as {
        computeGapPlanInTx: (
          queryClient: unknown,
          orgId: string,
          alloc: BaseAllocation,
          throughDate: string,
        ) => Promise<{
          items: Array<{ periodStart: string; periodEnd: string }>;
        }>;
      }
    ).computeGapPlanInTx(
      client as never,
      'org-1',
      baseAllocation,
      '2026-12-05',
    );

    expect(items.items).toEqual([
      expect.objectContaining({
        periodStart: '2026-12-03',
        periodEnd: '2026-12-03',
      }),
    ]);
  });

  it('continues recurring billing after one allocation fails', async () => {
    const { service, db, client } = makeService();
    db.userContextQuery.mockResolvedValue({
      rows: [
        { organizationId: 'org-1', id: 'dalc-fail' },
        { organizationId: 'org-2', id: 'dalc-ok' },
      ],
    } as never);
    db.tenantTransaction
      .mockRejectedValueOnce(new Error('boom') as never)
      .mockImplementationOnce(
        async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
          fn(client),
      );
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return {
          rows: [
            {
              id: 'dalc-ok',
              allocation_number: 'DALL-OK',
              resident_id: 'dres-1',
              start_date: '2026-12-01',
              end_date: null,
              billing_cycle: 'monthly',
              fee_amount_paise: 30000,
              due_day: 5,
              sac_code: null,
              gst_rate_bps: 0,
              tax_inclusive: false,
              status: 'active',
            },
          ],
        };
      }
      if (text.includes('allocation_chain')) return { rows: [] };
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [] };
    });

    const result = await service.runRecurringBilling();

    expect(result).toEqual({
      allocationsScanned: 2,
      chargesCreated: 1,
      allocationsFailed: 1,
    });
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
      if (text.includes('allocation_chain')) {
        return {
          rows: [{ periodStart: '2026-12-01', periodEnd: '2026-12-01' }],
        };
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
