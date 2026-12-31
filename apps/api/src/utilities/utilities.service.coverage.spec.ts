import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { UtilitiesService } from './utilities.service.js';

const meterRow = {
  id: 'mtr-1',
  organizationId: 'org-1',
  meterCode: 'ELEC-1',
  meterType: 'electricity',
  unitLabel: 'kWh',
  targetType: 'space',
  spaceId: 'space-1',
  lodgeRoomId: null,
  dormBedId: null,
  targetLabel: 'Flat 101',
  ratePerUnitPaise: '800',
  fixedChargePaise: '0',
  initialReadingMilli: '0',
  lastReadingMilli: '100000',
  isActive: true,
  notes: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: '2026-01-02T00:00:00.000Z',
};

const readingRow = {
  id: 'utr-1',
  organizationId: 'org-1',
  meterId: 'mtr-1',
  meterCode: 'ELEC-1',
  meterType: 'electricity',
  unitLabel: 'kWh',
  targetType: 'space',
  targetLabel: 'Flat 101',
  periodStart: '2026-01-01',
  periodEnd: '2026-01-31',
  readingDate: '2026-01-31',
  previousReadingMilli: '100000',
  currentReadingMilli: '110000',
  consumptionMilli: '10000',
  ratePerUnitPaise: '800',
  fixedChargePaise: '0',
  amountPaise: '8000',
  status: 'recorded',
  billedChargeType: null,
  billedChargeId: null,
  billedAt: null,
  notes: null,
  recordedBy: null,
  createdAt: '2026-02-01T00:00:00.000Z',
  updatedAt: '2026-02-01T00:00:00.000Z',
};

function setup(
  options: {
    meterRow?: unknown | null;
    readingRow?: unknown | null;
    rowCount?: number;
    tenantQuery?: (sql: string) => unknown;
    clientQuery?: (sql: string) => unknown;
  } = {},
) {
  const meter = options.meterRow === undefined ? meterRow : options.meterRow;
  const reading =
    options.readingRow === undefined ? readingRow : options.readingRow;
  const db = {
    tenantQuery: vi.fn(async (_orgId: string, sql: string) => {
      if (options.tenantQuery) return options.tenantQuery(sql);
      if (sql.includes('FROM public.utility_readings')) {
        return { rows: reading ? [reading] : [] };
      }
      if (sql.includes('FROM public.utility_meters')) {
        return { rows: meter ? [meter] : [] };
      }
      return { rows: [], rowCount: options.rowCount ?? 1 };
    }),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: pg.PoolClient) => Promise<unknown>) =>
        fn({ query: client.query } as unknown as pg.PoolClient),
    ),
  };
  const client = {
    query: vi.fn(async (sql: string) => {
      if (options.clientQuery) return options.clientQuery(sql);
      return { rows: [], rowCount: 1 };
    }),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new UtilitiesService(
    db as unknown as DatabaseService,
    audit as unknown as AuditService,
  );
  return { service, db, client, audit };
}

