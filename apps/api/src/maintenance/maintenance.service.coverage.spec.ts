import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { MaintenanceService } from './maintenance.service.js';

const ticketRow = {
  id: 'mnt-1',
  organizationId: 'org-1',
  ticketNumber: 'MNT-1',
  title: 'Fix leak',
  description: 'Kitchen sink',
  category: 'plumbing',
  priority: 'high',
  status: 'open',
  propertyId: 'prop-1',
  propertyName: 'Lake View',
  spaceId: null,
  spaceLabel: null,
  lodgeRoomId: null,
  dormBedId: null,
  businessId: null,
  businessName: null,
  reportedByType: 'staff',
  reportedById: null,
  reportedByName: null,
  vendorName: null,
  vendorPhone: null,
  estimatedCostPaise: '50000',
  actualCostPaise: '0',
  financeTransactionId: null,
  expensePostedAt: null,
  markCleanOnResolve: false,
  resolutionNotes: null,
  assignedAt: null,
  startedAt: null,
  resolvedAt: null,
  closedAt: null,
  cancelledAt: null,
  createdBy: 'user-1',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: '2026-01-02T00:00:00.000Z',
};

function setup(
  options: {
    tenantQuery?: (sql: string) => unknown;
    clientQuery?: (sql: string) => unknown;
  } = {},
) {
  const tenantQuery = vi.fn(async (_orgId: string, sql: string) => {
    if (options.tenantQuery) return options.tenantQuery(sql);
    return { rows: [ticketRow], rowCount: 1 };
  });
  const clientQuery = vi.fn(async (sql: string) => {
    if (options.clientQuery) return options.clientQuery(sql);
    return { rows: [], rowCount: 1 };
  });
  const db = {
    tenantQuery,
    tenantTransaction: vi.fn(
      async (
        _orgId: string,
        fn: (c: { query: typeof clientQuery }) => Promise<unknown>,
      ) => fn({ query: clientQuery }),
    ),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new MaintenanceService(
    db as unknown as DatabaseService,
    audit as unknown as AuditService,
  );
  return { service, db, audit, tenantQuery, clientQuery };
}

describe('MaintenanceService queries', () => {
  it('lists tickets applying every optional filter', async () => {
    const { service, tenantQuery } = setup();

    const result = await service.listTickets('org-1', {
      status: 'open',
      priority: 'high',
      category: 'plumbing',
      propertyId: 'prop-1',
      spaceId: 'space-1',
      search: ' leak ',
    } as never);

    expect(result).toHaveLength(1);
    expect(tenantQuery).toHaveBeenCalledWith(
      'org-1',
      expect.stringContaining('mt.status = $2'),
      ['org-1', 'open', 'high', 'plumbing', 'prop-1', 'space-1', '%leak%'],
    );
  });

  it('lists tickets without filters and ignores blank search', async () => {
    const { service, tenantQuery } = setup();
    await service.listTickets('org-1', { search: '   ' } as never);
    expect(tenantQuery).toHaveBeenCalledWith('org-1', expect.any(String), [
      'org-1',
    ]);
  });

  it('maps ticket rows and rejects missing tickets', async () => {
    const { service } = setup();
    const result = await service.getById('org-1', 'mnt-1');
    expect(result).toMatchObject({
      id: 'mnt-1',
      estimatedCostPaise: 50000,
      actualCostPaise: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      expensePostedAt: null,
    });

    const missing = setup({ tenantQuery: () => ({ rows: [] }) });
    await expect(missing.service.getById('org-1', 'mnt-404')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('MaintenanceService.createTicket', () => {
  it('creates an open ticket by default and reports the actor', async () => {
    const { service, clientQuery, audit } = setup();

    await service.createTicket(
      'org-1',
      {
        title: ' Fix leak ',
        description: '  ',
        markCleanOnResolve: true,
      } as never,
      'user-1',
    );

    const insert = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.maintenance_tickets'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining([
        'Fix leak',
        null,
        'general',
        'medium',
        'open',
        'staff',
        null,
        null,
        0,
        true,
        null,
        'user-1',
      ]),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'maintenance.ticket_created',
        actorUserId: 'user-1',
      }),
    );
  });

  it('assigns a vendor-reported ticket immediately', async () => {
    const { service, clientQuery } = setup();
    await service.createTicket(
      'org-1',
      {
        title: 'Fix AC',
        category: 'hvac',
        priority: 'urgent',
        vendorName: '  Cool Co ',
        vendorPhone: ' 999 ',
        estimatedCostPaise: 12000,
        propertyId: 'prop-1',
        spaceId: 'space-1',
        lodgeRoomId: 'room-1',
        dormBedId: 'bed-1',
        businessId: 'biz-1',
      } as never,
      'user-1',
      { type: 'tenant', id: 'tenant-1', name: 'Asha' },
    );

    const insert = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.maintenance_tickets'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining([
        'Fix AC',
        'hvac',
        'urgent',
        'assigned',
        'prop-1',
        'space-1',
        'room-1',
        'bed-1',
        'biz-1',
        'tenant',
        'tenant-1',
        'Asha',
        'Cool Co',
        '999',
        12000,
      ]),
    );
    expect(insert?.[1]?.[21]).toEqual(expect.any(String));
  });
});

