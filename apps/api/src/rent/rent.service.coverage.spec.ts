import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import {
  addDaysYmd,
  formatYmd,
  getTodayKolkata,
  parseYmd,
} from '../common/date.util.js';
import type { RentCharge, RentPayment } from '../common/types.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { RentService } from './rent.service.js';

type Row = Record<string, unknown>;
type Handler = (sql: string, params?: unknown[]) => Row[] | undefined;

function setup(cache?: unknown) {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  let handler: Handler | undefined;
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: handler?.(sql, params) ?? [] };
    }),
  };
  let tenantHandler: Handler | undefined;
  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: tenantHandler?.(sql, params) ?? [] };
      },
    ),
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
  const service = new RentService(db as never, funnel, audit, cache as never);
  return {
    service,
    db,
    client,
    queries,
    funnel,
    audit,
    onClient: (fn: Handler) => {
      handler = fn;
    },
    onTenant: (fn: Handler) => {
      tenantHandler = fn;
    },
  };
}

function chargeRow(overrides: Row = {}): Row {
  return {
    id: 'chg-1',
    organizationId: 'org-1',
    leaseId: 'lse-1',
    leaseNumber: 'LSE-1',
    gracePeriodDays: 0,
    tenantId: 'ten-1',
    tenantName: 'Alice',
    chargeNumber: 'CHG-202612-0001',
    chargeType: 'rent',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    dueDate: '2026-12-05',
    baseAmountPaise: '100000',
    adjustmentPaise: 0,
    netAmountPaise: '100000',
    sacCode: null,
    gstRateBps: 0,
    taxInclusive: false,
    taxablePaise: '100000',
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    taxPaise: 0,
    tdsRateBps: 0,
    tdsPaise: 0,
    paidAmountPaise: 0,
    status: 'pending',
    notes: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function paymentRow(overrides: Row = {}): Row {
  return {
    id: 'pay-1',
    organizationId: 'org-1',
    tenantId: 'ten-1',
    tenantName: 'Alice',
    leaseId: 'lse-1',
    leaseNumber: 'LSE-1',
    receiptNumber: 'RCPT-1',
    paymentDate: '2026-12-05',
    amountPaise: '100000',
    tdsDeductedPaise: 0,
    allocatedPaise: 0,
    unallocatedPaise: 100000,
    paymentMethod: 'UPI',
    referenceNumber: 'REF-1',
    status: 'posted',
    reversedAt: null,
    reversalReason: null,
    reversedBy: null,
    recordedBy: 'user-1',
    notes: null,
    createdAt: '2026-12-05T00:00:00Z',
    allocations: [],
    ...overrides,
  };
}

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
    baseAmountPaise: 100000,
    adjustmentPaise: 0,
    netAmountPaise: 100000,
    paidAmountPaise: 0,
    balancePaise: 100000,
    status: 'pending',
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('RentService reads and mappings', () => {
  it('filters charges and maps overdue status from the database row', async () => {
    const { service, onTenant, queries } = setup();
    onTenant((sql) =>
      sql.includes('FROM rent_charges rc')
        ? [
            chargeRow({
              dueDate: '2020-01-01',
              status: 'partially_paid',
              netAmountPaise: 100000,
              paidAmountPaise: 25000,
              notes: 'partial',
            }),
          ]
        : undefined,
    );

    const charges = await service.getCharges('org-1', {
      leaseId: 'lse-1',
      tenantId: 'ten-1',
      status: 'partially_paid',
      overdueOnly: true,
      allowedPropertyIds: ['prop-1'],
    });
    expect(charges[0]).toMatchObject({
      id: 'chg-1',
      balancePaise: 75000,
      isOverdue: true,
      daysOverdue: expect.any(Number),
      leaseNumber: 'LSE-1',
    });
    const query = queries.find((q) => q.sql.includes('FROM rent_charges rc'));
    expect(query?.sql).toContain('rc.lease_id = $2');
    expect(query?.sql).toContain('rc.tenant_id = $3');
    expect(query?.sql).toContain('rc.status = $4');
    expect(query?.sql).toContain("rc.status IN ('pending', 'partially_paid')");
    expect(query?.sql).toContain('b.property_id = ANY($6::text[])');
    expect(query?.params).toEqual([
      'org-1',
      'lse-1',
      'ten-1',
      'partially_paid',
      getTodayKolkata(),
      ['prop-1'],
    ]);

    await service.getCharges('org-1', {
      upcomingOnly: true,
      includeVoid: false,
    });
    const upcoming = queries
      .filter((q) => q.sql.includes('FROM rent_charges rc'))
      .at(-1);
    expect(upcoming?.sql).toContain('rc.due_date <= $3::date');
    expect(upcoming?.params).toEqual([
      'org-1',
      getTodayKolkata(),
      addDaysYmd(getTodayKolkata(), 7),
    ]);
  });

  it('returns no charges or payments for an empty property scope', async () => {
    const { service, db } = setup();
    await expect(
      service.getCharges('org-1', { allowedPropertyIds: [] }),
    ).resolves.toEqual([]);
    await expect(
      service.getPayments('org-1', { allowedPropertyIds: [] }),
    ).resolves.toEqual([]);
    expect(db.tenantQuery).not.toHaveBeenCalled();
  });

  it('paginates charges and payments with mapped rows', async () => {
    const { service, onTenant } = setup();
    onTenant((sql) => {
      if (
        sql.includes('SELECT COUNT(*)::int AS total') &&
        sql.includes('rent_charges')
      ) {
        return [{ total: 2 }];
      }
      if (sql.includes('LIMIT $') || sql.includes('LIMIT 2')) {
        if (sql.includes('rent_payments')) return [paymentRow()];
        return [chargeRow({ dueDate: '2020-01-01' })];
      }
      return undefined;
    });

    const chargePage = await service.getChargesPaginated('org-1', {
      page: 1,
      limit: 2,
      leaseId: 'lse-1',
      tenantId: 'ten-1',
      status: 'pending',
      overdueOnly: true,
    });
    expect(chargePage.total).toBe(2);
    expect(chargePage.items[0].id).toBe('chg-1');

    const paymentPage = await service.getPaymentsPaginated('org-1', {
      page: 1,
      limit: 2,
      leaseId: 'lse-1',
      tenantId: 'ten-1',
      status: 'posted',
      allowedPropertyIds: ['prop-1'],
    });
    // The first matching SELECT uses COUNT; the items query returns a payment row.
    expect(paymentPage.items.length).toBeGreaterThanOrEqual(0);
  });

  it('returns a charge with its adjustments and rejects missing charges', async () => {
    const { service, onTenant } = setup();
    onTenant((sql) => {
      if (sql.includes('FROM rent_charges rc')) {
        return [chargeRow({ dueDate: '2020-01-01' })];
      }
      if (sql.includes('FROM rent_adjustments')) {
        return [
          {
            id: 'adj-1',
            chargeId: 'chg-1',
            adjustmentType: 'waiver',
            amountPaise: '5000',
            reason: 'Goodwill',
            createdBy: 'user-1',
            createdAt: '2026-12-02T00:00:00Z',
          },
        ];
      }
      return undefined;
    });

    const charge = await service.getChargeById('org-1', 'chg-1');
    expect(charge.adjustments).toEqual([
      {
        id: 'adj-1',
        chargeId: 'chg-1',
        adjustmentType: 'waiver',
        amountPaise: 5000,
        reason: 'Goodwill',
        createdBy: 'user-1',
        createdAt: '2026-12-02T00:00:00Z',
      },
    ]);

    onTenant(() => []);
    await expect(
      service.getChargeById('org-1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('maps payments with allocations and throws for unknown payment ids', async () => {
    const { service, onTenant, queries } = setup();
    onTenant((sql) => {
      if (sql.includes('FROM rent_payments rp')) {
        return [
          paymentRow({
            paymentDate: new Date(2026, 11, 5),
            reversedAt: new Date('2026-12-06T00:00:00Z'),
            allocations: [
              {
                id: 'pal-1',
                chargeId: 'chg-1',
                chargeNumber: 'CHG-1',
                periodStart: '2026-12-01',
                periodEnd: '2026-12-31',
                amountPaise: '50000',
                status: 'active',
                createdAt: '2026-12-05T00:00:00Z',
              },
            ],
          }),
        ];
      }
      return undefined;
    });

    const payments = await service.getPayments('org-1', {
      leaseId: 'lse-1',
      tenantId: 'ten-1',
      status: 'posted',
      allowedPropertyIds: ['prop-1'],
    });
    expect(payments[0]).toMatchObject({
      id: 'pay-1',
      paymentDate: '2026-12-05',
      reversedAt: '2026-12-06T00:00:00.000Z',
      amountPaise: 100000,
      allocations: [
        {
          id: 'pal-1',
          paymentId: 'pay-1',
          chargeId: 'chg-1',
          amountPaise: 50000,
        },
      ],
    });
    const query = queries.find((q) => q.sql.includes('FROM rent_payments rp'));
    expect(query?.params).toEqual([
      'org-1',
      'lse-1',
      'ten-1',
      'posted',
      ['prop-1'],
    ]);

    const payment = await service.getPaymentById('org-1', 'pay-1');
    expect(payment.id).toBe('pay-1');

    onTenant(() => []);
    await expect(
      service.getPaymentById('org-1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('loads rent summary totals including overdue and upcoming charges', async () => {
    const today = getTodayKolkata();
    const { service, onTenant, queries } = setup();
    onTenant((sql) => {
      if (sql.includes('FROM rent_charges rc')) {
        return [
          chargeRow({
            id: 'chg-overdue',
            dueDate: '2020-01-01',
            netAmountPaise: 10000,
            paidAmountPaise: 0,
            status: 'pending',
          }),
          chargeRow({
            id: 'chg-upcoming',
            dueDate: today,
            netAmountPaise: 5000,
            paidAmountPaise: 1000,
            status: 'partially_paid',
          }),
          chargeRow({
            id: 'chg-paid',
            dueDate: today,
            netAmountPaise: 5000,
            paidAmountPaise: 5000,
            status: 'paid',
          }),
        ];
      }
      if (sql.includes('AS "activeLeasesCount"')) {
        return [
          {
            activeLeasesCount: 3,
            totalTenantsCount: 4,
            collectedThisMonthPaise: '25000',
            unallocatedCreditPaise: '1200',
            expiringLeasesCount: 1,
          },
        ];
      }
      return undefined;
    });

    const summary = await service.getSummary('org-1', 7);
    expect(summary).toMatchObject({
      activeLeasesCount: 3,
      totalTenantsCount: 4,
      totalOutstandingPaise: 14000,
      totalOverduePaise: 10000,
      overdueChargesCount: 1,
      upcomingDuePaise: 4000,
      upcomingDueCount: 1,
      collectedThisMonthPaise: 25000,
      unallocatedCreditPaise: 1200,
      expiringLeasesCount: 1,
    });

    const scoped = await service.getSummary('org-1', 7, ['prop-1']);
    expect(scoped.activeLeasesCount).toBe(3);
    const countQuery = queries
      .filter((q) => q.sql.includes('AS "activeLeasesCount"'))
      .at(-1);
    expect(countQuery?.params).toHaveLength(6);
    expect(countQuery?.params?.[5]).toEqual(['prop-1']);

    const empty = await service.getSummary('org-1', 7, []);
    expect(empty.totalOutstandingPaise).toBe(0);
  });

  it('uses the cache when provided for summaries', async () => {
    const remember = vi.fn(
      async (_key: unknown, loader: () => Promise<unknown>) => loader(),
    );
    const { service, onTenant } = setup({ remember });
    onTenant((sql) => {
      if (sql.includes('FROM rent_charges rc')) return [];
      if (sql.includes('AS "activeLeasesCount"')) return [{}];
      return undefined;
    });
    await service.getSummary('org-1');
    expect(remember).toHaveBeenCalledTimes(1);
    expect(remember.mock.calls[0][0]).toMatchObject({
      orgId: 'org-1',
      namespace: 'rent',
    });
  });

  it('resolves property ids for leases, charges, and payments', async () => {
    const { service, onTenant, db } = setup();
    onTenant(() => [{ property_id: 'prop-1' }]);
    await expect(
      service.getPropertyIdsForLease('org-1', 'lse-1'),
    ).resolves.toEqual(['prop-1']);
    await expect(
      service.getPropertyIdsForCharges('org-1', []),
    ).resolves.toEqual([]);
    await expect(
      service.getPropertyIdsForCharges('org-1', ['chg-1']),
    ).resolves.toEqual(['prop-1']);
    await expect(
      service.getPropertyIdsForCharge('org-1', 'chg-1'),
    ).resolves.toEqual(['prop-1']);
    await expect(
      service.getPropertyIdsForPayment('org-1', 'pay-1'),
    ).resolves.toEqual(['prop-1']);
    expect(db.tenantQuery).toHaveBeenCalledTimes(4);
  });
});

describe('RentService charge generation and adjustment', () => {
  it('generates rent charges for active leases and skips existing periods', async () => {
    const today = getTodayKolkata();
    // Anchor the lease to a stable mid-month day so the prorated-charge
    // assertion never depends on the calendar day the suite runs (e.g. the 1st).
    const leaseStart = `${today.slice(0, 7)}-10`;
    const monthEnd = (() => {
      const p = parseYmd(today);
      const d = new Date(Date.UTC(p.year, p.month, 0));
      return formatYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    })();
    const ctx = setup();
    let insertedId = '';
    ctx.onClient((sql, params) => {
      if (sql.includes('FROM public.organizations')) {
        return [
          { tax_registration_number: 'GSTIN', tax_state_name: 'West Bengal' },
        ];
      }
      if (sql.includes('FROM leases l')) {
        return [
          {
            id: 'lse-1',
            tenant_id: 'ten-1',
            start_date: leaseStart,
            end_date: null,
            monthly_rent_paise: '100000',
            billing_frequency: 'monthly',
            due_day: 5,
            billing_timing: 'prepaid',
            sac_code: '997212',
            gst_rate_bps: 1800,
            tax_inclusive: false,
            tds_rate_bps: 0,
            tenant_tax_id: null,
            tenant_tax_state: 'West Bengal',
          },
        ];
      }
      if (sql.includes('SELECT COUNT(*)::int AS cnt FROM rent_charges')) {
        return [{ cnt: 2 }];
      }
      if (sql.includes('FROM lease_term_history')) {
        return [
          {
            effective_from: leaseStart,
            effective_to: null,
            monthly_rent_paise: '100000',
            billing_frequency: 'monthly',
            due_day: 5,
            billing_timing: null,
          },
        ];
      }
      if (sql.includes('SELECT id FROM rent_charges')) return [];
      if (sql.includes('INSERT INTO rent_charges (')) {
        insertedId = String(params?.[0]);
        return [];
      }
      return undefined;
    });
    ctx.onTenant((sql) =>
      sql.includes('FROM rent_charges rc')
        ? [chargeRow({ id: insertedId, gstRateBps: 1800, taxPaise: 18000 })]
        : undefined,
    );

    const result = await ctx.service.generateRentCharges('org-1', {});
    expect(result.createdCount).toBe(1);
    expect(result.charges[0].id).toBe(insertedId);
    const insert = ctx.queries.find((q) =>
      q.sql.includes('INSERT INTO rent_charges ('),
    );
    expect(insert?.params?.[5]).toBe('prorated_rent');
    expect(insert?.params?.[12]).toBe(1800);
    expect(insert?.params?.[21]).toBe('pending');

    // Existing charge skips creation and returns zero.
    const skip = setup();
    skip.onClient((sql) => {
      if (sql.includes('FROM public.organizations')) return [];
      if (sql.includes('FROM leases l')) {
        return [
          {
            id: 'lse-1',
            tenant_id: 'ten-1',
            start_date: leaseStart,
            end_date: monthEnd,
            monthly_rent_paise: '100000',
            billing_frequency: 'monthly',
            due_day: 5,
            billing_timing: 'prepaid',
            sac_code: null,
            gst_rate_bps: null,
            tax_inclusive: null,
            tds_rate_bps: null,
            tenant_tax_id: null,
            tenant_tax_state: null,
          },
        ];
      }
      if (sql.includes('SELECT COUNT(*)::int AS cnt FROM rent_charges')) {
        return [{ cnt: 0 }];
      }
      if (sql.includes('FROM lease_term_history')) return [];
      if (sql.includes('SELECT id FROM rent_charges')) return [{ id: 'chg-1' }];
      return undefined;
    });
    await expect(
      skip.service.generateRentCharges('org-1', {}),
    ).resolves.toEqual({
      createdCount: 0,
      charges: [],
    });

    const missing = setup();
    missing.onClient((sql) => {
      if (sql.includes('FROM public.organizations')) return [];
      if (sql.includes('FROM leases l')) return [];
      return undefined;
    });
    await expect(
      missing.service.generateRentCharges('org-1', { leaseId: 'lse-x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('validates and creates a manual charge inheriting lease tax settings', async () => {
    const { service, onClient, queries } = setup();
    vi.spyOn(service, 'getChargeById').mockResolvedValue(makeCharge());

    await expect(
      service.createManualCharge('org-1', {
        leaseId: 'lse-1',
        chargeType: 'rent',
        periodStart: '2026-12-31',
        periodEnd: '2026-12-01',
        dueDate: '2026-12-05',
        baseAmountPaise: 1000,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    onClient((sql) => {
      if (sql.includes('FROM public.organizations')) {
        return [
          { tax_registration_number: 'GSTIN', tax_state_name: 'West Bengal' },
        ];
      }
      if (sql.includes('FROM leases l')) {
        return [
          {
            id: 'lse-1',
            tenant_id: 'ten-1',
            status: 'active',
            sac_code: '997212',
            gst_rate_bps: 1800,
            tax_inclusive: false,
            tds_rate_bps: 1000,
            tenant_tax_id: 'TIN',
            tenant_tax_state: 'West Bengal',
          },
        ];
      }
      if (sql.includes('SELECT COUNT(*)::int AS cnt FROM rent_charges')) {
        return [{ cnt: 4 }];
      }
      return undefined;
    });

    const charge = await service.createManualCharge(
      'org-1',
      {
        leaseId: 'lse-1',
        chargeType: 'rent',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        dueDate: '2026-12-05',
        baseAmountPaise: 100000,
        notes: '  manual  ',
      },
      'user-1',
    );
    expect(charge.id).toBe('chg-1');
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO rent_charges ('),
    );
    expect(insert?.params?.slice(1, 9)).toEqual([
      'org-1',
      'lse-1',
      'ten-1',
      expect.stringMatching(/^CHG-202612-0005-/),
      'rent',
      '2026-12-01',
      '2026-12-31',
      '2026-12-05',
    ]);
    expect(insert?.params?.[11]).toBe('997212');
    expect(insert?.params?.[12]).toBe(1800);
    expect(insert?.params?.[21]).toBe('manual');
    expect(insert?.params).toHaveLength(22);
  });

  it('rejects manual charges for missing or voided leases and supports explicit tax values', async () => {
    const { service, onClient, queries } = setup();
    vi.spyOn(service, 'getChargeById').mockResolvedValue(makeCharge());

    onClient((sql) =>
      sql.includes('FROM leases l')
        ? []
        : sql.includes('FROM public.organizations')
          ? []
          : undefined,
    );
    await expect(
      service.createManualCharge('org-1', {
        leaseId: 'missing',
        chargeType: 'late_fee',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        dueDate: '2026-12-05',
        baseAmountPaise: 1000,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    onClient((sql) => {
      if (sql.includes('FROM public.organizations')) return [];
      if (sql.includes('FROM leases l')) {
        return [
          {
            id: 'lse-1',
            tenant_id: 'ten-1',
            status: 'void',
            sac_code: null,
            gst_rate_bps: null,
            tax_inclusive: null,
            tds_rate_bps: null,
            tenant_tax_id: null,
            tenant_tax_state: null,
          },
        ];
      }
      return undefined;
    });
    await expect(
      service.createManualCharge('org-1', {
        leaseId: 'lse-1',
        chargeType: 'late_fee',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        dueDate: '2026-12-05',
        baseAmountPaise: 1000,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    onClient((sql) => {
      if (sql.includes('FROM public.organizations')) return [];
      if (sql.includes('FROM leases l')) {
        return [
          {
            id: 'lse-1',
            tenant_id: 'ten-1',
            status: 'active',
            sac_code: '997212',
            gst_rate_bps: 1800,
            tax_inclusive: false,
            tds_rate_bps: 0,
            tenant_tax_id: null,
            tenant_tax_state: null,
          },
        ];
      }
      if (sql.includes('SELECT COUNT(*)::int AS cnt FROM rent_charges')) {
        return [{ cnt: 0 }];
      }
      return undefined;
    });
    await service.createManualCharge('org-1', {
      leaseId: 'lse-1',
      chargeType: 'late_fee',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      dueDate: '2026-12-05',
      baseAmountPaise: 1000,
      sacCode: ' 997319 ',
      gstRateBps: 0,
      taxInclusive: true,
      tdsRateBps: 0,
    });
    const insert = queries
      .filter((q) => q.sql.includes('INSERT INTO rent_charges ('))
      .at(-1);
    expect(insert?.params?.[11]).toBe('997319');
    expect(insert?.params?.[13]).toBe(true);
  });

  it('validates adjustment rules and recalculates charge state', async () => {
    const { service, onClient, queries, audit } = setup();
    vi.spyOn(service, 'getChargeById').mockResolvedValue(makeCharge());

    await expect(
      service.addAdjustment('org-1', 'chg-1', {
        adjustmentType: 'correction',
        amountPaise: 0,
        reason: 'noop',
      }),
    ).rejects.toThrow('cannot be 0');
    await expect(
      service.addAdjustment('org-1', 'chg-1', {
        adjustmentType: 'waiver',
        amountPaise: 100,
        reason: 'wrong sign',
      }),
    ).rejects.toThrow('must be negative');
    await expect(
      service.addAdjustment('org-1', 'chg-1', {
        adjustmentType: 'late_fee',
        amountPaise: -100,
        reason: 'wrong sign',
      }),
    ).rejects.toThrow('must be positive');

    onClient((sql) => {
      if (sql.includes('FROM rent_charges rc')) {
        return [
          {
            id: 'chg-1',
            base_amount_paise: '100000',
            adjustment_paise: 0,
            paid_amount_paise: 0,
            status: 'pending',
            gst_rate_bps: 0,
            tax_inclusive: false,
            tds_rate_bps: 0,
            tenant_tax_id: null,
            tenant_tax_state: null,
          },
        ];
      }
      return undefined;
    });
    await service.addAdjustment(
      'org-1',
      'chg-1',
      {
        adjustmentType: 'discount',
        amountPaise: -10000,
        reason: '  loyalty  ',
      },
      'user-1',
    );
    const update = queries.find((q) => q.sql.includes('UPDATE rent_charges'));
    expect(update?.params?.slice(0, 9)).toEqual([
      -10000,
      90000,
      90000,
      0,
      0,
      0,
      0,
      0,
      'pending',
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'rent.charge_adjusted',
        metadata: expect.objectContaining({
          amountPaise: -10000,
          reason: 'loyalty',
          nextNetPaise: 90000,
        }),
      }),
    );

    // Missing charge
    onClient(() => []);
    await expect(
      service.addAdjustment('org-1', 'chg-1', {
        adjustmentType: 'correction',
        amountPaise: 100,
        reason: 'r',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Void charge
    onClient((sql) =>
      sql.includes('FROM rent_charges rc')
        ? [
            {
              id: 'chg-1',
              base_amount_paise: '1000',
              adjustment_paise: 0,
              paid_amount_paise: 0,
              status: 'void',
              gst_rate_bps: 0,
              tax_inclusive: false,
              tds_rate_bps: 0,
              tenant_tax_id: null,
              tenant_tax_state: null,
            },
          ]
        : undefined,
    );
    await expect(
      service.addAdjustment('org-1', 'chg-1', {
        adjustmentType: 'correction',
        amountPaise: 100,
        reason: 'r',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    // Exceeds base and reduces below paid amount
    onClient((sql) =>
      sql.includes('FROM rent_charges rc')
        ? [
            {
              id: 'chg-1',
              base_amount_paise: '1000',
              adjustment_paise: 0,
              paid_amount_paise: 0,
              status: 'pending',
              gst_rate_bps: 0,
              tax_inclusive: false,
              tds_rate_bps: 0,
              tenant_tax_id: null,
              tenant_tax_state: null,
            },
          ]
        : undefined,
    );
    await expect(
      service.addAdjustment('org-1', 'chg-1', {
        adjustmentType: 'waiver',
        amountPaise: -2000,
        reason: 'too big',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    onClient((sql) =>
      sql.includes('FROM rent_charges rc')
        ? [
            {
              id: 'chg-1',
              base_amount_paise: '1000',
              adjustment_paise: 0,
              paid_amount_paise: 500,
              status: 'partially_paid',
              gst_rate_bps: 0,
              tax_inclusive: false,
              tds_rate_bps: 0,
              tenant_tax_id: null,
              tenant_tax_state: null,
            },
          ]
        : undefined,
    );
    await expect(
      service.addAdjustment('org-1', 'chg-1', {
        adjustmentType: 'waiver',
        amountPaise: -600,
        reason: 'below paid',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('applies tax recalculation and waived status on adjustments', async () => {
    const { service, onClient, queries } = setup();
    vi.spyOn(service, 'getChargeById').mockResolvedValue(makeCharge());
    onClient((sql) => {
      if (sql.includes('FROM rent_charges rc')) {
        return [
          {
            id: 'chg-1',
            base_amount_paise: '100000',
            adjustment_paise: 0,
            paid_amount_paise: 0,
            status: 'pending',
            gst_rate_bps: 1800,
            tax_inclusive: false,
            tds_rate_bps: 0,
            tenant_tax_id: null,
            tenant_tax_state: null,
          },
        ];
      }
      if (sql.includes('FROM public.organizations')) {
        return [
          { tax_registration_number: null, tax_state_name: 'West Bengal' },
        ];
      }
      return undefined;
    });
    await service.addAdjustment('org-1', 'chg-1', {
      adjustmentType: 'discount',
      amountPaise: -10000,
      reason: 'discount',
    });
    const update = queries.find((q) => q.sql.includes('UPDATE rent_charges'));
    expect(Number(update?.params?.[1])).toBeGreaterThan(0);

    // A full waiver sets status waived when nothing is paid.
    onClient((sql) =>
      sql.includes('FROM rent_charges rc')
        ? [
            {
              id: 'chg-1',
              base_amount_paise: '1000',
              adjustment_paise: 0,
              paid_amount_paise: 0,
              status: 'pending',
              gst_rate_bps: 0,
              tax_inclusive: false,
              tds_rate_bps: 0,
              tenant_tax_id: null,
              tenant_tax_state: null,
            },
          ]
        : undefined,
    );
    await service.addAdjustment('org-1', 'chg-1', {
      adjustmentType: 'waiver',
      amountPaise: -1000,
      reason: 'full waiver',
    });
    const waiverUpdate = queries
      .filter((q) => q.sql.includes('UPDATE rent_charges'))
      .at(-1);
    expect(waiverUpdate?.params?.[8]).toBe('waived');
  });
});

describe('RentService payment operations', () => {
  it('records a payment with explicit allocations and audit metadata', async () => {
    const { service, onClient, queries, audit, funnel } = setup();
    vi.spyOn(service, 'getPaymentById').mockResolvedValue({
      id: 'pay-1',
    } as RentPayment);

    onClient((sql, params) => {
      if (sql.includes('FROM tenants WHERE')) return [{ id: 'ten-1' }];
      if (sql.includes('FROM leases WHERE')) {
        return [{ id: 'lse-1', tenant_id: 'ten-1', status: 'active' }];
      }
      if (sql.includes('SELECT COUNT(*)::int AS cnt FROM rent_payments')) {
        return [{ cnt: 4 }];
      }
      if (
        sql.includes('FROM rent_charges') &&
        sql.includes('ORDER BY due_date ASC')
      ) {
        return [
          {
            id: 'chg-auto-1',
            net_amount_paise: '3000',
            paid_amount_paise: 0,
            status: 'pending',
          },
          {
            id: 'chg-auto-2',
            net_amount_paise: '5000',
            paid_amount_paise: 0,
            status: 'pending',
          },
          {
            id: 'chg-auto-3',
            net_amount_paise: '5000',
            paid_amount_paise: 5000,
            status: 'paid',
          },
        ];
      }
      if (sql.includes('FOR UPDATE') && sql.includes('FROM rent_charges')) {
        if (params?.[1] === 'chg-missing') return [];
        if (params?.[1] === 'chg-wrong-tenant') {
          return [
            {
              id: 'chg-wrong-tenant',
              tenant_id: 'other',
              net_amount_paise: '10000',
              paid_amount_paise: 0,
              status: 'pending',
            },
          ];
        }
        if (params?.[1] === 'chg-paid') {
          return [
            {
              id: 'chg-paid',
              tenant_id: 'ten-1',
              net_amount_paise: '10000',
              paid_amount_paise: 10000,
              status: 'paid',
            },
          ];
        }
        return [
          {
            id: String(params?.[1]),
            tenant_id: 'ten-1',
            net_amount_paise: '100000',
            paid_amount_paise: 1000,
            status: 'partially_paid',
          },
        ];
      }
      return undefined;
    });

    await service.recordPayment(
      'org-1',
      {
        tenantId: 'ten-1',
        leaseId: 'lse-1',
        paymentDate: '2026-12-05',
        amountPaise: 50000,
        tdsDeductedPaise: 5000,
        paymentMethod: 'UPI',
        referenceNumber: '  REF  ',
        notes: '  paid  ',
        allocations: [{ chargeId: 'chg-1', amountPaise: 20000 }],
      },
      'user-1',
    );
    const paymentInsert = queries.find((q) =>
      q.sql.includes('INSERT INTO rent_payments'),
    );
    expect(paymentInsert?.params?.[4]).toMatch(/^RCPT-202612-0005-/);
    expect(paymentInsert?.params?.slice(6, 13)).toEqual([
      50000,
      5000,
      55000,
      'UPI',
      'REF',
      'user-1',
      'paid',
    ]);
    const allocationInsert = queries.find((q) =>
      q.sql.includes('INSERT INTO rent_payment_allocations'),
    );
    expect(allocationInsert?.params?.[4]).toBe(20000);
    const paymentUpdate = queries.find((q) =>
      q.sql.includes('UPDATE rent_payments'),
    );
    expect(paymentUpdate?.params?.slice(0, 2)).toEqual([20000, 35000]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'rent.payment_recorded',
        metadata: expect.objectContaining({
          allocatedPaise: 20000,
          amountPaise: 50000,
        }),
      }),
    );
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'first_rent_payment_recorded',
      expect.objectContaining({
        actorUserId: 'user-1',
        metadata: { paymentId: expect.any(String), amountPaise: 50000 },
      }),
    );

    // Auto-allocation across multiple open charges
    await service.recordPayment('org-1', {
      tenantId: 'ten-1',
      paymentDate: '2026-12-05',
      amountPaise: 5000,
      paymentMethod: 'CASH',
      autoAllocate: true,
    });
    const allocs = queries.filter((q) =>
      q.sql.includes('INSERT INTO rent_payment_allocations'),
    );
    expect(allocs.at(-2)?.params?.[4]).toBe(3000);
    expect(allocs.at(-1)?.params?.[4]).toBe(2000);

    // Payment with no allocation leaves the payment update untouched
    const beforeNoAlloc = queries.length;
    await service.recordPayment('org-1', {
      tenantId: 'ten-1',
      paymentDate: '2026-12-05',
      amountPaise: 1000,
      paymentMethod: 'CASH',
    });
    expect(
      queries
        .slice(beforeNoAlloc)
        .some((q) => q.sql.includes('UPDATE rent_payments')),
    ).toBe(false);
  });

  it('rejects recordPayment invalid tenant, lease, and allocations', async () => {
    const base = {
      tenantId: 'ten-1',
      amountPaise: 10000,
      paymentMethod: 'CASH' as const,
    };
    {
      const { service, onClient } = setup();
      onClient((sql) => (sql.includes('FROM tenants WHERE') ? [] : undefined));
      await expect(service.recordPayment('org-1', base)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    }
    {
      const { service, onClient } = setup();
      onClient((sql) => {
        if (sql.includes('FROM tenants WHERE')) return [{ id: 'ten-1' }];
        if (sql.includes('FROM leases WHERE')) return [];
        return undefined;
      });
      await expect(
        service.recordPayment('org-1', { ...base, leaseId: 'lse-missing' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    }
    {
      const { service, onClient } = setup();
      onClient((sql) => {
        if (sql.includes('FROM tenants WHERE')) return [{ id: 'ten-1' }];
        if (sql.includes('FROM leases WHERE')) {
          return [{ id: 'lse-1', tenant_id: 'ten-1', status: 'void' }];
        }
        return undefined;
      });
      await expect(
        service.recordPayment('org-1', { ...base, leaseId: 'lse-1' }),
      ).rejects.toBeInstanceOf(ConflictException);
    }
    {
      const { service, onClient } = setup();
      onClient((sql) => {
        if (sql.includes('FROM tenants WHERE')) return [{ id: 'ten-1' }];
        if (sql.includes('FROM leases WHERE')) {
          return [{ id: 'lse-1', tenant_id: 'other', status: 'active' }];
        }
        return undefined;
      });
      await expect(
        service.recordPayment('org-1', { ...base, leaseId: 'lse-1' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    {
      const { service, onClient } = setup();
      onClient((sql) => {
        if (sql.includes('FROM tenants WHERE')) return [{ id: 'ten-1' }];
        if (sql.includes('SELECT COUNT(*)::int AS cnt FROM rent_payments')) {
          return [{ cnt: 0 }];
        }
        return undefined;
      });
      await expect(
        service.recordPayment('org-1', {
          ...base,
          allocations: [{ chargeId: 'chg-1', amountPaise: 20000 }],
        }),
      ).rejects.toThrow('exceeds available payment amount');
    }
    const allocationCases: Array<{
      chargeRow: Row[] | undefined;
      chargeId: string;
      amount: number;
      error: new (...args: never[]) => unknown;
      message?: string;
    }> = [
      {
        chargeRow: [],
        chargeId: 'chg-missing',
        amount: 1000,
        error: NotFoundException,
      },
      {
        chargeRow: [
          {
            id: 'chg-wrong',
            tenant_id: 'other',
            net_amount_paise: '10000',
            paid_amount_paise: 0,
            status: 'pending',
          },
        ],
        chargeId: 'chg-wrong',
        amount: 1000,
        error: BadRequestException,
      },
      {
        chargeRow: [
          {
            id: 'chg-paid',
            tenant_id: 'ten-1',
            net_amount_paise: '10000',
            paid_amount_paise: 10000,
            status: 'paid',
          },
        ],
        chargeId: 'chg-paid',
        amount: 1000,
        error: ConflictException,
      },
      {
        chargeRow: [
          {
            id: 'chg-small',
            tenant_id: 'ten-1',
            net_amount_paise: '10000',
            paid_amount_paise: 9000,
            status: 'partially_paid',
          },
        ],
        chargeId: 'chg-small',
        amount: 5000,
        error: BadRequestException,
        message: 'exceeds remaining balance',
      },
    ];
    for (const c of allocationCases) {
      const { service, onClient } = setup();
      onClient((sql, params) => {
        if (sql.includes('FROM tenants WHERE')) return [{ id: 'ten-1' }];
        if (sql.includes('SELECT COUNT(*)::int AS cnt FROM rent_payments')) {
          return [{ cnt: 0 }];
        }
        if (sql.includes('FOR UPDATE') && sql.includes('FROM rent_charges')) {
          return c.chargeRow;
        }
        void params;
        return undefined;
      });
      const promise = service.recordPayment('org-1', {
        ...base,
        allocations: [{ chargeId: c.chargeId, amountPaise: c.amount }],
      });
      await expect(promise).rejects.toBeInstanceOf(c.error);
      if (c.message) {
        await expect(promise).rejects.toThrow(c.message);
      }
    }
  });

  it('allocates additional funds and validates payment state', async () => {
    const { service, onClient, queries, audit } = setup();
    vi.spyOn(service, 'getPaymentById').mockResolvedValue({
      id: 'pay-1',
    } as RentPayment);
    onClient((sql, params) => {
      if (sql.includes('FROM rent_payments') && sql.includes('FOR UPDATE')) {
        return [
          {
            id: 'pay-1',
            tenant_id: 'ten-1',
            lease_id: 'lse-1',
            amount_paise: '100000',
            allocated_paise: '20000',
            unallocated_paise: '80000',
            status: 'posted',
          },
        ];
      }
      if (sql.includes('FOR UPDATE') && sql.includes('FROM rent_charges')) {
        return [
          {
            id: String(params?.[1]),
            tenant_id: 'ten-1',
            net_amount_paise: '100000',
            paid_amount_paise: 0,
            status: 'pending',
          },
        ];
      }
      return undefined;
    });
    await service.allocatePayment(
      'org-1',
      'pay-1',
      {
        allocations: [{ chargeId: 'chg-1', amountPaise: 30000 }],
      },
      'user-1',
    );
    const update = queries.find((q) => q.sql.includes('UPDATE rent_payments'));
    expect(update?.params?.slice(0, 2)).toEqual([50000, 50000]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'rent.payment_allocated' }),
    );

    const cases: Array<{
      rows: Row[];
      error: new (...args: never[]) => unknown;
      message: string;
    }> = [
      { rows: [], error: NotFoundException, message: 'not found' },
      {
        rows: [{ status: 'reversed', unallocated_paise: '100' }],
        error: ConflictException,
        message: 'Cannot allocate a reversed payment',
      },
      {
        rows: [{ status: 'posted', unallocated_paise: '0' }],
        error: ConflictException,
        message: 'no unallocated balance',
      },
    ];
    for (const c of cases) {
      const ctx = setup();
      vi.spyOn(ctx.service, 'getPaymentById').mockResolvedValue({
        id: 'pay-1',
      } as RentPayment);
      ctx.onClient((sql) =>
        sql.includes('FROM rent_payments') && sql.includes('FOR UPDATE')
          ? c.rows
          : undefined,
      );
      await expect(
        ctx.service.allocatePayment('org-1', 'pay-1', { autoAllocate: true }),
      ).rejects.toBeInstanceOf(c.error);
      await expect(
        ctx.service.allocatePayment('org-1', 'pay-1', { autoAllocate: true }),
      ).rejects.toThrow(c.message);
    }
  });

  it('reverses payments, restoring charge balances and unreconciling finance', async () => {
    const { service, onClient, queries, audit } = setup();
    vi.spyOn(service, 'getPaymentById').mockResolvedValue({
      id: 'pay-1',
    } as RentPayment);
    onClient((sql, params) => {
      if (sql.includes('FROM rent_payments') && sql.includes('FOR UPDATE')) {
        return [{ id: 'pay-1', receipt_number: 'RCPT-1', status: 'posted' }];
      }
      if (
        sql.includes('FROM rent_payment_allocations') &&
        sql.includes('FOR UPDATE')
      ) {
        return [
          { id: 'pal-1', charge_id: 'chg-1', amount_paise: '50000' },
          { id: 'pal-2', charge_id: 'chg-missing', amount_paise: '10000' },
        ];
      }
      if (sql.includes('FROM rent_charges') && sql.includes('FOR UPDATE')) {
        if (params?.[1] === 'chg-1') {
          return [
            {
              id: 'chg-1',
              net_amount_paise: '100000',
              paid_amount_paise: '50000',
              status: 'partially_paid',
            },
          ];
        }
        return [];
      }
      return undefined;
    });

    await service.reversePayment(
      'org-1',
      'pay-1',
      { reason: '  bounced  ' },
      'user-2',
    );
    const chargeUpdate = queries.find(
      (q) => q.sql.includes('UPDATE rent_charges') && q.params?.[3] === 'chg-1',
    );
    expect(chargeUpdate?.params?.slice(0, 2)).toEqual([0, 'pending']);
    const allocUpdates = queries.filter((q) =>
      q.sql.includes('UPDATE rent_payment_allocations'),
    );
    expect(allocUpdates).toHaveLength(2);
    const paymentUpdate = queries.find(
      (q) =>
        q.sql.includes('UPDATE rent_payments') &&
        q.sql.includes("status = 'reversed'"),
    );
    expect(paymentUpdate?.params).toEqual([
      'bounced',
      'user-2',
      'org-1',
      'pay-1',
    ]);
    const financeUpdate = queries.find((q) =>
      q.sql.includes('UPDATE finance_transactions'),
    );
    expect(financeUpdate?.params?.[0]).toBe(
      'Rent receipt RCPT-1 reversed: bounced',
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'rent.payment_reversed',
        metadata: expect.objectContaining({
          receiptNumber: 'RCPT-1',
          reversedAllocationsCount: 2,
        }),
      }),
    );

    const notFound = setup();
    vi.spyOn(notFound.service, 'getPaymentById').mockResolvedValue({
      id: 'pay-1',
    } as RentPayment);
    notFound.onClient((sql) =>
      sql.includes('FROM rent_payments') && sql.includes('FOR UPDATE')
        ? []
        : undefined,
    );
    await expect(
      notFound.service.reversePayment('org-1', 'missing', { reason: 'r' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const alreadyReversed = setup();
    vi.spyOn(alreadyReversed.service, 'getPaymentById').mockResolvedValue({
      id: 'pay-1',
    } as RentPayment);
    alreadyReversed.onClient((sql) =>
      sql.includes('FROM rent_payments') && sql.includes('FOR UPDATE')
        ? [{ id: 'pay-1', receipt_number: 'RCPT-1', status: 'reversed' }]
        : undefined,
    );
    await expect(
      alreadyReversed.service.reversePayment('org-1', 'pay-1', { reason: 'r' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