describe('UtilitiesService meters', () => {
  it('lists meters with optional filters and maps numeric fields', async () => {
    const { service, db } = setup();

    const all = await service.listMeters('org-1', {} as never);
    expect(all[0]).toMatchObject({
      id: 'mtr-1',
      ratePerUnitPaise: 800,
      fixedChargePaise: 0,
      initialReadingMilli: 0,
      lastReadingMilli: 100000,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(db.tenantQuery).toHaveBeenLastCalledWith(
      'org-1',
      expect.not.stringContaining('meter_type = $2'),
      ['org-1'],
    );

    await service.listMeters('org-1', {
      meterType: 'electricity',
      targetType: 'space',
    } as never);
    expect(db.tenantQuery).toHaveBeenLastCalledWith(
      'org-1',
      expect.stringContaining('meter_type = $2'),
      ['org-1', 'electricity', 'space'],
    );
  });

  it('throws NotFound when a meter is missing', async () => {
    const { service } = setup({ meterRow: null });
    await expect(service.getMeterById('org-1', 'mtr-404')).rejects.toThrow(
      NotFoundException,
    );
  });

  it.each([
    [{ targetType: 'space' }, /spaceId is required/],
    [{ targetType: 'lodge_room' }, /lodgeRoomId is required/],
    [{ targetType: 'dorm_bed' }, /dormBedId is required/],
  ])('validates target identifiers for %o', async (target, message) => {
    const { service, db } = setup();
    await expect(
      service.createMeter('org-1', {
        meterCode: 'M1',
        meterType: 'electricity',
        ratePerUnitPaise: 100,
        ...target,
      } as never),
    ).rejects.toThrow(message);
    expect(db.tenantQuery).not.toHaveBeenCalled();
  });

  it.each([
    ['electricity', 'kWh'],
    ['water', 'kL'],
    ['gas', 'scm'],
    ['other', 'unit'],
  ])(
    'uses default unit %s -> %s when unitLabel omitted',
    async (meterType, unit) => {
      const { service, db } = setup();
      await service.createMeter('org-1', {
        meterCode: ' m1 ',
        meterType,
        targetType: 'space',
        spaceId: 'space-1',
        ratePerUnitPaise: 100,
      } as never);
      const insertCall = db.tenantQuery.mock.calls.find((call) =>
        String(call[1]).includes('INSERT INTO public.utility_meters'),
      );
      expect(insertCall?.[2]).toEqual(
        expect.arrayContaining(['M1', meterType, unit, 'space-1']),
      );
    },
  );

  it('maps conflict and propagates other creation errors', async () => {
    const conflict = setup({
      tenantQuery: (sql) => {
        if (sql.includes('INSERT INTO public.utility_meters')) {
          throw Object.assign(new Error('dup'), { code: '23505' });
        }
        return { rows: [] };
      },
    });
    await expect(
      conflict.service.createMeter('org-1', {
        meterCode: 'M1',
        meterType: 'water',
        targetType: 'space',
        spaceId: 'space-1',
        ratePerUnitPaise: 100,
      } as never),
    ).rejects.toThrow(ConflictException);

    const boom = setup({
      tenantQuery: (sql) => {
        if (sql.includes('INSERT INTO public.utility_meters')) {
          throw new Error('db down');
        }
        return { rows: [] };
      },
    });
    await expect(
      boom.service.createMeter('org-1', {
        meterCode: 'M1',
        meterType: 'water',
        targetType: 'space',
        spaceId: 'space-1',
        ratePerUnitPaise: 100,
      } as never),
    ).rejects.toThrow('db down');
  });

  it('records an audit event on successful meter creation', async () => {
    const { service, audit } = setup();
    await service.createMeter(
      'org-1',
      {
        meterCode: 'm2',
        meterType: 'gas',
        unitLabel: ' SCM ',
        targetType: 'space',
        spaceId: 'space-1',
        ratePerUnitPaise: 100,
        fixedChargePaise: 500,
        notes: '  ',
      } as never,
      'actor-1',
    );

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'utilities.meter_created',
        actorUserId: 'actor-1',
        metadata: {
          meterCode: 'M2',
          meterType: 'gas',
          targetType: 'space',
        },
      }),
    );
  });

  it('updates all provided fields and throws when no row is updated', async () => {
    const { service, db } = setup();
    await service.updateMeter('org-1', 'mtr-1', {
      ratePerUnitPaise: 900,
      fixedChargePaise: 200,
      unitLabel: ' kWh ',
      isActive: false,
      notes: '  ',
    } as never);

    const updateCall = db.tenantQuery.mock.calls.find((call) =>
      String(call[1]).includes('UPDATE public.utility_meters'),
    );
    expect(updateCall?.[1]).toContain('rate_per_unit_paise = $1');
    expect(updateCall?.[1]).toContain('notes = $5');
    expect(updateCall?.[2]).toEqual([
      900,
      200,
      'kWh',
      false,
      null,
      'org-1',
      'mtr-1',
    ]);

    const missing = setup({ rowCount: 0 });
    await expect(
      missing.service.updateMeter('org-1', 'mtr-404', {
        ratePerUnitPaise: 900,
      } as never),
    ).rejects.toThrow(NotFoundException);
  });

  it('returns the meter unchanged when update has no fields', async () => {
    const { service, db } = setup();
    await service.updateMeter('org-1', 'mtr-1', {} as never);
    expect(
      db.tenantQuery.mock.calls.some((call) =>
        String(call[1]).includes('UPDATE public.utility_meters'),
      ),
    ).toBe(false);
  });
});