describe('MaintenanceService.updateTicket', () => {
  it('rejects missing tickets and invalid transitions', async () => {
    const missing = setup({ clientQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.updateTicket('org-1', 'mnt-404', { status: 'open' }),
    ).rejects.toThrow(NotFoundException);

    const invalid = setup({
      clientQuery: (sql) =>
        sql.includes('SELECT id, status')
          ? {
              rows: [
                {
                  id: 'mnt-1',
                  status: 'closed',
                  lodge_room_id: null,
                  dorm_bed_id: null,
                  mark_clean_on_resolve: false,
                },
              ],
            }
          : { rows: [] },
    });
    await expect(
      invalid.service.updateTicket('org-1', 'mnt-1', { status: 'open' }),
    ).rejects.toThrow(ConflictException);
  });

  it('applies all fields and timestamp markers for each transition', async () => {
    for (const status of [
      'assigned',
      'in_progress',
      'resolved',
      'closed',
      'cancelled',
    ] as const) {
      const { service, clientQuery } = setup({
        clientQuery: (sql) =>
          sql.includes('SELECT id, status')
            ? {
                rows: [
                  {
                    id: 'mnt-1',
                    status: 'open',
                    lodge_room_id: null,
                    dorm_bed_id: null,
                    mark_clean_on_resolve: false,
                  },
                ],
              }
            : { rows: [] },
      });

      await service.updateTicket(
        'org-1',
        'mnt-1',
        {
          title: ' Updated ',
          description: '  ',
          category: 'electrical',
          priority: 'low',
          vendorName: ' ',
          vendorPhone: ' ',
          estimatedCostPaise: 100,
          actualCostPaise: 200,
          markCleanOnResolve: false,
          resolutionNotes: '  ',
          status,
        } as never,
        'user-1',
      );

      const update = clientQuery.mock.calls.find((call) =>
        String(call[0]).includes('UPDATE public.maintenance_tickets'),
      );
      const sql = String(update?.[0]);
      expect(sql).toContain('title = $1');
      expect(sql).toContain('status = $');
      expect(update?.[1]).toEqual(
        expect.arrayContaining([
          'Updated',
          null,
          'electrical',
          'low',
          null,
          null,
        ]),
      );
      if (status === 'assigned') expect(sql).toContain('assigned_at');
      if (status === 'in_progress') expect(sql).toContain('started_at');
      if (status === 'resolved') expect(sql).toContain('resolved_at');
      if (status === 'closed') expect(sql).toContain('closed_at');
      if (status === 'cancelled') expect(sql).toContain('cancelled_at');
    }
  });

  it('skips update query when no fields are provided', async () => {
    const { service, clientQuery } = setup({
      clientQuery: (sql) =>
        sql.includes('SELECT id, status')
          ? {
              rows: [
                {
                  id: 'mnt-1',
                  status: 'open',
                  lodge_room_id: null,
                  dorm_bed_id: null,
                  mark_clean_on_resolve: false,
                },
              ],
            }
          : { rows: [] },
    });

    await service.updateTicket('org-1', 'mnt-1', {} as never);
    expect(
      clientQuery.mock.calls.some((call) =>
        String(call[0]).includes('UPDATE public.maintenance_tickets'),
      ),
    ).toBe(false);
  });

  it('marks lodge rooms and dorm beds clean on resolve when configured', async () => {
    const { service, clientQuery } = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT id, status')) {
          return {
            rows: [
              {
                id: 'mnt-1',
                status: 'in_progress',
                lodge_room_id: 'room-1',
                dorm_bed_id: 'bed-1',
                mark_clean_on_resolve: true,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    await service.updateTicket('org-1', 'mnt-1', { status: 'resolved' });

    expect(
      clientQuery.mock.calls.some((call) =>
        String(call[0]).includes('UPDATE public.lodge_rooms'),
      ),
    ).toBe(true);
    expect(
      clientQuery.mock.calls.some((call) =>
        String(call[0]).includes('UPDATE public.dorm_beds'),
      ),
    ).toBe(true);
  });

  it('does not mark resources clean when the flag is disabled', async () => {
    const { service, clientQuery } = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT id, status')) {
          return {
            rows: [
              {
                id: 'mnt-1',
                status: 'in_progress',
                lodge_room_id: 'room-1',
                dorm_bed_id: 'bed-1',
                mark_clean_on_resolve: false,
              },
            ],
          };
        }
        return { rows: [] };
      },
    });

    await service.updateTicket('org-1', 'mnt-1', {
      status: 'resolved',
      markCleanOnResolve: false,
    });
    expect(
      clientQuery.mock.calls.some((call) =>
        String(call[0]).includes('UPDATE public.lodge_rooms'),
      ),
    ).toBe(false);
  });
});

