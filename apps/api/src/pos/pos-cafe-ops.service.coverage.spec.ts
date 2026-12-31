import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import { PosCafeOpsService } from './pos-cafe-ops.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'staff@example.com',
  fullName: 'Staff',
  role: 'authenticated',
};

function setup(
  options: {
    tenantQuery?: (sql: string) => unknown;
    clientQuery?: (sql: string) => unknown;
    userContextQuery?: (sql: string) => unknown;
  } = {},
) {
  const tenantQuery = vi.fn(async (_orgId: string, sql: string) => {
    if (options.tenantQuery) return options.tenantQuery(sql);
    return { rows: [], rowCount: 1 };
  });
  const clientQuery = vi.fn(async (sql: string) => {
    if (options.clientQuery) return options.clientQuery(sql);
    return { rows: [], rowCount: 1 };
  });
  const userContextQuery = vi.fn(async (_ctx: unknown, sql: string) => {
    if (options.userContextQuery) return options.userContextQuery(sql);
    return { rows: [] };
  });
  const db = {
    tenantQuery,
    userContextQuery,
    tenantTransaction: vi.fn(
      async (
        _orgId: string,
        fn: (c: { query: typeof clientQuery }) => Promise<unknown>,
      ) => fn({ query: clientQuery }),
    ),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new PosCafeOpsService(
    db as unknown as DatabaseService,
    audit as unknown as AuditService,
  );
  return { service, db, audit, tenantQuery, clientQuery, userContextQuery };
}

describe('PosCafeOpsService cash movements', () => {
  it('lists movements with normalized numbers and dates', async () => {
    const { service } = setup({
      tenantQuery: () => ({
        rows: [
          {
            id: 'pcm-1',
            amountPaise: '5000',
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ],
      }),
    });

    const result = await service.listCashMovements('org-1', 'biz-1', 'shift-1');
    expect(result[0]).toMatchObject({
      amountPaise: 5000,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('validates shift existence, status, and cash-out limits', async () => {
    const missing = setup({ clientQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.recordCashMovement('org-1', 'biz-1', 'shift-1', {
        direction: 'in',
        amountPaise: 100,
        reason: 'float',
      } as never),
    ).rejects.toThrow(NotFoundException);

    const closed = setup({
      clientQuery: () => ({
        rows: [{ status: 'CLOSED', expected_cash_paise: 1000 }],
      }),
    });
    await expect(
      closed.service.recordCashMovement('org-1', 'biz-1', 'shift-1', {
        direction: 'in',
        amountPaise: 100,
        reason: 'float',
      } as never),
    ).rejects.toThrow(ConflictException);

    const exceeds = setup({
      clientQuery: () => ({
        rows: [{ status: 'OPEN', expected_cash_paise: 1000 }],
      }),
    });
    await expect(
      exceeds.service.recordCashMovement('org-1', 'biz-1', 'shift-1', {
        direction: 'out',
        amountPaise: 2000,
        reason: 'drop',
      } as never),
    ).rejects.toThrow('Cash out amount exceeds expected drawer cash.');
  });

  it('records cash in and cash out movements and audits them', async () => {
    for (const direction of ['in', 'out'] as const) {
      const { service, clientQuery, audit } = setup({
        clientQuery: (sql) => {
          if (sql.includes('SELECT status, expected_cash_paise')) {
            return { rows: [{ status: 'OPEN', expected_cash_paise: 5000 }] };
          }
          if (sql.includes('INSERT INTO public.pos_cash_movements')) {
            return {
              rows: [
                {
                  id: 'pcm-1',
                  direction,
                  amountPaise: '500',
                  createdAt: new Date('2026-01-01T00:00:00.000Z'),
                },
              ],
            };
          }
          return { rows: [], rowCount: 1 };
        },
      });

      const result = await service.recordCashMovement(
        'org-1',
        'biz-1',
        'shift-1',
        { direction, amountPaise: 500, reason: '  float ' } as never,
        user,
      );

      expect(result.amountPaise).toBe(500);
      const update = clientQuery.mock.calls.find((call) =>
        String(call[0]).includes('UPDATE public.pos_shifts'),
      );
      expect(update?.[1]).toEqual([
        500,
        direction === 'in' ? 500 : -500,
        'shift-1',
      ]);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: `pos.shift.cash_${direction}` }),
      );
    }
  });
});

describe('PosCafeOpsService closeShiftWithDenominations', () => {
  it('rejects missing and already-closed shifts', async () => {
    const missing = setup({ clientQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.closeShiftWithDenominations('org-1', 'biz-1', 'shift-1', {
        counts: {},
      } as never),
    ).rejects.toThrow(NotFoundException);

    const closed = setup({
      clientQuery: () => ({
        rows: [{ status: 'CLOSED', expected_cash_paise: 0 }],
      }),
    });
    await expect(
      closed.service.closeShiftWithDenominations('org-1', 'biz-1', 'shift-1', {
        counts: {},
      } as never),
    ).rejects.toThrow('Shift is already closed.');
  });

  it('closes an open shift and returns variance details', async () => {
    const { service, clientQuery, audit } = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT status, expected_cash_paise')) {
          return { rows: [{ status: 'OPEN', expected_cash_paise: 1000000 }] };
        }
        return { rows: [], rowCount: 1 };
      },
    });

    const result = await service.closeShiftWithDenominations(
      'org-1',
      'biz-1',
      'shift-1',
      { counts: { '500': 20 }, closingNotes: '  ok ' } as never,
      user,
    );

    expect(result).toMatchObject({
      shiftId: 'shift-1',
      status: 'CLOSED',
      expectedCashPaise: 1000000,
      countedCashPaise: 1000000,
      variancePaise: 0,
    });
    const update = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('UPDATE public.pos_shifts'),
    );
    expect(update?.[1]).toEqual(
      expect.arrayContaining([1000000, 0, 'ok', 'user-1', 'shift-1']),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'pos.shift.closed_denominated' }),
    );
  });
});

