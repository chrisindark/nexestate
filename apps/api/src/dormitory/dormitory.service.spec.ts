import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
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
    const chargeInsert = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_fee_charges'),
    );
    expect(chargeInsert?.[1]).toEqual(
      expect.arrayContaining(['recurring_billing']),
    );
    const auditInsert = client.query.mock.calls.find(
      ([sql, params]) =>
        String(sql).includes('INSERT INTO dorm_allocation_audit_logs') &&
        params?.[3] === 'charge_added',
    );
    expect(auditInsert).toBeTruthy();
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

describe('DormitoryService amendment, revert move-in, and void charge', () => {
  function baseAllocRow(overrides: Record<string, unknown> = {}) {
    return {
      id: 'dalc-1',
      allocation_number: 'DORM-1',
      bed_id: 'dbed-1',
      resident_id: 'dres-1',
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      billing_cycle: 'monthly',
      fee_amount_paise: 500000,
      security_deposit_paise: 500000,
      due_day: 5,
      sac_code: '996311',
      gst_rate_bps: 0,
      tax_inclusive: false,
      status: 'active',
      checked_in_at: '2026-12-01T08:00:00.000Z',
      notes: null,
      ...overrides,
    };
  }

  it('blocks sensitive allocation edits when caller lacks manage access', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow({ status: 'reserved' })] };
      }
      return { rows: [] };
    });

    await expect(
      service.updateAllocation(
        'org-1',
        'dalc-1',
        { feeAmountPaise: 400000, reason: 'Corrected fee' },
        'user-staff',
        { canManage: false },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires a reason for sensitive allocation edits', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow({ status: 'reserved' })] };
      }
      return { rows: [] };
    });

    await expect(
      service.updateAllocation(
        'org-1',
        'dalc-1',
        { feeAmountPaise: 450000 },
        'user-mgr',
        { canManage: true },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks reducing the agreed deposit below the amount currently held', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM dorm_allocations')) {
        return {
          rows: [
            baseAllocRow({
              status: 'active',
              security_deposit_paise: 500000,
              deposit_paid_paise: 200000,
            }),
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.updateAllocation(
        'org-1',
        'dalc-1',
        { securityDepositPaise: 0, reason: 'Erase deposit target' },
        'user-mgr',
        { canManage: true },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('UPDATE dorm_allocations'),
      ),
    ).toBe(false);
  });

  it('allows audited deposit amendment on an active allocation when no deposit is held', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM dorm_allocations')) {
        return {
          rows: [
            baseAllocRow({
              status: 'active',
              security_deposit_paise: 500000,
              deposit_paid_paise: 0,
            }),
          ],
        };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.updateAllocation(
      'org-1',
      'dalc-1',
      { securityDepositPaise: 0, reason: 'Deposit waived by management' },
      'user-mgr',
      { canManage: true },
    );

    const updateCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE dorm_allocations'),
    );
    expect(updateCall?.[1]?.[5]).toBe(0);

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_allocation_audit_logs'),
    );
    const changes = JSON.parse(String(auditCall?.[1]?.[8])) as Record<
      string,
      unknown
    >;
    expect(changes.securityDepositPaise).toEqual({
      before: 500000,
      after: 0,
    });
    expect(changes.depositHeldPaiseAtChange).toBe(0);
    expect(changes.allocationStatusAtChange).toBe('active');
    expect(auditCall?.[1]?.[7]).toBe('Deposit waived by management');
  });

  it('blocks allocation billing edit when an existing bed fee charge already has payments applied', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow()] };
      }
      if (text.includes('FROM dorm_fee_charges')) {
        return {
          rows: [
            {
              id: 'dchg-1',
              status: 'partially_paid',
              paid_amount_paise: 100000,
              net_amount_paise: 500000,
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.updateAllocation(
        'org-1',
        'dalc-1',
        { feeAmountPaise: 450000, reason: 'Discount agreed' },
        'user-mgr',
        { canManage: true },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('voids pending bed fee, reposts amended charge, and records audit log', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow()] };
      }
      if (
        text.includes('FROM dorm_fee_charges') &&
        text.includes('paid_amount_paise')
      ) {
        return {
          rows: [
            {
              id: 'dchg-old',
              status: 'pending',
              paid_amount_paise: 0,
              net_amount_paise: 500000,
            },
          ],
        };
      }
      if (text.includes('SELECT net_amount_paise FROM dorm_fee_charges')) {
        return { rows: [{ net_amount_paise: 450000 }] };
      }
      if (text.includes('COUNT(*)::int AS cnt FROM dorm_fee_charges')) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.updateAllocation(
      'org-1',
      'dalc-1',
      { feeAmountPaise: 450000, reason: 'Corrected negotiated bed fee' },
      'user-mgr',
      { canManage: true },
    );

    const voidCall = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('UPDATE dorm_fee_charges') &&
        String(sql).includes("status = 'void'"),
    );
    expect(voidCall).toBeTruthy();
    expect(voidCall?.[1]?.[1]).toBe('user-mgr');

    const repostCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_fee_charges'),
    );
    expect(repostCall).toBeTruthy();
    expect(repostCall?.[1]).toEqual(
      expect.arrayContaining(['dchg-old', 'amendment']),
    );

    const auditCall = client.query.mock.calls.find(
      ([sql, params]) =>
        String(sql).includes('INSERT INTO dorm_allocation_audit_logs') &&
        params?.[3] === 'updated',
    );
    expect(auditCall).toBeTruthy();
  });

  it('preserves manual bed fee charges and reposts all covered cycles on amendment', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return {
          rows: [
            baseAllocRow({
              start_date: '2026-12-01',
              end_date: '2027-01-31',
            }),
          ],
        };
      }
      if (
        text.includes('FROM dorm_fee_charges') &&
        text.includes('paid_amount_paise')
      ) {
        return {
          rows: [
            {
              id: 'dchg-dec',
              status: 'pending',
              paid_amount_paise: 0,
              net_amount_paise: 500000,
              period_start: '2026-12-01',
              period_end: '2026-12-31',
            },
            {
              id: 'dchg-jan',
              status: 'pending',
              paid_amount_paise: 0,
              net_amount_paise: 500000,
              period_start: '2027-01-01',
              period_end: '2027-01-31',
            },
          ],
        };
      }
      if (text.includes('COUNT(*)::int AS cnt FROM dorm_fee_charges')) {
        return { rows: [{ cnt: 1 }] };
      }
      if (text.includes('COALESCE(SUM(net_amount_paise), 0)')) {
        return { rows: [{ totalPaise: 900000 }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.updateAllocation(
      'org-1',
      'dalc-1',
      { feeAmountPaise: 450000, reason: 'Corrected negotiated bed fee' },
      'user-mgr',
      { canManage: true },
    );

    const chargeQuery = client.query.mock.calls.find(([sql]) =>
      String(sql).includes(
        'SELECT id, status, paid_amount_paise, net_amount_paise, period_start, period_end',
      ),
    );
    expect(String(chargeQuery?.[0])).toContain(
      "COALESCE(source_event, '') <> 'manual'",
    );
    const voidCall = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('UPDATE dorm_fee_charges') &&
        String(sql).includes("status = 'void'"),
    );
    expect(String(voidCall?.[0])).toContain('void_covers_period = FALSE');

    const chargeInserts = client.query.mock.calls.filter(([sql]) =>
      String(sql).includes('INSERT INTO dorm_fee_charges'),
    );
    expect(chargeInserts).toHaveLength(2);
    for (const insert of chargeInserts) {
      expect(insert[1]).toEqual(expect.arrayContaining([450000, 'amendment']));
    }
    const auditUpdated = client.query.mock.calls.find(
      ([sql, params]) =>
        String(sql).includes('INSERT INTO dorm_allocation_audit_logs') &&
        params?.[3] === 'updated',
    );
    expect(auditUpdated).toBeTruthy();
    const changes = JSON.parse(String(auditUpdated?.[1]?.[8])) as {
      chargeAdjustment?: {
        repostedChargeIds?: string[];
        newTotalPaise?: number;
        deltaPaise?: number;
      };
    };
    expect(changes.chargeAdjustment?.repostedChargeIds).toHaveLength(2);
    expect(changes.chargeAdjustment?.newTotalPaise).toBe(900000);
    expect(changes.chargeAdjustment?.deltaPaise).toBe(-100000);
  });

  it('moves bed status and room syncs after the allocation update on active bed change', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow()] };
      }
      if (text.includes('SELECT db.id, db.dorm_room_id')) {
        return {
          rows: [
            {
              id: 'dbed-2',
              dorm_room_id: 'droom-2',
              space_id: 'space-2',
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
      if (text.includes('SELECT dorm_room_id FROM dorm_beds')) {
        return {
          rows: [
            {
              dorm_room_id: params?.[1] === 'dbed-1' ? 'droom-1' : 'droom-2',
            },
          ],
        };
      }
      if (
        text.includes(
          'SELECT space_id, operational_status, housekeeping_status',
        )
      ) {
        return {
          rows: [
            {
              space_id: 'space-1',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.updateAllocation(
      'org-1',
      'dalc-1',
      { bedId: 'dbed-2', reason: 'Moved resident to another bed' },
      'user-mgr',
      { canManage: true },
    );

    const calls = client.query.mock.calls;
    const allocationUpdateIndex = calls.findIndex(([sql]) =>
      String(sql).includes('UPDATE dorm_allocations'),
    );
    const oldBedUpdate = calls.find(
      ([sql]) =>
        String(sql).includes('UPDATE dorm_beds') &&
        String(sql).includes("operational_status = 'available'"),
    );
    expect(allocationUpdateIndex).toBeGreaterThanOrEqual(0);
    expect(String(oldBedUpdate?.[0])).toContain(
      "housekeeping_status = 'dirty'",
    );
    const firstSyncIndex = calls.findIndex(([sql]) =>
      String(sql).includes(
        'SELECT space_id, operational_status, housekeeping_status',
      ),
    );
    expect(firstSyncIndex).toBeGreaterThan(allocationUpdateIndex);
  });

  it('blocks revert move-in when post-move-in payments exist', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow()] };
      }
      if (text.includes('FROM dorm_payments')) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [{ cnt: 0 }] };
    });

    await expect(
      service.revertMoveInAllocation(
        'org-1',
        'dalc-1',
        { reason: 'Clicked move-in on wrong bed' },
        'user-mgr',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reverts accidental move-in without marking bed dirty and logs original timestamp', async () => {
    const { service, client } = makeService();
    const originalCheckedInAt = '2026-12-01T08:00:00.000Z';
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow({ checked_in_at: originalCheckedInAt })] };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 0 }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.revertMoveInAllocation(
      'org-1',
      'dalc-1',
      { reason: 'Clicked wrong bed by mistake' },
      'user-mgr',
    );

    const bedUpdate = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE dorm_beds'),
    );
    expect(bedUpdate).toBeTruthy();
    expect(String(bedUpdate?.[0])).not.toContain('housekeeping_status');

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_allocation_audit_logs'),
    );
    expect(auditCall).toBeTruthy();
    expect(auditCall?.[1]?.[3]).toBe('move_in_reverted');
    expect(String(auditCall?.[1]?.[8])).toContain(originalCheckedInAt);
  });

  it('uses the allocation creation baseline for directly-created active allocations on revert', async () => {
    const { service, client } = makeService();
    const createdAt = '2026-12-01T07:59:59.000Z';
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return {
          rows: [
            baseAllocRow({
              created_at: createdAt,
              checked_in_at: '2026-12-01T08:00:00.000Z',
            }),
          ],
        };
      }
      if (text.includes('FROM dorm_allocation_audit_logs')) {
        return {
          rows: [
            { action: 'created', created_at: createdAt, status: 'active' },
          ],
        };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 0 }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.revertMoveInAllocation(
      'org-1',
      'dalc-1',
      { reason: 'Created active allocation by mistake' },
      'user-mgr',
    );

    const postQueries = client.query.mock.calls.filter(([sql]) =>
      String(sql).includes('created_at > $3::timestamptz'),
    );
    expect(postQueries).toHaveLength(2);
    for (const [, params] of postQueries) {
      expect(params?.[2]).toBe(createdAt);
    }
    for (const [sql] of postQueries) {
      expect(String(sql)).not.toContain('INTERVAL');
    }
    const chargeQuery = postQueries.find(([sql]) =>
      String(sql).includes('FROM dorm_fee_charges'),
    );
    expect(String(chargeQuery?.[0])).not.toContain(
      "charge_type NOT IN ('bed_fee', 'prorated_fee')",
    );
  });

  it('blocks revert move-in when deposit held differs from amount held at move-in', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow()] };
      }
      if (text.includes('FROM dorm_allocation_audit_logs')) {
        return { rows: [] };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('baselineHeldPaise')) {
        return {
          rows: [{ baselineHeldPaise: '50000', currentHeldPaise: '200000' }],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.revertMoveInAllocation(
        'org-1',
        'dalc-1',
        { reason: 'Move-in entered on wrong bed' },
        'user-mgr',
      ),
    ).rejects.toThrow(/differs from the amount held at move-in/i);
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes("SET status = 'reserved'"),
      ),
    ).toBe(false);
  });

  it('allows revert move-in when deposit transactions net back to the move-in baseline', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return { rows: [baseAllocRow({ deposit_paid_paise: 50000 })] };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('baselineHeldPaise')) {
        return {
          rows: [{ baselineHeldPaise: '50000', currentHeldPaise: '50000' }],
        };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.revertMoveInAllocation(
      'org-1',
      'dalc-1',
      { reason: 'Deposit collected and refunded before correcting move-in' },
      'user-mgr',
    );

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_allocation_audit_logs'),
    );
    const changes = JSON.parse(String(auditCall?.[1]?.[8])) as Record<
      string,
      unknown
    >;
    expect(changes.depositHeldPaiseAtMoveIn).toBe(50000);
    expect(changes.depositHeldPaiseAtRevert).toBe(50000);
    expect(changes.nextStatus).toBe('reserved');
  });

  it('voids unpaid dorm fee charge with actor and rejects paid charges', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM dorm_fee_charges')) {
        return {
          rows: [
            {
              id: 'dchg-paid',
              allocation_id: 'dalc-1',
              charge_type: 'bed_fee',
              net_amount_paise: 500000,
              paid_amount_paise: 200000,
              status: 'partially_paid',
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.voidFeeCharge(
        'org-1',
        'dchg-paid',
        { reason: 'Duplicate charge' },
        'user-mgr',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM dorm_fee_charges')) {
        return {
          rows: [
            {
              id: 'dchg-unpaid',
              allocation_id: 'dalc-1',
              charge_type: 'mess_utility',
              net_amount_paise: 100000,
              paid_amount_paise: 0,
              status: 'pending',
            },
          ],
        };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await service.voidFeeCharge(
      'org-1',
      'dchg-unpaid',
      { reason: 'Posted in error' },
      'user-mgr',
    );
    const voidUpdate = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('UPDATE dorm_fee_charges') &&
        String(sql).includes("status = 'void'"),
    );
    expect(String(voidUpdate?.[0])).toContain(
      "void_covers_period = (charge_type IN ('bed_fee', 'prorated_fee'))",
    );
    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_allocation_audit_logs'),
    );
    expect(auditCall).toBeTruthy();
    expect(auditCall?.[1]?.[3]).toBe('charge_voided');

    await expect(
      service.voidFeeCharge(
        'org-1',
        'dchg-unpaid',
        { reason: '   x   ' },
        'user-mgr',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