describe('UtilitiesService readings', () => {
  it('lists readings with optional filters and maps numeric fields', async () => {
    const { service, db } = setup();

    const result = await service.listReadings('org-1', {
      meterId: 'mtr-1',
      status: 'recorded',
    } as never);
    expect(result[0]).toMatchObject({
      id: 'utr-1',
      consumptionMilli: 10000,
      amountPaise: 8000,
      billedAt: null,
    });
    expect(db.tenantQuery).toHaveBeenLastCalledWith(
      'org-1',
      expect.stringContaining('r.meter_id = $2'),
      ['org-1', 'mtr-1', 'recorded'],
    );

    await service.listReadings('org-1', {} as never);
    expect(db.tenantQuery).toHaveBeenLastCalledWith(
      'org-1',
      expect.not.stringContaining('r.meter_id = $2'),
      ['org-1'],
    );
  });

  it('throws NotFound when a reading is missing', async () => {
    const { service } = setup({ readingRow: null });
    await expect(service.getReadingById('org-1', 'utr-404')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects a reversed billing period before querying', async () => {
    const { service, db } = setup();
    await expect(
      service.recordReading('org-1', {
        meterId: 'mtr-1',
        periodStart: '2026-02-01',
        periodEnd: '2026-01-01',
        currentReadingMilli: 200000,
      } as never),
    ).rejects.toThrow(BadRequestException);
    expect(db.tenantTransaction).not.toHaveBeenCalled();
  });

  it('rejects missing, inactive, or decreasing meter readings', async () => {
    const missing = setup({
      clientQuery: (sql) =>
        sql.includes('FROM public.utility_meters')
          ? { rows: [] }
          : { rows: [] },
    });
    await expect(
      missing.service.recordReading('org-1', {
        meterId: 'mtr-404',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        currentReadingMilli: 200000,
      } as never),
    ).rejects.toThrow(NotFoundException);

    const inactive = setup({
      clientQuery: () => ({
        rows: [
          {
            id: 'mtr-1',
            last_reading_milli: 100000,
            rate_per_unit_paise: 800,
            fixed_charge_paise: 0,
            is_active: false,
          },
        ],
      }),
    });
    await expect(
      inactive.service.recordReading('org-1', {
        meterId: 'mtr-1',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        currentReadingMilli: 200000,
      } as never),
    ).rejects.toThrow(ConflictException);

    const decreasing = setup({
      clientQuery: () => ({
        rows: [
          {
            id: 'mtr-1',
            last_reading_milli: 300000,
            rate_per_unit_paise: 800,
            fixed_charge_paise: 0,
            is_active: true,
          },
        ],
      }),
    });
    await expect(
      decreasing.service.recordReading('org-1', {
        meterId: 'mtr-1',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        currentReadingMilli: 200000,
      } as never),
    ).rejects.toThrow(/cannot be less than previous/);
  });

  it('records a reading, updates the meter, and returns the mapped row', async () => {
    const { service, client } = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT id, last_reading_milli')) {
          return {
            rows: [
              {
                id: 'mtr-1',
                last_reading_milli: '100000',
                rate_per_unit_paise: '800',
                fixed_charge_paise: '0',
                is_active: true,
              },
            ],
          };
        }
        return { rows: [], rowCount: 1 };
      },
    });

    const result = await service.recordReading(
      'org-1',
      {
        meterId: 'mtr-1',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        currentReadingMilli: 110000,
        notes: '  ',
      } as never,
      'actor-1',
    );

    expect(result.id).toBe('utr-1');
    const insert = client.query.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.utility_readings'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining([10000, 800, 8000, null, 'actor-1']),
    );
  });

  it('maps duplicate reading errors to Conflict', async () => {
    const { service } = setup({
      clientQuery: () => {
        throw Object.assign(new Error('dup'), { code: '23505' });
      },
    });
    await expect(
      service.recordReading('org-1', {
        meterId: 'mtr-1',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        currentReadingMilli: 110000,
      } as never),
    ).rejects.toThrow(ConflictException);
  });

  it('propagates non-duplicate reading errors', async () => {
    const { service } = setup({
      clientQuery: () => {
        throw new Error('connection reset');
      },
    });
    await expect(
      service.recordReading('org-1', {
        meterId: 'mtr-1',
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        currentReadingMilli: 110000,
      } as never),
    ).rejects.toThrow('connection reset');
  });
});