describe('PosCafeOpsService dayparts and menu metadata', () => {
  it('updates, rejects empty updates, and deletes dayparts', async () => {
    const { service } = setup({
      tenantQuery: (sql) => {
        if (sql.includes('UPDATE public.business_dayparts')) {
          return { rows: [{ id: 'dp-1' }] };
        }
        if (sql.includes('DELETE FROM public.business_dayparts')) {
          return { rows: [], rowCount: 1 };
        }
        return { rows: [] };
      },
    });

    await expect(
      service.updateDaypart('org-1', 'biz-1', 'dp-1', {} as never),
    ).rejects.toThrow('No fields provided to update.');

    await expect(
      service.updateDaypart('org-1', 'biz-1', 'dp-1', {
        name: ' Morning ',
        startTime: '07:00',
        endTime: '11:00',
        isActive: true,
      } as never),
    ).resolves.toEqual({ id: 'dp-1' });

    await expect(
      service.deleteDaypart('org-1', 'biz-1', 'dp-1'),
    ).resolves.toEqual({ deleted: true });

    const missingUpdate = setup({ tenantQuery: () => ({ rows: [] }) });
    await expect(
      missingUpdate.service.updateDaypart('org-1', 'biz-1', 'dp-1', {
        name: 'X',
      } as never),
    ).rejects.toThrow(NotFoundException);

    const missingDelete = setup({
      tenantQuery: () => ({ rows: [], rowCount: 0 }),
    });
    await expect(
      missingDelete.service.deleteDaypart('org-1', 'biz-1', 'dp-1'),
    ).resolves.toEqual({ deleted: false });
  });

  it('updates menu metadata for products and otc items', async () => {
    for (const itemType of ['product', 'otc_item'] as const) {
      const { service, tenantQuery } = setup({
        tenantQuery: (sql) => {
          if (sql.includes('UPDATE public.')) {
            return { rows: [{ id: 'item-1' }] };
          }
          return { rows: [] };
        },
      });

      await service.updateMenuMetadata('org-1', 'biz-1', itemType, 'item-1', {
        diet: 'veg',
        prepNote: '  ',
        prepMinutes: 5,
        showOnMenu: true,
        spiceChoiceEnabled: false,
        daypartIds: ['dp-1'],
        foodTags: ['bestseller'],
      } as never);

      const update = tenantQuery.mock.calls.find((call) =>
        String(call[1]).includes('UPDATE public.'),
      );
      expect(String(update?.[1])).toContain(
        itemType === 'product' ? 'public.products' : 'public.otc_items',
      );
    }

    const empty = setup();
    await expect(
      empty.service.updateMenuMetadata(
        'org-1',
        'biz-1',
        'product',
        'p-1',
        {} as never,
      ),
    ).rejects.toThrow('No metadata fields provided.');

    const missing = setup({ tenantQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.updateMenuMetadata('org-1', 'biz-1', 'product', 'p-1', {
        diet: 'veg',
      } as never),
    ).rejects.toThrow(/not found/);
  });
});

describe('PosCafeOpsService service slots', () => {
  it('creates slots with defaults and explicit values', async () => {
    const { service, tenantQuery } = setup({
      tenantQuery: () => ({ rows: [{ id: 'slt-1' }] }),
    });

    await service.createServiceSlot('org-1', 'biz-1', {
      name: ' Table 1 ',
    } as never);
    const defaults = tenantQuery.mock.calls[0][2] as unknown[];
    expect(defaults).toEqual(
      expect.arrayContaining(['Table 1', 'dine_in', 4, 0]),
    );

    await service.createServiceSlot('org-1', 'biz-1', {
      name: 'Counter',
      slotType: 'takeaway',
      capacity: 2,
      sortOrder: 3,
    } as never);
    const explicit = tenantQuery.mock.calls[1][2] as unknown[];
    expect(explicit).toEqual(
      expect.arrayContaining(['Counter', 'takeaway', 2, 3]),
    );
  });

  it('updates slots and throws when missing', async () => {
    const { service, tenantQuery } = setup({
      tenantQuery: () => ({ rows: [{ id: 'slt-1' }] }),
    });

    await service.updateServiceSlot('org-1', 'biz-1', 'slt-1', {
      name: ' Table 2 ',
      status: 'occupied',
      isActive: false,
    } as never);
    const update = tenantQuery.mock.calls[0][1] as string;
    expect(update).toContain('name = $1');
    expect(update).toContain('status = $2');
    expect(update).toContain('is_active = $3');

    const missing = setup({ tenantQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.updateServiceSlot('org-1', 'biz-1', 'slt-1', {} as never),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('PosCafeOpsService kitchen tickets', () => {
  it('returns empty list when no tickets match', async () => {
    const { service } = setup({ tenantQuery: () => ({ rows: [] }) });
    await expect(service.listKitchenTickets('org-1', 'biz-1')).resolves.toEqual(
      [],
    );
  });

  it('lists tickets with their items and default active statuses', async () => {
    const { service, tenantQuery } = setup({
      tenantQuery: (sql) => {
        if (sql.includes('FROM public.kitchen_tickets')) {
          return {
            rows: [
              {
                id: 'kot-1',
                createdAt: new Date('2026-01-01T00:00:00.000Z'),
                preparingAt: null,
              },
            ],
          };
        }
        return {
          rows: [
            { id: 'koti-1', ticketId: 'kot-1', itemName: 'Tea' },
            { id: 'koti-2', ticketId: 'kot-2', itemName: 'Coffee' },
          ],
        };
      },
    });

    const result = await service.listKitchenTickets('org-1', 'biz-1');
    expect(result[0].createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(result[0].items).toEqual([
      { id: 'koti-1', ticketId: 'kot-1', itemName: 'Tea' },
    ]);
    expect(tenantQuery.mock.calls[0][2]).toEqual([
      'org-1',
      'biz-1',
      ['queued', 'preparing', 'ready'],
    ]);
  });

  it('fires a ticket with items, slot occupancy, and default kot number', async () => {
    const { service, clientQuery } = setup({
      tenantQuery: (sql) => {
        if (sql.includes('FROM public.kitchen_tickets')) {
          return {
            rows: [{ id: 'kot-new', createdAt: '2026-01-01T00:00:00.000Z' }],
          };
        }
        return {
          rows: [{ id: 'koti-1', ticketId: 'kot-new', itemName: 'Tea' }],
        };
      },
      clientQuery: (sql) => {
        if (sql.includes('COALESCE(MAX(kot_number)')) {
          return { rows: [] };
        }
        return { rows: [], rowCount: 1 };
      },
    });

    const result = await service.fireKitchenTicket(
      'org-1',
      'biz-1',
      {
        slotId: 'slt-1',
        items: [
          {
            itemName: ' Tea ',
            quantity: 2,
            prepNote: ' ',
            spiceLevel: ' ',
            customerNote: ' ',
          },
        ],
      } as never,
      user,
    );

    expect(result.id).toBe('kot-new');
    const ticketInsert = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.kitchen_tickets'),
    );
    expect(ticketInsert?.[1]).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^kot-/),
        1,
        'T-001',
        'takeaway',
      ]),
    );
    expect(
      clientQuery.mock.calls.some((call) =>
        String(call[0]).includes("SET status = 'occupied'"),
      ),
    ).toBe(true);
  });

  it('throws NotFound when the fired ticket cannot be reloaded', async () => {
    const { service } = setup({
      tenantQuery: () => ({ rows: [] }),
    });
    await expect(
      service.fireKitchenTicket('org-1', 'biz-1', {
        items: [{ itemName: 'Tea', quantity: 1 }],
      } as never),
    ).rejects.toThrow(NotFoundException);
  });

  it('validates kitchen ticket transitions and releases slots', async () => {
    const missing = setup({ clientQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.updateKitchenTicketStatus(
        'org-1',
        'biz-1',
        'kot-1',
        'ready',
      ),
    ).rejects.toThrow(NotFoundException);

    const invalid = setup({
      clientQuery: (sql) => {
        if (sql.includes('SELECT status, slot_id')) {
          return { rows: [{ status: 'queued', slot_id: null }] };
        }
        return { rows: [] };
      },
    });
    await expect(
      invalid.service.updateKitchenTicketStatus(
        'org-1',
        'biz-1',
        'kot-1',
        'ready',
      ),
    ).rejects.toThrow(ConflictException);

    for (const [from, to] of [
      ['queued', 'preparing'],
      ['preparing', 'ready'],
      ['ready', 'served'],
      ['queued', 'cancelled'],
    ] as const) {
      const { service, clientQuery } = setup({
        tenantQuery: (sql) =>
          sql.includes('FROM public.kitchen_tickets')
            ? { rows: [{ id: 'kot-1', createdAt: '2026-01-01' }] }
            : { rows: [] },
        clientQuery: (sql) => {
          if (sql.includes('SELECT status, slot_id')) {
            return { rows: [{ status: from, slot_id: 'slt-1' }] };
          }
          return { rows: [], rowCount: 1 };
        },
      });

      await service.updateKitchenTicketStatus('org-1', 'biz-1', 'kot-1', to);
      const update = clientQuery.mock.calls.find((call) =>
        String(call[0]).includes('UPDATE public.kitchen_tickets'),
      );
      expect(update?.[1]?.[0]).toBe(to);
      const releasesSlot = clientQuery.mock.calls.some((call) =>
        String(call[0]).includes('UPDATE public.pos_service_slots'),
      );
      expect(releasesSlot).toBe(to === 'served' || to === 'cancelled');
    }
  });
});

describe('PosCafeOpsService.previewBillSplit', () => {
  it('splits by weights or evenly and validates inputs', () => {
    const { service } = setup();

    expect(
      service.previewBillSplit({
        subtotalPaise: 10000,
        taxPaise: 0,
        discountPaise: 0,
        weights: [1, 1],
      } as never),
    ).toHaveLength(2);

    expect(
      service.previewBillSplit({
        subtotalPaise: 10000,
        taxPaise: 0,
        discountPaise: 0,
        sharesCount: 2,
      } as never),
    ).toHaveLength(2);

    expect(() =>
      service.previewBillSplit({
        subtotalPaise: 10000,
        taxPaise: 0,
        discountPaise: 0,
        sharesCount: 1,
      } as never),
    ).toThrow(BadRequestException);
  });
});

describe('PosCafeOpsService.getPublicMenu', () => {
  it('throws NotFound when the business lookup is empty', async () => {
    const { service } = setup();
    await expect(service.getPublicMenu('biz-1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('builds the menu with daypart availability and invalid-timezone fallback', async () => {
    const { service, userContextQuery } = setup({
      userContextQuery: () => ({
        rows: [
          {
            id: 'biz-1',
            organization_id: 'org-1',
            name: 'Cafe',
            business_type: 'restaurant',
            default_currency: 'INR',
            timezone: 'Invalid/Zone',
            locale: 'en-IN',
          },
        ],
      }),
      tenantQuery: (sql) => {
        if (sql.includes('FROM public.business_dayparts')) {
          return {
            rows: [
              {
                id: 'dp-1',
                startTime: '00:00',
                endTime: '23:59',
              },
              {
                id: 'dp-2',
                startTime: '00:00',
                endTime: '00:00',
              },
            ],
          };
        }
        if (sql.includes('FROM public.otc_items')) {
          return {
            rows: [
              { id: 'otc-1', pricePaise: '5000', daypartIds: [] },
              { id: 'otc-2', pricePaise: '6000', daypartIds: ['dp-1'] },
              { id: 'otc-3', pricePaise: '7000', daypartIds: ['dp-2'] },
            ],
          };
        }
        if (sql.includes('FROM public.products')) {
          return {
            rows: [{ id: 'prod-1', pricePaise: '10000', daypartIds: ['dp-1'] }],
          };
        }
        return { rows: [] };
      },
    });

    const menu = await service.getPublicMenu('biz-1');

    expect(menu.currentTimeLocal).toBe('12:00');
    expect(menu.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'otc-1',
          source: 'menu_item',
          availableNow: true,
        }),
        expect.objectContaining({ id: 'otc-2', availableNow: true }),
        expect.objectContaining({ id: 'otc-3', availableNow: false }),
        expect.objectContaining({
          id: 'prod-1',
          source: 'product',
          availableNow: true,
        }),
      ]),
    );
    expect(userContextQuery).toHaveBeenCalledWith(
      {},
      expect.stringContaining('lookup_public_cafe_business'),
      ['biz-1'],
    );
  });
});

describe('PosCafeOpsService.chargeOrderToLodgeFolio', () => {
  const order = {
    id: 'ord-1',
    order_number: 'ORD-1',
    total_paise: '11800',
    tax_paise: '1800',
    status: 'COMPLETED',
    lodge_charge_id: null,
  };
  const reservation = {
    id: 'rsv-1',
    guest_id: 'guest-1',
    reservation_number: 'RSV-1',
    status: 'checked_in',
  };

  it('validates order state and reservation status', async () => {
    const missing = setup({ clientQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.chargeOrderToLodgeFolio('org-1', 'biz-1', 'ord-1', {
        reservationId: 'rsv-1',
      } as never),
    ).rejects.toThrow(NotFoundException);

    const notCompleted = setup({
      clientQuery: (sql) =>
        sql.includes('FROM public.sales_orders')
          ? { rows: [{ ...order, status: 'PENDING' }] }
          : { rows: [] },
    });
    await expect(
      notCompleted.service.chargeOrderToLodgeFolio('org-1', 'biz-1', 'ord-1', {
        reservationId: 'rsv-1',
      } as never),
    ).rejects.toThrow(ConflictException);

    const already = setup({
      clientQuery: (sql) =>
        sql.includes('FROM public.sales_orders')
          ? { rows: [{ ...order, lodge_charge_id: 'lchg-1' }] }
          : { rows: [] },
    });
    await expect(
      already.service.chargeOrderToLodgeFolio('org-1', 'biz-1', 'ord-1', {
        reservationId: 'rsv-1',
      } as never),
    ).rejects.toThrow('already charged');

    const badReservation = setup({
      clientQuery: (sql) => {
        if (sql.includes('FROM public.sales_orders')) return { rows: [order] };
        return { rows: [] };
      },
    });
    await expect(
      badReservation.service.chargeOrderToLodgeFolio(
        'org-1',
        'biz-1',
        'ord-1',
        {
          reservationId: 'rsv-1',
        } as never,
      ),
    ).rejects.toThrow('must be checked in');
  });

  it('posts intrastate and interstate folio charges with correct tax split', async () => {
    const run = async (guestState: string, orgState: string) => {
      const harness = setup({
        clientQuery: (sql) => {
          if (sql.includes('FROM public.sales_orders'))
            return { rows: [order] };
          if (sql.includes('FROM public.lodge_reservations')) {
            return { rows: [reservation] };
          }
          if (sql.includes('FROM public.lodge_guests')) {
            return { rows: [{ tax_id: 'gst-g', tax_state_name: guestState }] };
          }
          if (sql.includes('FROM public.organizations')) {
            return {
              rows: [
                { tax_registration_number: 'gst-o', tax_state_name: orgState },
              ],
            };
          }
          return { rows: [], rowCount: 1 };
        },
      });
      const result = await harness.service.chargeOrderToLodgeFolio(
        'org-1',
        'biz-1',
        'ord-1',
        { reservationId: 'rsv-1' } as never,
        user,
      );
      const insert = harness.clientQuery.mock.calls.find((call) =>
        String(call[0]).includes('INSERT INTO public.lodge_charges'),
      );
      return { result, params: insert?.[1] as unknown[] };
    };

    const intra = await run('West Bengal', 'West Bengal');
    expect(intra.result.amountPaise).toBe(11800);
    // cgst, sgst, igst at indices 9, 10, 11
    expect(intra.params.slice(9, 12)).toEqual([900, 900, 0]);

    const inter = await run('Maharashtra', 'West Bengal');
    expect(inter.params.slice(9, 12)).toEqual([0, 0, 1800]);
  });
});

describe('PosCafeOpsService.correctOrderPayment', () => {
  const order = {
    id: 'ord-1',
    order_number: 'ORD-1',
    payment_method: 'cash',
    total_paise: '5000',
    status: 'COMPLETED',
  };

  it('validates order state and duplicate method', async () => {
    const missing = setup({ clientQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.correctOrderPayment('org-1', 'biz-1', 'ord-1', {
        newPaymentMethod: 'upi',
        reason: 'mistake',
      } as never),
    ).rejects.toThrow(NotFoundException);

    const notCompleted = setup({
      clientQuery: (sql) =>
        sql.includes('FROM public.sales_orders')
          ? { rows: [{ ...order, status: 'VOID' }] }
          : { rows: [] },
    });
    await expect(
      notCompleted.service.correctOrderPayment('org-1', 'biz-1', 'ord-1', {
        newPaymentMethod: 'upi',
        reason: 'mistake',
      } as never),
    ).rejects.toThrow(ConflictException);

    const same = setup({
      clientQuery: (sql) =>
        sql.includes('FROM public.sales_orders')
          ? { rows: [order] }
          : { rows: [] },
    });
    await expect(
      same.service.correctOrderPayment('org-1', 'biz-1', 'ord-1', {
        newPaymentMethod: 'cash',
        reason: 'mistake',
      } as never),
    ).rejects.toThrow(BadRequestException);
  });

  it('corrects payment without an existing finance transaction', async () => {
    const { service, clientQuery } = setup({
      clientQuery: (sql) => {
        if (sql.includes('FROM public.sales_orders')) return { rows: [order] };
        return { rows: [] };
      },
    });

    const result = await service.correctOrderPayment(
      'org-1',
      'biz-1',
      'ord-1',
      { newPaymentMethod: 'upi', reason: '  customer paid by upi ' } as never,
      user,
    );

    expect(result).toMatchObject({
      oldPaymentMethod: 'cash',
      newPaymentMethod: 'upi',
      reversalFinanceTxId: null,
      repostFinanceTxId: null,
    });
    expect(
      clientQuery.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO public.pos_payment_corrections'),
      ),
    ).toBe(true);
  });

  it('reverses and reposts the finance transaction when present', async () => {
    const { service, clientQuery } = setup({
      clientQuery: (sql) => {
        if (sql.includes('FROM public.sales_orders')) return { rows: [order] };
        if (sql.includes('FROM public.finance_transactions')) {
          return {
            rows: [
              {
                id: 'fin-old',
                account_id: 'acc-1',
                category_id: 'cat-1',
                transaction_date: '2026-01-01',
                counterparty: 'Walk-in',
              },
            ],
          };
        }
        return { rows: [], rowCount: 1 };
      },
    });

    const result = await service.correctOrderPayment(
      'org-1',
      'biz-1',
      'ord-1',
      {
        newPaymentMethod: 'card',
        reason: 'mistake',
        referenceCode: ' REF-1 ',
        newFinanceAccountId: 'acc-2',
      } as never,
      user,
    );

    expect(result.reversalFinanceTxId).toBe('fin-old');
    expect(result.repostFinanceTxId).toMatch(/^fin-/);
    const repost = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO public.finance_transactions'),
    );
    expect(repost?.[1]).toEqual(
      expect.arrayContaining(['acc-2', 'REF-1', 'card']),
    );
  });
});

describe('PosCafeOpsService.checkMoneyInvariants', () => {
  it('evaluates orders and stock invariants', async () => {
    const { service } = setup({
      tenantQuery: (sql) => {
        if (sql.includes('FROM public.sales_orders')) {
          return {
            rows: [
              {
                id: 'ord-1',
                orderNumber: 'ORD-1',
                subtotalPaise: '1000',
                taxPaise: '100',
                discountPaise: '0',
                roundOffPaise: '0',
                totalPaise: '1100',
                itemsSubtotalPaise: '1000',
                paymentsSumPaise: '1100',
                status: 'COMPLETED',
                postedFinanceTxCount: '1',
              },
            ],
          };
        }
        return {
          rows: [
            {
              id: 'prod-1',
              sku: 'SKU-1',
              currentStock: '5',
              ledgerSum: '5',
            },
          ],
        };
      },
    });

    const report = await service.checkMoneyInvariants('org-1', 'biz-1');
    expect(report).toBeTruthy();
  });
});

describe('PosCafeOpsService counter settings', () => {
  it('normalizes hotkeys including function keys and modifiers', () => {
    expect(PosCafeOpsService.normalizeHotkeyBinding('Option+Shift+K')).toBe(
      'Alt+Shift+K',
    );
    expect(PosCafeOpsService.normalizeHotkeyBinding('Cmd+Escape')).toBe(
      'Meta+Escape',
    );
    expect(PosCafeOpsService.normalizeHotkeyBinding('Control+Space')).toBe(
      'Ctrl+Space',
    );
    expect(PosCafeOpsService.normalizeHotkeyBinding('Meta+ArrowUp')).toBe(
      'Meta+Arrowup',
    );
    expect(PosCafeOpsService.normalizeHotkeyBinding('  ')).toBeNull();
    expect(PosCafeOpsService.normalizeHotkeyBinding('Ctrl+Nope')).toBeNull();
  });

  it('reads counter settings with defaults or persisted values', async () => {
    const missing = setup({ tenantQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.getCounterSettings('org-1', 'biz-1'),
    ).rejects.toThrow(NotFoundException);

    const defaults = setup({
      tenantQuery: () => ({
        rows: [
          {
            pos_invoice_prefix: null,
            pos_invoice_format: null,
            pos_invoice_padding: null,
            pos_hotkeys_jsonb: null,
          },
        ],
      }),
    });
    const defaultSettings = await defaults.service.getCounterSettings(
      'org-1',
      'biz-1',
    );
    expect(defaultSettings.invoicePadding).toBe(6);
    expect(defaultSettings.hotkeys).toMatchObject({
      focusSearch: 'F2',
      showHelp: '?',
    });

    const persisted = setup({
      tenantQuery: () => ({
        rows: [
          {
            pos_invoice_prefix: 'ACME',
            pos_invoice_format: null,
            pos_invoice_padding: 4,
            pos_hotkeys_jsonb: { focusSearch: 'F3' },
          },
        ],
      }),
    });
    const persistedSettings = await persisted.service.getCounterSettings(
      'org-1',
      'biz-1',
    );
    expect(persistedSettings.hotkeys).toMatchObject({ focusSearch: 'F3' });
    expect(persistedSettings.invoicePadding).toBe(4);
  });

  it('validates and updates counter settings', async () => {
    const missing = setup({ tenantQuery: () => ({ rows: [] }) });
    await expect(
      missing.service.updateCounterSettings('org-1', 'biz-1', {
        invoicePrefix: 'ACME',
      } as never),
    ).rejects.toThrow(NotFoundException);

    const invalidTemplate = setup({
      tenantQuery: () => ({
        rows: [
          {
            pos_invoice_prefix: null,
            pos_invoice_format: 'BROKEN',
          },
        ],
      }),
    });
    await expect(
      invalidTemplate.service.updateCounterSettings('org-1', 'biz-1', {
        invoiceFormat: 'BROKEN',
      } as never),
    ).rejects.toThrow(BadRequestException);

    const invalidHotkey = setup({
      tenantQuery: () => ({
        rows: [
          {
            pos_invoice_prefix: null,
            pos_invoice_format: null,
          },
        ],
      }),
    });
    await expect(
      invalidHotkey.service.updateCounterSettings('org-1', 'biz-1', {
        hotkeys: { focusSearch: 'Ctrl+NoSuch' },
      } as never),
    ).rejects.toThrow(BadRequestException);

    const updated = setup({
      tenantQuery: (sql) => {
        if (sql.includes('SELECT pos_invoice_prefix')) {
          return {
            rows: [
              {
                pos_invoice_prefix: null,
                pos_invoice_format: null,
              },
            ],
          };
        }
        if (sql.includes('UPDATE public.businesses')) {
          return { rows: [], rowCount: 1 };
        }
        return {
          rows: [
            {
              pos_invoice_prefix: 'ACME',
              pos_invoice_format: null,
              pos_invoice_padding: 5,
              pos_hotkeys_jsonb: null,
            },
          ],
        };
      },
    });

    await updated.service.updateCounterSettings(
      'org-1',
      'biz-1',
      {
        invoicePrefix: ' acme ',
        invoicePadding: 5,
        hotkeys: {
          focusSearch: 'f3',
          holdOrder: '',
          unknownKey: 'F5',
        },
      } as never,
      user,
    );

    expect(updated.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'pos.counter_settings.updated' }),
    );

    const updateMissing = setup({
      tenantQuery: (sql) => {
        if (sql.includes('SELECT pos_invoice_prefix')) {
          return {
            rows: [{ pos_invoice_prefix: null, pos_invoice_format: null }],
          };
        }
        if (sql.includes('UPDATE public.businesses')) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [] };
      },
    });
    await expect(
      updateMissing.service.updateCounterSettings('org-1', 'biz-1', {
        invoicePadding: 4,
      } as never),
    ).rejects.toThrow(NotFoundException);
  });
});