describe('MaintenanceService.postExpenseToFinance', () => {
  const ticket = {
    id: 'mnt-1',
    ticket_number: 'MNT-1',
    title: 'Fix leak',
    property_id: 'prop-1',
    business_id: null,
    vendor_name: null,
    actual_cost_paise: '50000',
    finance_transaction_id: null,
  };

  it('rejects missing tickets, already posted tickets, and invalid amounts', async () => {
    const missing = setup({ clientQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.postExpenseToFinance('org-1', 'mnt-404', {
        financeAccountId: 'acc-1',
        amountPaise: 100,
      } as never),
    ).rejects.toThrow(NotFoundException);

    const posted = setup({
      clientQuery: (sql) =>
        sql.includes('FROM public.maintenance_tickets')
          ? { rows: [{ ...ticket, finance_transaction_id: 'fin-1' }] }
          : { rows: [] },
    });
    await expect(
      posted.service.postExpenseToFinance('org-1', 'mnt-1', {
        financeAccountId: 'acc-1',
        amountPaise: 100,
      } as never),
    ).rejects.toThrow(ConflictException);

    const zeroAmount = setup({
      clientQuery: (sql) =>
        sql.includes('FROM public.maintenance_tickets')
          ? { rows: [{ ...ticket, actual_cost_paise: 0 }] }
          : { rows: [] },
    });
    await expect(
      zeroAmount.service.postExpenseToFinance('org-1', 'mnt-1', {
        financeAccountId: 'acc-1',
      } as never),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects invalid finance accounts', async () => {
    const { service } = setup({
      clientQuery: (sql) => {
        if (sql.includes('FROM public.maintenance_tickets')) {
          return { rows: [ticket] };
        }
        return { rows: [] };
      },
    });
    await expect(
      service.postExpenseToFinance('org-1', 'mnt-1', {
        financeAccountId: 'acc-missing',
        amountPaise: 50000,
      } as never),
    ).rejects.toThrow(/invalid or archived/);
  });

  it('posts a finance transaction and updates the ticket', async () => {
    const { service, clientQuery, audit } = setup({
      clientQuery: (sql) => {
        if (sql.includes('FROM public.maintenance_tickets')) {
          return { rows: [ticket] };
        }
        if (sql.includes('FROM public.finance_accounts')) {
          return { rows: [{ id: 'acc-1' }] };
        }
        if (sql.includes('FROM public.finance_categories')) {
          return { rows: [{ id: 'cat-1' }] };
        }
        if (sql.includes('COUNT(*)::int')) {
          return { rows: [{ cnt: 4 }] };
        }
        return { rows: [], rowCount: 1 };
      },
    });

    await service.postExpenseToFinance(
      'org-1',
      'mnt-1',
      {
        financeAccountId: 'acc-1',
        amountPaise: 50000,
        referenceNumber: ' REF-1 ',
        notes: ' Paid ',
      } as never,
      'user-1',
    );

    const insert = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.finance_transactions'),
    );
    expect(insert?.[1]).toEqual(
      expect.arrayContaining([
        'acc-1',
        'cat-1',
        50000,
        'UPI',
        'Maintenance Vendor',
        'REF-1',
        'prop-1',
        'mnt-1',
        'user-1',
        'Paid',
      ]),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'maintenance.expense_posted' }),
    );
  });
});