describe('UtilitiesService billReading', () => {
  const billBase = {
    id: 'utr-1',
    meter_id: 'mtr-1',
    meter_code: 'ELEC-1',
    meter_type: 'electricity',
    unit_label: 'kWh',
    target_type: 'space',
    space_id: 'space-1',
    lodge_room_id: null,
    dorm_bed_id: null,
    period_start: '2026-01-01',
    period_end: '2026-01-31',
    consumption_milli: '10000',
    amount_paise: '8000',
    status: 'recorded',
  };

  function billSetup(
    reading: Record<string, unknown> | null,
    extra: (sql: string) => unknown = () => ({ rows: [] }),
  ) {
    return setup({
      clientQuery: (sql) => {
        if (sql.includes('FROM public.utility_readings r')) {
          return { rows: reading ? [reading] : [] };
        }
        return extra(sql);
      },
    });
  }

  it('rejects missing readings and already-billed readings', async () => {
    const missing = billSetup(null);
    await expect(
      missing.service.billReading('org-1', 'utr-404', {} as never),
    ).rejects.toThrow(NotFoundException);

    const billed = billSetup({ ...billBase, status: 'billed' });
    await expect(
      billed.service.billReading('org-1', 'utr-1', {} as never),
    ).rejects.toThrow(ConflictException);
  });

  it('bills a space reading against an explicit active lease', async () => {
    const { service, client, audit } = billSetup(billBase, (sql) =>
      sql.includes('FROM public.leases')
        ? { rows: [{ id: 'lease-1', tenant_id: 'tenant-1' }] }
        : { rows: [] },
    );

    const result = await service.billReading(
      'org-1',
      'utr-1',
      { leaseId: 'lease-1', dueDate: '2026-02-10' } as never,
      'actor-1',
    );

    expect(result.id).toBe('utr-1');
    const insert = client.query.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.rent_charges'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining([
        'lease-1',
        'tenant-1',
        '2026-02-10',
        8000,
        expect.stringContaining('ELECTRICITY meter ELEC-1'),
      ]),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'utilities.reading_billed',
        actorUserId: 'actor-1',
      }),
    );
  });

  it('rejects an inactive explicit lease and a space without an active lease', async () => {
    const invalidLease = billSetup(billBase, (sql) =>
      sql.includes('FROM public.leases') ? { rows: [] } : { rows: [] },
    );
    await expect(
      invalidLease.service.billReading('org-1', 'utr-1', {
        leaseId: 'lease-closed',
      } as never),
    ).rejects.toThrow('Selected lease is not active.');

    const noLease = billSetup(billBase);
    await expect(
      noLease.service.billReading('org-1', 'utr-1', {} as never),
    ).rejects.toThrow(/No active lease found/);

    const autoLease = billSetup(billBase, (sql) =>
      sql.includes('FROM public.lease_spaces')
        ? { rows: [{ id: 'lease-2', tenant_id: 'tenant-2' }] }
        : { rows: [] },
    );
    await autoLease.service.billReading('org-1', 'utr-1', {} as never);
    const insert = autoLease.client.query.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.rent_charges'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining(['lease-2', 'tenant-2']),
    );
  });

  it('bills a lodge reading against explicit or auto-detected reservations', async () => {
    const lodgeReading = {
      ...billBase,
      target_type: 'lodge_room',
      lodge_room_id: 'room-1',
    };

    const explicit = billSetup(lodgeReading, (sql) =>
      sql.includes('FROM public.lodge_reservations')
        ? { rows: [{ id: 'rsv-1', guest_id: 'guest-1' }] }
        : { rows: [] },
    );
    await explicit.service.billReading('org-1', 'utr-1', {
      reservationId: 'rsv-1',
    } as never);
    const insert = explicit.client.query.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.lodge_charges'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining(['rsv-1', 'guest-1', 8000]),
    );

    const invalid = billSetup(lodgeReading);
    await expect(
      invalid.service.billReading('org-1', 'utr-1', {
        reservationId: 'rsv-missing',
      } as never),
    ).rejects.toThrow('Selected lodge reservation is invalid.');

    await expect(
      invalid.service.billReading('org-1', 'utr-1', {} as never),
    ).rejects.toThrow(/No checked-in guest/);
  });

  it('bills a dorm reading against explicit or auto-detected allocations', async () => {
    const dormReading = {
      ...billBase,
      target_type: 'dorm_bed',
      dorm_bed_id: 'bed-1',
    };

    const explicit = billSetup(dormReading, (sql) =>
      sql.includes('FROM public.dorm_allocations')
        ? { rows: [{ id: 'alloc-1', resident_id: 'res-1' }] }
        : { rows: [] },
    );
    await explicit.service.billReading('org-1', 'utr-1', {
      allocationId: 'alloc-1',
    } as never);
    const insert = explicit.client.query.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.dorm_fee_charges'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining(['alloc-1', 'res-1', 8000]),
    );

    const invalid = billSetup(dormReading);
    await expect(
      invalid.service.billReading('org-1', 'utr-1', {
        allocationId: 'alloc-missing',
      } as never),
    ).rejects.toThrow('Selected dorm allocation is invalid.');

    await expect(
      invalid.service.billReading('org-1', 'utr-1', {} as never),
    ).rejects.toThrow(/No active resident allocation/);
  });

  it('defaults the due date to the period end', async () => {
    const { service, client } = billSetup(billBase, (sql) =>
      sql.includes('FROM public.lease_spaces')
        ? { rows: [{ id: 'lease-2', tenant_id: 'tenant-2' }] }
        : { rows: [] },
    );
    await service.billReading('org-1', 'utr-1', {} as never);
    const insert = client.query.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.rent_charges'),
    );
    expect(insert?.[1]).toContain('2026-01-31');
  });
});

