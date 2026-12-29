import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { LodgeService } from './lodge.service.js';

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
  };
  const service = new LodgeService(db as unknown as DatabaseService);
  return { service, db, client };
}

describe('LodgeService stay lifecycle', () => {
  it('extends a reservation and posts an incremental room tariff charge', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'checked_in',
              room_id: 'lroom-1',
              guest_id: 'lguest-1',
              check_in_date: '2026-12-01',
              check_out_date: '2026-12-05',
              nightly_rate_paise: 150000,
              reservation_number: 'RES-1',
              notes: null,
              sac_code: null,
              gst_rate_bps: 0,
              tax_inclusive: false,
            },
          ],
        };
      }
      if (
        text.includes('FROM lodge_reservations') &&
        text.includes('reservation_number, check_in_date')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT id FROM lodge_charges')) {
        return { rows: [{ id: 'lchg-1' }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.extendReservation('org-1', 'lres-1', {
      checkOutDate: '2026-12-07',
    });

    const chargeInsert = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_charges'),
    );
    expect(chargeInsert).toBeTruthy();
    expect(chargeInsert?.[1]).toEqual(
      expect.arrayContaining([2, 150000, 300000]),
    );
  });

  it('rejects extension when another reservation overlaps the added nights', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'confirmed',
              room_id: 'lroom-1',
              guest_id: 'lguest-1',
              check_in_date: '2026-12-01',
              check_out_date: '2026-12-05',
              nightly_rate_paise: 150000,
              reservation_number: 'RES-1',
              notes: null,
            },
          ],
        };
      }
      if (text.includes('reservation_number, check_in_date')) {
        return {
          rows: [
            {
              reservation_number: 'RES-2',
              check_in_date: '2026-12-06',
              check_out_date: '2026-12-08',
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.extendReservation('org-1', 'lres-1', {
        checkOutDate: '2026-12-07',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('computes overstay nights and additional charge in settlement preview', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM lodge_reservations')) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'checked_in',
              check_in_date: '2026-12-18',
              check_out_date: '2026-12-20',
              nightly_rate_paise: 150000,
            },
          ],
        };
      }
      if (text.includes('"totalChargesPaise"')) {
        return {
          rows: [{ totalChargesPaise: 150000, totalPaymentsPaise: 50000 }],
        };
      }
      return { rows: [] };
    });

    const preview = await service.getReservationSettlementPreview(
      'org-1',
      'lres-1',
      '2026-12-22',
    );
    expect(preview.overstayNights).toBe(2);
    expect(preview.additionalChargePaise).toBe(300000);
    expect(preview.balanceDuePaise).toBe(400000);
  });

  it('blocks checkout when balance due unless explicitly acknowledged', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'checked_in',
              room_id: 'lroom-1',
              guest_id: 'lguest-1',
              check_in_date: '2026-12-01',
              check_out_date: '2026-12-05',
              nightly_rate_paise: 150000,
              reservation_number: 'RES-1',
              notes: null,
              sac_code: null,
              gst_rate_bps: 0,
              tax_inclusive: false,
            },
          ],
        };
      }
      if (text.includes('"totalChargesPaise"')) {
        return {
          rows: [{ totalChargesPaise: 150000, totalPaymentsPaise: 0 }],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.checkOutReservation('org-1', 'lres-1', {
        asOfDate: '2026-12-05',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects settlement dates before the guest check-in date', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM lodge_reservations')) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'checked_in',
              check_in_date: '2026-12-18',
              check_out_date: '2026-12-20',
              nightly_rate_paise: 150000,
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.getReservationSettlementPreview('org-1', 'lres-1', '2026-12-17'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
