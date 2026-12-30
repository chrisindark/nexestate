import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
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

describe('LodgeService amendment, revert check-in, and multi-guest', () => {
  function baseReservationRow(overrides: Record<string, unknown> = {}) {
    return {
      id: 'lres-1',
      status: 'confirmed',
      room_id: 'lroom-1',
      guest_id: 'lguest-1',
      check_in_date: '2026-12-01',
      check_out_date: '2026-12-03',
      adults_count: 1,
      children_count: 0,
      nightly_rate_paise: 200000,
      sac_code: '996311',
      gst_rate_bps: 1200,
      tax_inclusive: false,
      reservation_number: 'RES-1',
      notes: null,
      checked_in_at: null,
      ...overrides,
    };
  }

  it('blocks sensitive reservation edits when caller lacks manage access', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM lodge_reservations')) {
        return { rows: [baseReservationRow()] };
      }
      return { rows: [] };
    });

    await expect(
      service.updateReservation(
        'org-1',
        'lres-1',
        { nightlyRatePaise: 150000, reason: 'Wrong rate entered' },
        'user-staff',
        { canManage: false },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires a reason when changing nightly rate or dates', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM lodge_reservations')) {
        return { rows: [baseReservationRow()] };
      }
      return { rows: [] };
    });

    await expect(
      service.updateReservation(
        'org-1',
        'lres-1',
        { nightlyRatePaise: 150000 },
        'user-mgr',
        { canManage: true },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('voids old room tariff, reposts amended charge, and writes audit log', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return { rows: [baseReservationRow({ status: 'checked_in' })] };
      }
      if (text.includes('FROM lodge_rooms')) {
        return {
          rows: [
            {
              id: 'lroom-1',
              space_id: 'sp-1',
              is_sellable: true,
              operational_status: 'occupied',
              housekeeping_status: 'clean',
              max_occupancy: 2,
            },
          ],
        };
      }
      if (
        text.includes('FROM lodge_charges') &&
        text.includes("charge_type = 'room_tariff'")
      ) {
        return { rows: [{ id: 'lchg-old', total_paise: 448000 }] };
      }
      if (text.includes('SELECT total_paise FROM lodge_charges')) {
        return { rows: [{ total_paise: 560000 }] };
      }
      if (text.includes('FROM organizations')) {
        return {
          rows: [
            { tax_registration_number: null, tax_state_name: 'Karnataka' },
          ],
        };
      }
      if (text.includes('FROM lodge_guests')) {
        return { rows: [{ tax_id: null, tax_state_name: 'Karnataka' }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.updateReservation(
      'org-1',
      'lres-1',
      { nightlyRatePaise: 250000, reason: 'Corrected negotiated tariff' },
      'user-mgr',
      { canManage: true },
    );

    const voidCall = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('UPDATE lodge_charges') &&
        String(sql).includes("status = 'void'"),
    );
    expect(voidCall).toBeTruthy();
    expect(voidCall?.[1]?.[1]).toBe('user-mgr');

    const repostCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_charges'),
    );
    expect(repostCall).toBeTruthy();
    expect(repostCall?.[1]).toEqual(
      expect.arrayContaining(['lchg-old', 'amendment']),
    );

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_reservation_audit_logs'),
    );
    expect(auditCall).toBeTruthy();
    expect(auditCall?.[1]?.[3]).toBe('updated');
  });

  it('blocks revert check-in when post-check-in extra charges exist', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            baseReservationRow({
              status: 'checked_in',
              checked_in_at: '2026-12-01T10:00:00.000Z',
            }),
          ],
        };
      }
      if (
        text.includes('FROM lodge_charges') &&
        text.includes("charge_type <> 'room_tariff'")
      ) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [] };
    });

    await expect(
      service.revertCheckInReservation(
        'org-1',
        'lres-1',
        { reason: 'Clicked wrong room by mistake' },
        'user-mgr',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reverts accidental check-in, frees room without marking dirty, voids check-in tariff, and logs original timestamp', async () => {
    const { service, client } = makeService();
    const originalCheckedInAt = '2026-12-01T10:00:00.000Z';
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            baseReservationRow({
              status: 'checked_in',
              checked_in_at: originalCheckedInAt,
            }),
          ],
        };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (
        text.includes('SELECT id FROM lodge_charges') &&
        text.includes("source_event = 'check_in'")
      ) {
        return { rows: [{ id: 'lchg-ci' }] };
      }
      if (text.includes('FROM lodge_rooms')) {
        return { rows: [{ id: 'lroom-1', space_id: 'sp-1' }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.revertCheckInReservation(
      'org-1',
      'lres-1',
      { reason: 'Clicked check-in on wrong room' },
      'user-mgr',
    );

    const roomUpdate = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE lodge_rooms'),
    );
    expect(roomUpdate).toBeTruthy();
    expect(String(roomUpdate?.[0])).not.toContain('housekeeping_status');

    const resReset = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('UPDATE lodge_reservations') &&
        String(sql).includes("status = 'confirmed'"),
    );
    expect(resReset).toBeTruthy();

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_reservation_audit_logs'),
    );
    expect(auditCall).toBeTruthy();
    expect(auditCall?.[1]?.[3]).toBe('check_in_reverted');
    expect(String(auditCall?.[1]?.[8])).toContain(originalCheckedInAt);
  });

  it('rejects removing the primary guest from a reservation', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT status FROM lodge_reservations')) {
        return { rows: [{ status: 'confirmed' }] };
      }
      if (text.includes('FROM lodge_reservation_guests')) {
        return {
          rows: [
            {
              id: 'lrg-1',
              is_primary: true,
              guest_role: 'primary',
              guest_name: 'Asha',
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.removeReservationGuest('org-1', 'lres-1', 'lguest-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reposts an amended tariff even when no prior posted tariff exists and ignores manual room_tariff charges', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return { rows: [baseReservationRow()] };
      }
      if (text.includes('FROM lodge_rooms')) {
        return {
          rows: [
            {
              id: 'lroom-1',
              space_id: 'sp-1',
              is_sellable: true,
              operational_status: 'available',
              housekeeping_status: 'clean',
              max_occupancy: 2,
            },
          ],
        };
      }
      if (
        text.includes('FROM lodge_charges') &&
        text.includes("charge_type = 'room_tariff'")
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT total_paise FROM lodge_charges')) {
        return { rows: [{ total_paise: 560000 }] };
      }
      if (text.includes('FROM organizations')) {
        return {
          rows: [
            { tax_registration_number: null, tax_state_name: 'Karnataka' },
          ],
        };
      }
      if (text.includes('FROM lodge_guests')) {
        return { rows: [{ tax_id: null, tax_state_name: 'Karnataka' }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.updateReservation(
      'org-1',
      'lres-1',
      { nightlyRatePaise: 250000, reason: 'Corrected negotiated tariff' },
      'user-mgr',
      { canManage: true },
    );

    const tariffLookup = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('FROM lodge_charges') &&
        String(sql).includes("charge_type = 'room_tariff'"),
    );
    expect(String(tariffLookup?.[0])).toContain(
      "COALESCE(source_event, '') <> 'manual'",
    );
    expect(String(tariffLookup?.[0])).toContain(
      'replaces_charge_id IS NOT NULL',
    );

    const voidCall = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('UPDATE lodge_charges') &&
        String(sql).includes("status = 'void'"),
    );
    expect(voidCall).toBeFalsy();

    const repostCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_charges'),
    );
    expect(repostCall).toBeTruthy();
    expect(repostCall?.[1]?.[17]).toBeNull();
    expect(repostCall?.[1]?.[18]).toBe('amendment');

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_reservation_audit_logs'),
    );
    expect(auditCall).toBeTruthy();
    const changes = JSON.parse(String(auditCall?.[1]?.[8])) as {
      tariffAdjustment?: {
        oldTariffTotalPaise?: number;
        newTariffTotalPaise?: number;
      };
    };
    expect(changes.tariffAdjustment).toMatchObject({
      oldTariffTotalPaise: 0,
      newTariffTotalPaise: 560000,
    });
  });

  it('marks the vacated room dirty when moving a checked-in reservation', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return { rows: [baseReservationRow({ status: 'checked_in' })] };
      }
      if (text.includes('SELECT id, space_id, is_sellable')) {
        return {
          rows: [
            {
              id: 'lroom-2',
              space_id: 'sp-2',
              is_sellable: true,
              operational_status: 'available',
              housekeeping_status: 'clean',
              max_occupancy: 2,
            },
          ],
        };
      }
      if (text.includes('SELECT id, space_id FROM lodge_rooms')) {
        return { rows: [{ id: 'lroom-1', space_id: 'sp-1' }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.updateReservation(
      'org-1',
      'lres-1',
      { roomId: 'lroom-2', reason: 'Guest requested a quieter room' },
      'user-mgr',
      { canManage: true },
    );

    const vacatedRoomUpdate = client.query.mock.calls.find(
      ([sql, params]) =>
        String(sql).includes('UPDATE lodge_rooms') &&
        String(sql).includes("operational_status = 'available'") &&
        Array.isArray(params) &&
        params[1] === 'lroom-1',
    );
    expect(vacatedRoomUpdate).toBeTruthy();
    expect(String(vacatedRoomUpdate?.[0])).toContain(
      "housekeeping_status = 'dirty'",
    );
  });

  it('blocks revert check-in when post-check-in payments remain posted', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            baseReservationRow({
              status: 'checked_in',
              checked_in_at: '2026-12-01T10:00:00.000Z',
            }),
          ],
        };
      }
      if (
        text.includes('FROM lodge_charges') &&
        text.includes("charge_type <> 'room_tariff'")
      ) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('FROM lodge_payments')) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [] };
    });

    await expect(
      service.revertCheckInReservation(
        'org-1',
        'lres-1',
        { reason: 'Clicked wrong room by mistake' },
        'user-mgr',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('uses the check-in audit charge id and strict post-check-in timestamps when reverting check-in', async () => {
    const { service, client } = makeService();
    const originalCheckedInAt = '2026-12-01T10:00:00.000Z';
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            baseReservationRow({
              status: 'checked_in',
              checked_in_at: originalCheckedInAt,
            }),
          ],
        };
      }
      if (text.includes('COUNT(*)::int AS cnt')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (
        text.includes('SELECT id FROM lodge_charges') &&
        text.includes("source_event = 'check_in'")
      ) {
        return { rows: [{ id: 'lchg-ci' }] };
      }
      if (text.includes('FROM lodge_rooms')) {
        return { rows: [{ id: 'lroom-1', space_id: 'sp-1' }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.revertCheckInReservation(
      'org-1',
      'lres-1',
      { reason: 'Clicked check-in on wrong room' },
      'user-mgr',
    );

    const tariffLookup = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('SELECT id FROM lodge_charges') &&
        String(sql).includes("source_event = 'check_in'"),
    );
    expect(tariffLookup).toBeTruthy();
    expect(String(tariffLookup?.[0])).toContain("changes->>'postedChargeId'");
    expect(String(tariffLookup?.[0])).not.toContain("INTERVAL '2 seconds'");
    const extraChargeLookup = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('FROM lodge_charges') &&
        String(sql).includes("charge_type <> 'room_tariff'"),
    );
    expect(String(extraChargeLookup?.[0])).not.toContain(
      "INTERVAL '2 seconds'",
    );
  });

  it('adds a co-guest with trimmed id and records audit log', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, room_id, status FROM lodge_reservations')) {
        return {
          rows: [{ id: 'lres-1', room_id: 'lroom-1', status: 'confirmed' }],
        };
      }
      if (text.includes('FROM lodge_guests')) {
        return {
          rows: [
            {
              id: 'lguest-2',
              name: 'Ravi',
              status: 'active',
              id_proof_type: 'Aadhaar',
              id_proof_number: 'XXXX1234',
            },
          ],
        };
      }
      if (
        text.includes('FROM lodge_reservation_guests') &&
        text.includes('guest_id = $3')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT max_occupancy FROM lodge_rooms')) {
        return { rows: [{ max_occupancy: 2 }] };
      }
      if (
        text.includes('COUNT(*)::int AS cnt') &&
        text.includes('FROM lodge_reservation_guests')
      ) {
        return { rows: [{ cnt: 1 }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.addReservationGuest(
      'org-1',
      'lres-1',
      { guestId: ' lguest-2 ', guestRole: 'co_guest' },
      'user-mgr',
    );

    const insertCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_reservation_guests'),
    );
    expect(insertCall?.[1]?.[3]).toBe('lguest-2');

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_reservation_audit_logs'),
    );
    expect(auditCall?.[1]?.[3]).toBe('guest_added');
  });

  it('blocks adding a co-guest beyond room max occupancy', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, room_id, status FROM lodge_reservations')) {
        return {
          rows: [{ id: 'lres-1', room_id: 'lroom-1', status: 'confirmed' }],
        };
      }
      if (text.includes('FROM lodge_guests')) {
        return {
          rows: [
            {
              id: 'lguest-2',
              name: 'Ravi',
              status: 'active',
              id_proof_type: null,
              id_proof_number: null,
            },
          ],
        };
      }
      if (text.includes('SELECT max_occupancy FROM lodge_rooms')) {
        return { rows: [{ max_occupancy: 2 }] };
      }
      if (
        text.includes('COUNT(*)::int AS cnt') &&
        text.includes('FROM lodge_reservation_guests')
      ) {
        return { rows: [{ cnt: 2 }] };
      }
      return { rows: [] };
    });

    await expect(
      service.addReservationGuest(
        'org-1',
        'lres-1',
        { guestId: 'lguest-2' },
        'user-mgr',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('removes a co-guest and records the supplied reason', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT status FROM lodge_reservations')) {
        return { rows: [{ status: 'confirmed' }] };
      }
      if (text.includes('FROM lodge_reservation_guests')) {
        return {
          rows: [
            {
              id: 'lrg-2',
              is_primary: false,
              guest_role: 'co_guest',
              guest_name: 'Ravi',
            },
          ],
        };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.removeReservationGuest(
      'org-1',
      'lres-1',
      'lguest-2',
      'Guest left early',
      'user-mgr',
    );

    const deleteCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('DELETE FROM lodge_reservation_guests'),
    );
    expect(deleteCall).toBeTruthy();

    const auditCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO lodge_reservation_audit_logs'),
    );
    expect(auditCall?.[1]?.[3]).toBe('guest_removed');
    expect(auditCall?.[1]?.[7]).toBe('Guest left early');
  });

  it('rejects creating a reservation when additional guests exceed room max occupancy', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM lodge_rooms')) {
        return {
          rows: [
            {
              id: 'lroom-1',
              base_nightly_rate_paise: 100000,
              is_sellable: true,
              operational_status: 'available',
              housekeeping_status: 'clean',
              max_occupancy: 2,
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.createReservation(
        'org-1',
        {
          roomId: 'lroom-1',
          guestId: 'lguest-1',
          additionalGuestIds: ['lguest-2', 'lguest-3'],
          checkInDate: '2026-12-01',
          checkOutDate: '2026-12-03',
          nightlyRatePaise: 0,
        },
        'user-staff',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('trims and dedupes primary and additional guest ids on create', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM lodge_rooms')) {
        return {
          rows: [
            {
              id: 'lroom-1',
              base_nightly_rate_paise: 100000,
              is_sellable: true,
              operational_status: 'available',
              housekeeping_status: 'clean',
              max_occupancy: 3,
            },
          ],
        };
      }
      if (
        text.includes('FROM lodge_guests') &&
        text.includes('id = ANY($2::text[])')
      ) {
        return {
          rows: [
            { id: 'lguest-1', status: 'active' },
            { id: 'lguest-2', status: 'active' },
          ],
        };
      }
      if (
        text.includes(
          'SELECT id, reservation_number, check_in_date, check_out_date',
        )
      ) {
        return { rows: [] };
      }
      if (
        text.includes('COUNT(*)::int AS cnt') &&
        text.includes('FROM lodge_reservations')
      ) {
        return { rows: [{ cnt: 0 }] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    await service.createReservation(
      'org-1',
      {
        roomId: 'lroom-1',
        guestId: ' lguest-1 ',
        additionalGuestIds: [' lguest-1 ', 'lguest-2', 'lguest-2'],
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        nightlyRatePaise: 0,
      },
      'user-staff',
    );

    const guestLookup = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('FROM lodge_guests') &&
        String(sql).includes('id = ANY($2::text[])'),
    );
    expect(guestLookup?.[1]?.[1]).toEqual(['lguest-1', 'lguest-2']);

    const primaryInsert = client.query.mock.calls.find(
      ([sql]) =>
        String(sql).includes('INSERT INTO lodge_reservation_guests') &&
        String(sql).includes("TRUE, 'primary'"),
    );
    expect(primaryInsert?.[1]?.[3]).toBe('lguest-1');

    const coGuestInserts = client.query.mock.calls.filter(
      ([sql]) =>
        String(sql).includes('INSERT INTO lodge_reservation_guests') &&
        String(sql).includes("FALSE, 'co_guest'"),
    );
    expect(coGuestInserts).toHaveLength(1);
    expect(coGuestInserts[0]?.[1]?.[3]).toBe('lguest-2');
  });
});