describe('UtilitiesService.voidReading', () => {
  it('rejects missing and non-recorded readings', async () => {
    const missing = setup({
      clientQuery: (sql) =>
        sql.includes('SELECT id, meter_id, status')
          ? { rows: [] }
          : { rows: [] },
    });
    await expect(
      missing.service.voidReading('org-1', 'utr-404'),
    ).rejects.toThrow(NotFoundException);

    const billed = setup({
      clientQuery: () => ({
        rows: [{ id: 'utr-1', meter_id: 'mtr-1', status: 'billed' }],
      }),
    });
    await expect(billed.service.voidReading('org-1', 'utr-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('voids a reading and resets the meter to the latest remaining reading', async () => {
    const { service, client } = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT id, meter_id, status')) {
          return {
            rows: [{ id: 'utr-1', meter_id: 'mtr-1', status: 'recorded' }],
          };
        }
        if (sql.includes('SELECT MAX(current_reading_milli)')) {
          return { rows: [{ max_val: '110000' }] };
        }
        if (sql.includes('SELECT initial_reading_milli')) {
          return { rows: [{ initial_reading_milli: '1000' }] };
        }
        return { rows: [] };
      },
    });

    await service.voidReading('org-1', 'utr-1');

    const updates = client.query.mock.calls.filter((call) =>
      String(call[0]).includes('UPDATE public.utility_meters'),
    );
    expect(updates).toHaveLength(1);
    expect(updates[0][1]?.[0]).toBe(110000);
  });

  it('falls back to the initial reading when no remaining readings exist', async () => {
    const { service, client } = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT id, meter_id, status')) {
          return {
            rows: [{ id: 'utr-1', meter_id: 'mtr-1', status: 'recorded' }],
          };
        }
        if (sql.includes('SELECT MAX(current_reading_milli)')) {
          return { rows: [{ max_val: null }] };
        }
        if (sql.includes('SELECT initial_reading_milli')) {
          return { rows: [{ initial_reading_milli: '5000' }] };
        }
        return { rows: [] };
      },
    });

    await service.voidReading('org-1', 'utr-1');
    const update = client.query.mock.calls.find((call) =>
      String(call[0]).includes('UPDATE public.utility_meters'),
    );
    expect(update?.[1]?.[0]).toBe(5000);

    const noInitial = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT id, meter_id, status')) {
          return {
            rows: [{ id: 'utr-1', meter_id: 'mtr-1', status: 'recorded' }],
          };
        }
        return { rows: [] };
      },
    });
    await noInitial.service.voidReading('org-1', 'utr-1');
    const zeroUpdate = noInitial.client.query.mock.calls.find((call) =>
      String(call[0]).includes('UPDATE public.utility_meters'),
    );
    expect(zeroUpdate?.[1]?.[0]).toBe(0);
  });
});
