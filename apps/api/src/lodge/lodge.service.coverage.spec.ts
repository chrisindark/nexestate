import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { LodgeService } from './lodge.service.js';

function makeService(options?: {
  piiCrypto?: {
    encryptId: ReturnType<typeof vi.fn>;
    decryptId: ReturnType<typeof vi.fn>;
    hashForLookup: ReturnType<typeof vi.fn>;
  };
  cache?: { remember: ReturnType<typeof vi.fn> };
  audit?: { record: ReturnType<typeof vi.fn> };
}) {
  const client = {
    query: vi.fn(
      async (
        _sql: string,
        _params?: unknown[],
      ): Promise<{ rows: unknown[] }> => ({ rows: [] }),
    ),
  };
  const db = {
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
    tenantQuery: vi.fn(async () => ({ rows: [] })),
  };
  const service = new LodgeService(
    db as unknown as DatabaseService,
    options?.cache as never,
    options?.audit as never,
    options?.piiCrypto as never,
  );
  return { service, db, client };
}

function roomRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'lrm-1',
    organizationId: 'org-1',
    businessId: 'biz-1',
    spaceId: 'sp-1',
    roomNumber: '101',
    roomName: 'Suite 101',
    spaceIdentifier: 'SP-101',
    spaceDisplayName: 'Suite 101',
    propertyId: 'prop-1',
    propertyName: 'Property',
    buildingId: 'bld-1',
    buildingName: 'Block A',
    floorId: 'flr-1',
    floorName: 'Floor 1',
    roomCategory: 'deluxe',
    bedCount: 1,
    maxOccupancy: 2,
    baseNightlyRatePaise: 350000,
    isSellable: true,
    operationalStatus: 'available',
    housekeepingStatus: 'clean',
    amenities: 'TV',
    notes: null,
    activeReservationId: null,
    activeGuestName: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function guestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'lguest-1',
    organizationId: 'org-1',
    name: 'Asha Rao',
    phone: '+911234567890',
    email: 'asha@example.com',
    idProofType: 'Aadhaar',
    idProofMasked: 'XXXX-1234',
    idProofLast4: '1234',
    idProofNumber: null,
    hasEncryptedId: true,
    address: 'Address',
    nationality: 'Indian',
    taxId: 'GSTIN',
    taxStateName: 'Karnataka',
    notes: null,
    status: 'active',
    totalStaysCount: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function reservationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'lres-1',
    organizationId: 'org-1',
    reservationNumber: 'RES-202601-0001-ABCD',
    roomId: 'lrm-1',
    spaceId: 'sp-1',
    roomIdentifier: 'SP-101',
    roomDisplayName: 'Suite 101',
    propertyName: 'Property',
    guestId: 'lguest-1',
    guestName: 'Asha Rao',
    guestPhone: '+911234567890',
    checkInDate: '2026-01-10',
    checkOutDate: '2026-01-12',
    adultsCount: 2,
    childrenCount: 0,
    nightlyRatePaise: 350000,
    sacCode: '996311',
    gstRateBps: 0,
    taxInclusive: false,
    status: 'confirmed',
    checkedInAt: null,
    checkedOutAt: null,
    cancelledAt: null,
    cancellationReason: null,
    notes: null,
    totalChargesPaise: 700000,
    totalPaymentsPaise: 0,
    registeredGuestsCount: 1,
    missingGuestIdCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('LodgeService read and mapping coverage', () => {
  it('lists rooms, availability, floor summaries, guests, reservations and scopes', async () => {
    const piiCrypto = {
      encryptId: vi.fn(),
      decryptId: vi.fn(),
      hashForLookup: vi.fn(() => 'hash'),
    };
    const { service, db } = makeService({ piiCrypto });
    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('FROM spaces s') && text.includes('NOT EXISTS')) {
        return { rows: [{ id: 'sp-1', spaceType: 'accommodation' }] };
      }
      if (
        text.includes('FROM lodge_rooms lr') &&
        text.includes('activeGuestName')
      ) {
        return { rows: [roomRow()] };
      }
      if (text.includes('GROUP BY lr.business_id')) {
        return {
          rows: [
            {
              businessId: 'biz-1',
              propertyId: 'prop-1',
              propertyName: 'Property',
              buildingId: 'bld-1',
              buildingName: 'Block A',
              floorId: 'flr-1',
              floorName: 'Floor 1',
              total: '5',
              available: '3',
              cleanAvailable: '2',
              occupied: '2',
              dirty: '1',
              maintenance: '0',
            },
          ],
        };
      }
      if (text.includes('FROM lodge_guests g')) {
        return {
          rows: [
            guestRow({
              idProofMasked: null,
              idProofLast4: null,
              idProofNumber: 'Z1234567',
            }),
          ],
        };
      }
      if (
        text.includes('FROM lodge_reservations r') &&
        text.includes('appointment')
      ) {
        return { rows: [] };
      }
      if (
        text.includes('FROM lodge_reservations r') &&
        text.includes('lodge_charges')
      ) {
        return { rows: [reservationRow()] };
      }
      if (text.includes('FROM spaces s') && text.includes('b.property_id')) {
        return { rows: [{ property_id: 'prop-1' }] };
      }
      if (text.includes('DISTINCT rm.business_id')) {
        return { rows: [{ business_id: 'biz-1', property_id: 'prop-1' }] };
      }
      return { rows: [{ business_id: 'biz-1', property_id: 'prop-1' }] };
    });

    await expect(service.getUnconfiguredSpaces('org-1')).resolves.toHaveLength(
      1,
    );
    const rooms = await service.getRooms('org-1', {
      propertyId: 'prop-1',
      businessId: 'biz-1',
      buildingId: 'bld-1',
      floorId: 'flr-1',
      roomCategory: 'deluxe',
      operationalStatus: 'available',
      housekeepingStatus: 'clean',
      search: '101',
      updatedSince: '2026-01-01T00:00:00Z',
    });
    expect(rooms[0]?.roomCategory).toBe('deluxe');
    await service.getRooms('org-1', { updatedSince: 'bad-date' });
    await expect(service.getRoomById('org-1', 'lrm-1')).resolves.toMatchObject({
      id: 'lrm-1',
    });
    await expect(
      service.getRoomById('org-1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);

    const available = await service.getAvailableRooms(
      'org-1',
      '2026-02-01',
      '2026-02-03',
      {
        propertyId: 'prop-1',
        buildingId: 'bld-1',
        floorId: 'flr-1',
        roomCategory: 'deluxe',
        minOccupancy: 2,
        housekeepingStatus: 'clean',
        search: '101',
      },
    );
    expect(available).toHaveLength(1);
    const floors = await service.getFloorAvailability('org-1', {
      checkInDate: '2026-02-01',
      checkOutDate: '2026-02-03',
      propertyId: 'prop-1',
      buildingId: 'bld-1',
    });
    expect(floors[0]).toMatchObject({ total: 5, available: 3 });

    const guests = await service.getGuests(
      'org-1',
      '123456',
      { businessIds: ['biz-1'], propertyIds: ['prop-1'] },
      '2026-01-01T00:00:00Z',
    );
    expect(guests[0]?.idProofMasked).toBeTruthy();
    await service.getGuests('org-1', '1234', {
      businessIds: 'all',
      propertyIds: 'all',
    });
    expect(
      await service.getGuests('org-1', undefined, {
        businessIds: [],
        propertyIds: [],
      }),
    ).toEqual([]);

    const reservations = await service.getReservations('org-1', {
      status: 'confirmed',
      roomId: 'lrm-1',
      guestId: 'lguest-1',
      fromDate: '2026-01-01',
      toDate: '2026-01-31',
      view: 'arrivals',
      updatedSince: '2026-01-01T00:00:00Z',
      scope: { businessIds: ['biz-1'], propertyIds: 'all' },
    });
    expect(reservations).toHaveLength(1);
    await service.getReservations('org-1', { view: 'departures' });
    await service.getReservations('org-1', { view: 'in_house' });
    await service.getReservations('org-1', {
      scope: { businessIds: 'all', propertyIds: ['prop-1'] },
    });
    expect(
      await service.getReservations('org-1', {
        scope: { businessIds: [], propertyIds: [] },
      }),
    ).toEqual([]);

    await expect(service.getSpacePropertyId('org-1', 'sp-1')).resolves.toBe(
      'prop-1',
    );
    await expect(service.getGuestScope('org-1', 'lguest-1')).resolves.toEqual([
      { businessId: 'biz-1', propertyId: 'prop-1' },
    ]);
    await expect(service.getRoomScope('org-1', 'lrm-1')).resolves.toEqual({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    });
    await expect(
      service.getReservationScope('org-1', 'lres-1'),
    ).resolves.toEqual({ businessId: 'biz-1', propertyId: 'prop-1' });
    await expect(service.getChargeScope('org-1', 'lchg-1')).resolves.toEqual({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    });
    await expect(service.getPaymentScope('org-1', 'lpay-1')).resolves.toEqual({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    });
  });

  it('loads full reservation detail with charges, payments, guests and audit logs', async () => {
    const { service, db } = makeService();
    db.tenantTransaction.mockImplementation(async (_orgId, fn) => {
      const client = {
        query: vi.fn(async (sql: string) => {
          const text = String(sql);
          if (
            text.includes('FROM lodge_reservations r') &&
            text.includes('primaryIdProofType')
          ) {
            return {
              rows: [
                {
                  ...reservationRow(),
                  primaryIdProofType: 'Aadhaar',
                  primaryHasIdProof: true,
                  primaryIdProofNumber: null,
                  primaryDocumentCount: 0,
                },
              ],
            };
          }
          if (text.includes('FROM lodge_charges')) {
            return {
              rows: [
                {
                  id: 'lchg-1',
                  organizationId: 'org-1',
                  reservationId: 'lres-1',
                  guestId: 'lguest-1',
                  chargeDate: '2026-01-10',
                  chargeType: 'room_tariff',
                  description: 'Room tariff',
                  quantity: 2,
                  unitAmountPaise: 350000,
                  totalPaise: 700000,
                  status: 'posted',
                  createdAt: '2026-01-10T00:00:00Z',
                },
                {
                  id: 'lchg-2',
                  organizationId: 'org-1',
                  reservationId: 'lres-1',
                  guestId: 'lguest-1',
                  chargeDate: '2026-01-10',
                  chargeType: 'discount',
                  description: 'Discount',
                  quantity: 1,
                  unitAmountPaise: -1000,
                  totalPaise: -1000,
                  status: 'void',
                  voidedAt: new Date('2026-01-10T00:00:00Z'),
                  createdAt: '2026-01-10T00:00:00Z',
                },
              ],
            };
          }
          if (text.includes('FROM lodge_payments')) {
            return {
              rows: [
                {
                  id: 'lpay-1',
                  organizationId: 'org-1',
                  reservationId: 'lres-1',
                  guestId: 'lguest-1',
                  receiptNumber: 'LREC-1',
                  paymentDate: '2026-01-10',
                  amountPaise: 100000,
                  paymentMethod: 'UPI',
                  status: 'posted',
                  reversedAt: '2026-01-11T00:00:00Z',
                  createdAt: '2026-01-10T00:00:00Z',
                },
              ],
            };
          }
          if (text.includes('FROM lodge_reservation_guests lrg')) {
            return {
              rows: [
                {
                  id: 'lrg-1',
                  organizationId: 'org-1',
                  reservationId: 'lres-1',
                  guestId: 'lguest-1',
                  isPrimary: true,
                  guestRole: 'primary',
                  createdAt: '2026-01-01T00:00:00Z',
                  guestName: 'Asha Rao',
                  idProofType: 'Aadhaar',
                  idProofMasked: null,
                  idProofLast4: null,
                  idProofNumber: '123412341234',
                  documentCount: 0,
                },
                {
                  id: 'lrg-2',
                  organizationId: 'org-1',
                  reservationId: 'lres-1',
                  guestId: 'lguest-2',
                  isPrimary: false,
                  guestRole: 'co_guest',
                  createdAt: '2026-01-01T00:00:00Z',
                  guestName: 'Ravi',
                  idProofType: null,
                  idProofMasked: null,
                  idProofLast4: null,
                  idProofNumber: null,
                  documentCount: 0,
                },
              ],
            };
          }
          if (text.includes('FROM lodge_reservation_audit_logs')) {
            return {
              rows: [
                {
                  id: 'lral-1',
                  organizationId: 'org-1',
                  reservationId: 'lres-1',
                  action: 'created',
                  changes: { roomId: 'lrm-1' },
                  createdAt: '2026-01-01T00:00:00Z',
                },
                {
                  id: 'lral-2',
                  organizationId: 'org-1',
                  reservationId: 'lres-1',
                  action: 'updated',
                  changes: 'bad',
                  createdAt: new Date('2026-01-02T00:00:00Z'),
                },
              ],
            };
          }
          return { rows: [] };
        }),
      };
      return fn(client as never);
    });

    const detail = await service.getReservationById('org-1', 'lres-1');
    expect(detail.charges).toHaveLength(2);
    expect(detail.payments).toHaveLength(1);
    expect(detail.guests).toHaveLength(2);
    expect(detail.auditLogs?.[1]?.changes).toEqual({});

    db.tenantTransaction.mockImplementationOnce(async (_orgId, fn) => {
      const client = {
        query: vi.fn(async () => ({ rows: [] })),
      };
      return fn(client as never);
    });
    await expect(
      service.getReservationById('org-1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('LodgeService room and guest mutations', () => {
  it('configures and updates rooms, rejecting invalid spaces and occupancy conflicts', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getRoomById').mockResolvedValue({
      id: 'lrm-1',
    } as never);
    await expect(
      service.configureRoom('org-1', {} as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id FROM businesses'))
        return { rows: [{ id: 'biz-1' }] };
      if (text.includes('SELECT id, space_type, status FROM spaces')) {
        return {
          rows: [
            { id: 'sp-1', space_type: 'accommodation', status: 'available' },
          ],
        };
      }
      if (
        text.includes('SELECT id FROM lodge_rooms') &&
        text.includes('space_id = $2')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT id FROM dorm_rooms')) return { rows: [] };
      if (text.includes('business_space_assignments')) return { rows: [] };
      if (text.includes('FROM lease_spaces')) return { rows: [] };
      return { rows: [] };
    });
    await expect(
      service.configureRoom('org-1', {
        spaceId: 'sp-1',
        roomNumber: '101',
        roomName: 'Suite 101',
        businessId: 'biz-1',
        roomCategory: 'deluxe',
        bedCount: 1,
        maxOccupancy: 2,
        baseNightlyRatePaise: 350000,
        isSellable: true,
        operationalStatus: 'available',
        housekeepingStatus: 'clean',
        amenities: 'TV',
        notes: ' note ',
      } as never),
    ).resolves.toMatchObject({ id: 'lrm-1' });
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO lodge_rooms'),
      ),
    ).toBe(true);

    // Standalone duplicate
    client.query.mockImplementationOnce(async (sql: string) => {
      if (String(sql).includes('SELECT id FROM lodge_rooms')) {
        return { rows: [{ id: 'dup' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.configureRoom('org-1', { roomNumber: '101' } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    // Invalid space link states
    const spaceCases: Array<[Record<string, unknown>[], Error]> = [
      [[], NotFoundException],
      [
        [{ id: 'sp-1', space_type: 'accommodation', status: 'inactive' }],
        ConflictException,
      ],
      [
        [{ id: 'sp-1', space_type: 'retail', status: 'available' }],
        BadRequestException,
      ],
    ];
    for (const [rows, error] of spaceCases) {
      const ctx = makeService();
      ctx.client.query.mockImplementation(async (sql: string) => {
        if (String(sql).includes('SELECT id, space_type, status FROM spaces')) {
          return { rows };
        }
        return { rows: [] };
      });
      await expect(
        ctx.service.configureRoom('org-1', { spaceId: 'sp-1' } as never),
      ).rejects.toBeInstanceOf(error);
    }

    // Existing configuration conflicts
    for (const conflictingSql of [
      'SELECT id FROM lodge_rooms',
      'SELECT id FROM dorm_rooms',
      'business_space_assignments',
      'FROM lease_spaces',
    ]) {
      const ctx = makeService();
      ctx.client.query.mockImplementation(async (sql: string) => {
        const text = String(sql);
        if (text.includes('SELECT id, space_type, status FROM spaces')) {
          return {
            rows: [
              { id: 'sp-1', space_type: 'accommodation', status: 'available' },
            ],
          };
        }
        if (text.includes(conflictingSql) && text.includes('LIMIT 1')) {
          return { rows: [{ '?column?': 1 }] };
        }
        return { rows: [] };
      });
      await expect(
        ctx.service.configureRoom('org-1', { spaceId: 'sp-1' } as never),
      ).rejects.toBeInstanceOf(ConflictException);
    }

    // updateRoom all fields and space change
    const updateCtx = makeService();
    vi.spyOn(updateCtx.service, 'getRoomById').mockResolvedValue({
      id: 'lrm-1',
    } as never);
    updateCtx.client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM lodge_rooms') && text.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'lrm-1',
              business_id: 'biz-old',
              space_id: 'sp-old',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT id FROM lodge_reservations'))
        return { rows: [] };
      if (text.includes('SELECT id, space_type, status FROM spaces')) {
        return {
          rows: [
            { id: 'sp-new', space_type: 'accommodation', status: 'available' },
          ],
        };
      }
      if (text.includes('SELECT id FROM businesses'))
        return { rows: [{ id: 'biz-new' }] };
      if (
        text.includes('SELECT id FROM lodge_rooms') &&
        text.includes('space_id = $2')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT id FROM dorm_rooms')) return { rows: [] };
      if (text.includes('business_space_assignments')) return { rows: [] };
      if (text.includes('FROM lease_spaces')) return { rows: [] };
      return { rows: [] };
    });
    await expect(
      updateCtx.service.updateRoom('org-1', 'lrm-1', {
        spaceId: 'sp-new',
        businessId: 'biz-new',
        roomNumber: '102',
        roomName: 'Suite 102',
        roomCategory: 'standard',
        bedCount: 2,
        maxOccupancy: 3,
        baseNightlyRatePaise: 400000,
        isSellable: false,
        operationalStatus: 'maintenance',
        housekeepingStatus: 'dirty',
        amenities: 'AC',
        notes: ' note ',
      } as never),
    ).resolves.toMatchObject({ id: 'lrm-1' });
    expect(
      updateCtx.client.query.mock.calls.some(([sql]) =>
        String(sql).includes('UPDATE lodge_rooms'),
      ),
    ).toBe(true);

    // Active stay blocks status change
    updateCtx.client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM lodge_rooms') && text.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'lrm-1',
              business_id: null,
              space_id: null,
              operational_status: 'occupied',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT id FROM lodge_reservations')) {
        return { rows: [{ id: 'lres-1' }] };
      }
      return { rows: [] };
    });
    await expect(
      updateCtx.service.updateRoom('org-1', 'lrm-1', {
        operationalStatus: 'available',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    // Confirmed/in-house blocks space change
    updateCtx.client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM lodge_rooms') && text.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'lrm-1',
              business_id: null,
              space_id: 'sp-old',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT id FROM lodge_reservations')) {
        return { rows: [{ id: 'lres-1' }] };
      }
      return { rows: [] };
    });
    await expect(
      updateCtx.service.updateRoom('org-1', 'lrm-1', {
        spaceId: 'sp-new',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    updateCtx.client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      updateCtx.service.updateRoom('org-1', 'missing', { notes: 'x' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes rooms only when no reservation exists and releases linked spaces', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(service.deleteRoom('org-1', 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    let hasReservations = true;
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM lodge_rooms') && text.includes('FOR UPDATE')) {
        return { rows: [{ id: 'lrm-1', space_id: 'sp-1' }] };
      }
      if (text.includes('FROM lodge_reservations')) {
        return { rows: hasReservations ? [{ '?column?': 1 }] : [] };
      }
      return { rows: [] };
    });
    await expect(service.deleteRoom('org-1', 'lrm-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    hasReservations = false;
    await expect(service.deleteRoom('org-1', 'lrm-1')).resolves.toBeUndefined();
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes("UPDATE spaces SET status = 'available'"),
      ),
    ).toBe(true);
  });

  it('creates, updates and reveals guests with idempotency and PII handling', async () => {
    const piiCrypto = {
      encryptId: vi.fn(() => ({
        encrypted: 'enc',
        masked: 'XXXX-1234',
        hash: 'hash',
        last4: '1234',
        keyVersion: 2,
      })),
      decryptId: vi.fn(() => '123412341234'),
      hashForLookup: vi.fn(() => 'lookup-hash'),
    };
    const audit = { record: vi.fn(async () => undefined) };
    const { service, db } = makeService({ piiCrypto, audit });
    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('client_idempotency_key = $2')) {
        return {
          rows: [
            guestRow({
              payloadHash: 'different',
              idProofMasked: null,
              idProofNumber: '123412341234',
              idProofLast4: null,
            }),
          ],
        };
      }
      if (text.includes('INSERT INTO lodge_guests')) {
        return { rows: [guestRow()] };
      }
      if (text.includes('SELECT id_proof_type FROM lodge_guests')) {
        return { rows: [{ id_proof_type: 'Aadhaar' }] };
      }
      if (text.includes('UPDATE lodge_guests SET')) {
        return { rows: [{ id: 'lguest-1' }] };
      }
      if (text.includes('SELECT id_proof_type, id_proof_encrypted')) {
        return {
          rows: [
            {
              id_proof_type: 'Aadhaar',
              id_proof_encrypted: 'enc',
              id_proof_masked: null,
              id_proof_last4: '1234',
              id_proof_number: null,
            },
          ],
        };
      }
      if (text.includes('FROM lodge_guests g')) {
        return { rows: [guestRow()] };
      }
      return { rows: [] };
    });

    await expect(
      service.createGuest('org-1', {
        name: 'Asha Rao',
        idProofNumber: '123412341234',
        clientIdempotencyKey: 'key-1',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('client_idempotency_key = $2')) return { rows: [] };
      if (text.includes('INSERT INTO lodge_guests')) {
        return { rows: [guestRow()] };
      }
      if (text.includes('SELECT id_proof_type FROM lodge_guests')) {
        return { rows: [{ id_proof_type: 'Aadhaar' }] };
      }
      if (text.includes('UPDATE lodge_guests SET')) {
        return { rows: [{ id: 'lguest-1' }] };
      }
      if (text.includes('SELECT id_proof_type, id_proof_encrypted')) {
        return {
          rows: [
            {
              id_proof_type: 'Aadhaar',
              id_proof_encrypted: 'enc',
              id_proof_masked: null,
              id_proof_last4: '1234',
              id_proof_number: null,
            },
          ],
        };
      }
      if (text.includes('FROM lodge_guests g')) {
        return { rows: [guestRow()] };
      }
      return { rows: [] };
    });
    await expect(
      service.createGuest('org-1', {
        name: 'Asha Rao',
        phone: ' ',
        email: ' ',
        idProofType: 'Aadhaar',
        idProofNumber: '123412341234',
        address: 'Address',
        nationality: 'Indian',
        taxId: 'gstin',
        taxStateName: 'Karnataka',
        notes: ' note ',
      } as never),
    ).resolves.toMatchObject({ id: 'lguest-1' });

    const revealed = await service.revealGuestId(
      'org-1',
      'lguest-1',
      ' KYC check ',
      { userId: 'u1' } as never,
    );
    expect(revealed.idProofNumber).toBe('123412341234');
    expect(audit.record).toHaveBeenCalled();
    db.tenantQuery.mockResolvedValueOnce({ rows: [] } as never);
    await expect(
      service.revealGuestId('org-1', 'missing', 'KYC check'),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.updateGuest('org-1', 'lguest-1', {
        name: 'Asha Rao',
        phone: ' ',
        email: ' ',
        idProofType: 'Aadhaar',
        idProofNumber: '123412341234',
        address: 'Address',
        nationality: 'Indian',
        taxId: 'gstin',
        taxStateName: 'Karnataka',
        notes: ' note ',
        status: 'active',
      } as never),
    ).resolves.toMatchObject({ id: 'lguest-1' });
    await expect(
      service.updateGuest('org-1', 'lguest-1', { idProofNumber: '' } as never),
    ).resolves.toMatchObject({ id: 'lguest-1' });
    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('UPDATE lodge_guests SET')) return { rows: [] };
      if (text.includes('SELECT id_proof_type')) {
        return { rows: [{ id_proof_type: 'Aadhaar' }] };
      }
      if (text.includes('FROM lodge_guests g')) {
        return { rows: [guestRow()] };
      }
      return { rows: [] };
    });
    await expect(
      service.updateGuest('org-1', 'missing', { name: 'X' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('LodgeService reservation workflows', () => {
  function baseRoom() {
    return {
      id: 'lrm-1',
      space_id: 'sp-1',
      base_nightly_rate_paise: 350000,
      is_sellable: true,
      operational_status: 'available',
      housekeeping_status: 'clean',
      max_occupancy: 2,
    };
  }

  it('creates reservations, handles idempotency and validates room/guest/overlap guards', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getReservationById').mockResolvedValue({
      id: 'lres-1',
    } as never);
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-12',
        checkOutDate: '2026-01-10',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    let roomRows: unknown[] = [baseRoom()];
    let guestRows: unknown[] = [
      { id: 'lguest-1', status: 'active' },
      { id: 'lguest-2', status: 'active' },
    ];
    let existingRows: unknown[] = [];
    let idemRows: unknown[] = [];

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, client_idempotency_payload_hash')) {
        return { rows: idemRows };
      }
      if (text.includes('FROM lodge_rooms') && text.includes('FOR UPDATE')) {
        return { rows: roomRows };
      }
      if (text.includes('FROM lodge_guests') && text.includes('ANY($2')) {
        return { rows: guestRows };
      }
      if (
        text.includes(
          'SELECT id, reservation_number, check_in_date, check_out_date',
        )
      ) {
        return { rows: existingRows };
      }
      if (
        text.includes('SELECT COUNT(*)::int AS cnt FROM lodge_reservations')
      ) {
        return { rows: [{ cnt: 2 }] };
      }
      if (text.includes('SELECT tax_registration_number')) {
        return {
          rows: [
            { tax_registration_number: 'GSTIN', tax_state_name: 'Karnataka' },
          ],
        };
      }
      if (text.includes('SELECT tax_id, tax_state_name')) {
        return { rows: [{ tax_id: 'GSTIN', tax_state_name: 'Karnataka' }] };
      }
      if (text.includes('SELECT full_name, email')) {
        return { rows: [{ full_name: 'User', email: 'u@example.com' }] };
      }
      return { rows: [] };
    });

    await expect(
      service.createReservation(
        'org-1',
        {
          roomId: 'lrm-1',
          guestId: ' lguest-1 ',
          additionalGuestIds: [' lguest-2 ', 'lguest-2'],
          checkInDate: '2026-01-10',
          checkOutDate: '2026-01-12',
          nightlyRatePaise: 350000,
          adultsCount: 2,
          childrenCount: 0,
          sacCode: ' 996311 ',
          gstRateBps: 1200,
          taxInclusive: true,
          notes: ' note ',
          checkInImmediately: true,
        } as never,
        'user-1',
      ),
    ).resolves.toMatchObject({ id: 'lres-1' });
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO lodge_reservations'),
      ),
    ).toBe(true);
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO lodge_charges'),
      ),
    ).toBe(true);
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes("status = 'occupied'"),
      ),
    ).toBe(true);

    // Idempotent replay and mismatch
    idemRows = [{ id: 'lres-existing', client_idempotency_payload_hash: null }];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        clientIdempotencyKey: 'key-1',
      } as never),
    ).resolves.toMatchObject({ id: 'lres-1' });
    idemRows = [
      { id: 'lres-existing', client_idempotency_payload_hash: 'different' },
    ];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        clientIdempotencyKey: 'key-1',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    idemRows = [];

    // Missing room
    roomRows = [];
    await expect(
      service.createReservation('org-1', {
        roomId: 'missing',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Non-sellable / maintenance / occupancy
    roomRows = [{ ...baseRoom(), is_sellable: false }];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    roomRows = [{ ...baseRoom(), operational_status: 'maintenance' }];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    roomRows = [baseRoom()];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        additionalGuestIds: ['lguest-2', 'lguest-3'],
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Missing / inactive guest
    guestRows = [];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'missing',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    guestRows = [{ id: 'lguest-1', status: 'blocked' }];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    guestRows = [{ id: 'lguest-1', status: 'active' }];

    // Overlap
    existingRows = [
      {
        id: 'lres-existing',
        reservation_number: 'RES-OLD',
        check_in_date: '2026-01-09',
        check_out_date: '2026-01-11',
      },
    ];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    existingRows = [];

    // Immediate check-in on occupied room
    roomRows = [{ ...baseRoom(), operational_status: 'occupied' }];
    await expect(
      service.createReservation('org-1', {
        roomId: 'lrm-1',
        guestId: 'lguest-1',
        checkInDate: '2026-01-10',
        checkOutDate: '2026-01-12',
        nightlyRatePaise: 0,
        checkInImmediately: true,
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('checks in reservations, mapping guards and room occupancy', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getReservationById').mockResolvedValue({
      id: 'lres-1',
    } as never);
    let resRows: unknown[] = [
      {
        id: 'lres-1',
        status: 'confirmed',
        room_id: 'lrm-1',
        guest_id: 'lguest-1',
        guest_name: 'Asha',
        reservation_number: 'RES-1',
        property_id: 'prop-1',
        business_id: 'biz-1',
        adults_count: 2,
        children_count: 0,
        nightly_rate_paise: 350000,
        sac_code: '996311',
        gst_rate_bps: 0,
        tax_inclusive: false,
        check_in_date: '2026-01-10',
        check_out_date: '2026-01-12',
        notes: 'old',
      },
    ];
    let roomRows: unknown[] = [
      {
        id: 'lrm-1',
        space_id: 'sp-1',
        is_sellable: true,
        operational_status: 'available',
        housekeeping_status: 'clean',
        max_occupancy: 2,
      },
    ];
    let existingTariff: unknown[] = [];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes('SELECT * FROM lodge_reservations') &&
        text.includes('FOR UPDATE')
      ) {
        return { rows: resRows };
      }
      if (text.includes('FROM lodge_rooms') && text.includes('FOR UPDATE')) {
        return { rows: roomRows };
      }
      if (text.includes('SELECT id FROM lodge_charges')) {
        return { rows: existingTariff };
      }
      if (text.includes('SELECT full_name, email')) {
        return { rows: [{ full_name: 'User', email: 'u@example.com' }] };
      }
      return { rows: [] };
    });

    await expect(
      service.checkInReservation(
        'org-1',
        'lres-1',
        { notes: ' checked in ', postRoomCharge: true } as never,
        'user-1',
      ),
    ).resolves.toMatchObject({ id: 'lres-1' });
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO lodge_charges'),
      ),
    ).toBe(true);

    resRows = [];
    await expect(
      service.checkInReservation('org-1', 'missing', {} as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    resRows = [{ ...reservationRow({ status: 'checked_out' }) }];
    await expect(
      service.checkInReservation('org-1', 'lres-1', {} as never),
    ).rejects.toBeInstanceOf(ConflictException);

    resRows = [
      {
        id: 'lres-1',
        status: 'confirmed',
        room_id: 'lrm-1',
        guest_id: 'lguest-1',
        adults_count: 2,
        children_count: 0,
        check_in_date: '2026-01-10',
        check_out_date: '2026-01-12',
      },
    ];
    roomRows = [];
    await expect(
      service.checkInReservation('org-1', 'lres-1', {} as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    roomRows = [
      {
        id: 'lrm-1',
        space_id: null,
        is_sellable: true,
        operational_status: 'occupied',
        housekeeping_status: 'clean',
        max_occupancy: 2,
      },
    ];
    await expect(
      service.checkInReservation('org-1', 'lres-1', {} as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('previews settlements, cancels/no-shows and validates transition guards', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getReservationById').mockResolvedValue({
      id: 'lres-1',
    } as never);

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes(
          'SELECT id, status, check_in_date, check_out_date, nightly_rate_paise',
        )
      ) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'checked_in',
              check_in_date: '2026-01-10',
              check_out_date: '2026-01-12',
              nightly_rate_paise: '350000',
            },
          ],
        };
      }
      if (text.includes('"totalChargesPaise"')) {
        return {
          rows: [{ totalChargesPaise: 700000, totalPaymentsPaise: 100000 }],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.getReservationSettlementPreview('org-1', 'lres-1', '2026-01-12'),
    ).resolves.toMatchObject({ overstayNights: 0, balanceDuePaise: 600000 });

    client.query.mockImplementation(async (sql: string) => {
      if (
        String(sql).includes(
          'SELECT id, status, check_in_date, check_out_date, nightly_rate_paise',
        )
      ) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'confirmed',
              check_in_date: '2026-01-10',
              check_out_date: '2026-01-12',
              nightly_rate_paise: 0,
            },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.getReservationSettlementPreview('org-1', 'lres-1', '2026-01-12'),
    ).rejects.toBeInstanceOf(ConflictException);
    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.getReservationSettlementPreview('org-1', 'missing', '2026-01-12'),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Cancel
    let resRows: unknown[] = [
      { id: 'lres-1', status: 'confirmed', guest_id: 'lguest-1' },
    ];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes('SELECT * FROM lodge_reservations') &&
        text.includes('FOR UPDATE')
      ) {
        return { rows: resRows };
      }
      if (text.includes('COALESCE(SUM(amount_paise), 0)')) {
        return { rows: [{ paid: 0 }] };
      }
      if (
        text.includes('UPDATE lodge_charges') &&
        text.includes('RETURNING id')
      ) {
        return { rows: [{ id: 'lchg-1' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.cancelReservation(
        'org-1',
        'lres-1',
        { reason: ' no show ' },
        'user-1',
      ),
    ).resolves.toMatchObject({ id: 'lres-1' });
    await expect(
      service.markNoShowReservation('org-1', 'lres-1', { reason: 'no show' }),
    ).resolves.toMatchObject({ id: 'lres-1' });

    resRows = [];
    await expect(
      service.cancelReservation('org-1', 'missing', { reason: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    resRows = [{ id: 'lres-1', status: 'checked_in' }];
    await expect(
      service.cancelReservation('org-1', 'lres-1', { reason: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);

    // Checkout guards
    resRows = [{ id: 'lres-1', status: 'confirmed' }];
    await expect(
      service.checkOutReservation('org-1', 'lres-1', {} as never),
    ).rejects.toBeInstanceOf(ConflictException);
    resRows = [];
    await expect(
      service.checkOutReservation('org-1', 'missing', {} as never),
    ).rejects.toBeInstanceOf(NotFoundException);
    resRows = [
      {
        id: 'lres-1',
        status: 'checked_in',
        room_id: 'lrm-1',
        guest_id: 'lguest-1',
        reservation_number: 'RES-1',
        check_in_date: '2026-01-10',
        check_out_date: '2026-01-12',
        nightly_rate_paise: 350000,
        notes: null,
        sac_code: null,
        gst_rate_bps: 0,
        tax_inclusive: false,
      },
    ];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes('SELECT * FROM lodge_reservations') &&
        text.includes('FOR UPDATE')
      ) {
        return { rows: resRows };
      }
      if (text.includes('"totalChargesPaise"')) {
        return {
          rows: [{ totalChargesPaise: 700000, totalPaymentsPaise: 0 }],
        };
      }
      if (text.includes('FROM lodge_rooms') && text.includes('FOR UPDATE')) {
        return { rows: [{ id: 'lrm-1', space_id: 'sp-1' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.checkOutReservation('org-1', 'lres-1', {
        asOfDate: '2026-01-12',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.checkOutReservation('org-1', 'lres-1', {
        asOfDate: '2026-01-12',
        allowOutstandingBalance: true,
        markDirty: false,
        notes: ' early ',
      } as never),
    ).resolves.toBeDefined();
  });

  it('adds and voids folio charges with tax and guard rails', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);
    await expect(
      service.addFolioCharge('org-1', 'lres-1', {
        chargeType: 'room_tariff',
        description: 'x',
        unitAmountPaise: -1,
        chargeDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.addFolioCharge('org-1', 'lres-1', {
        chargeType: 'discount',
        description: 'x',
        unitAmountPaise: 0,
        chargeDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    let resRows: unknown[] = [
      {
        id: 'lres-1',
        guest_id: 'lguest-1',
        status: 'checked_in',
        sac_code: '996311',
        gst_rate_bps: 1200,
        tax_inclusive: false,
      },
    ];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, guest_id, status, sac_code')) {
        return { rows: resRows };
      }
      if (text.includes('SELECT tax_registration_number')) {
        return {
          rows: [
            { tax_registration_number: 'GSTIN', tax_state_name: 'Karnataka' },
          ],
        };
      }
      if (text.includes('SELECT tax_id, tax_state_name')) {
        return { rows: [{ tax_id: 'GSTIN', tax_state_name: 'Karnataka' }] };
      }
      if (
        text.includes('SELECT id FROM lodge_charges') &&
        text.includes('LIMIT 1')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT full_name, email')) {
        return { rows: [{ full_name: 'User', email: 'u@example.com' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.addFolioCharge(
        'org-1',
        'lres-1',
        {
          chargeType: 'service',
          description: ' Airport pickup ',
          unitAmountPaise: 50000,
          quantity: 1,
          sacCode: '996311',
          chargeDate: '2026-01-10',
        } as never,
        'user-1',
      ),
    ).resolves.toBeDefined();
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO lodge_charges'),
      ),
    ).toBe(true);

    resRows = [
      {
        id: 'lres-1',
        guest_id: 'lguest-1',
        status: 'checked_in',
        sac_code: null,
        gst_rate_bps: 0,
        tax_inclusive: false,
      },
    ];
    await expect(
      service.addFolioCharge('org-1', 'lres-1', {
        chargeType: 'discount',
        description: 'Discount',
        unitAmountPaise: 500,
        replacesChargeId: 'missing',
        chargeDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    resRows = [{ id: 'lres-1', guest_id: 'lguest-1', status: 'cancelled' }];
    await expect(
      service.addFolioCharge('org-1', 'lres-1', {
        chargeType: 'service',
        description: 'x',
        unitAmountPaise: 100,
        chargeDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    resRows = [];
    await expect(
      service.addFolioCharge('org-1', 'lres-1', {
        chargeType: 'service',
        description: 'x',
        unitAmountPaise: 100,
        chargeDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Void charge
    let chargeRows: unknown[] = [
      {
        id: 'lchg-1',
        reservation_id: 'lres-1',
        charge_type: 'service',
        total_paise: '50000',
        status: 'posted',
      },
    ];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes(
          'SELECT id, reservation_id, charge_type, total_paise, status',
        )
      ) {
        return { rows: chargeRows };
      }
      return { rows: [] };
    });
    await expect(
      service.voidFolioCharge(
        'org-1',
        'lchg-1',
        { reason: 'Duplicate' } as never,
        'user-1',
      ),
    ).resolves.toBeDefined();
    chargeRows = [{ id: 'lchg-1', status: 'void' }];
    await expect(
      service.voidFolioCharge('org-1', 'lchg-1', {
        reason: 'Duplicate',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    chargeRows = [];
    await expect(
      service.voidFolioCharge('org-1', 'missing', {
        reason: 'Duplicate',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('records and reverses payments with finance integration and audit logs', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT r.id, r.guest_id, g.name AS guest_name')) {
        return {
          rows: [
            {
              id: 'lres-1',
              guest_id: 'lguest-1',
              guest_name: 'Asha',
              reservation_number: 'RES-1',
              property_id: 'prop-1',
              business_id: 'biz-1',
              status: 'checked_in',
            },
          ],
        };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM lodge_payments')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('SELECT id FROM finance_accounts')) {
        return { rows: [{ id: 'facc-1' }] };
      }
      if (text.includes('SELECT id FROM finance_categories')) {
        return { rows: [{ id: 'fcat-1' }] };
      }
      if (
        text.includes('SELECT COUNT(*)::int AS cnt FROM finance_transactions')
      ) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('SELECT full_name, email')) {
        return { rows: [{ full_name: 'User', email: 'u@example.com' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.recordPayment(
        'org-1',
        'lres-1',
        {
          amountPaise: 100000,
          paymentMethod: 'UPI',
          financeAccountId: 'facc-1',
          referenceNumber: ' ref ',
          notes: ' note ',
        } as never,
        'user-1',
      ),
    ).resolves.toBeDefined();
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO finance_transactions'),
      ),
    ).toBe(true);

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT r.id, r.guest_id, g.name AS guest_name')) {
        return {
          rows: [
            {
              id: 'lres-1',
              guest_id: 'lguest-1',
              guest_name: 'Asha',
              reservation_number: 'RES-1',
              property_id: null,
              business_id: null,
            },
          ],
        };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM lodge_payments')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('SELECT id FROM finance_accounts')) return { rows: [] };
      return { rows: [] };
    });
    await expect(
      service.recordPayment('org-1', 'lres-1', {
        amountPaise: 100,
        paymentMethod: 'CASH',
        financeAccountId: 'missing',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.recordPayment('org-1', 'missing', {
        amountPaise: 100,
        paymentMethod: 'CASH',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Reverse payment
    let paymentRows: unknown[] = [
      {
        id: 'lpay-1',
        reservation_id: 'lres-1',
        receipt_number: 'LREC-1',
        amount_paise: 100000,
        status: 'posted',
      },
    ];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes(
          'SELECT id, reservation_id, receipt_number, amount_paise, status',
        )
      ) {
        return { rows: paymentRows };
      }
      return { rows: [] };
    });
    await expect(
      service.reversePayment(
        'org-1',
        'lpay-1',
        { reason: 'duplicate' },
        'user-1',
      ),
    ).resolves.toBeDefined();
    paymentRows = [{ id: 'lpay-1', status: 'reversed' }];
    await expect(
      service.reversePayment('org-1', 'lpay-1', { reason: 'again' }),
    ).rejects.toBeInstanceOf(ConflictException);
    paymentRows = [];
    await expect(
      service.reversePayment('org-1', 'missing', { reason: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('computes summary with cache and scoped queries', async () => {
    const cache = { remember: vi.fn(async (_key, loader) => loader()) };
    const { service, client } = makeService({ cache });
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('totalRooms')) {
        return {
          rows: [
            {
              totalRooms: 10,
              sellableRooms: 8,
              availableRooms: 4,
              occupiedRooms: 4,
              maintenanceRooms: 1,
              dirtyRooms: 1,
            },
          ],
        };
      }
      if (text.includes('arrivalsTodayCount')) {
        return {
          rows: [
            {
              arrivalsTodayCount: 2,
              departuresTodayCount: 1,
              inHouseCount: 3,
              confirmedUpcomingCount: 4,
            },
          ],
        };
      }
      if (text.includes('collectedThisMonthPaise')) {
        return {
          rows: [
            {
              collectedThisMonthPaise: 500000,
              totalOutstandingFolioPaise: 100000,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const summary = await service.getSummary('org-1', {
      businessIds: ['biz-1'],
      propertyIds: 'all',
    });
    expect(summary.occupancyPercent).toBe(50);
    expect(cache.remember).toHaveBeenCalled();
    await service.getSummary('org-1', { businessIds: [], propertyIds: [] });
    await service.getSummary('org-1', {
      businessIds: 'all',
      propertyIds: ['prop-1'],
    });
    expect(cache.remember).toHaveBeenCalledTimes(3);
  });

  it('extends reservations with guard rails and posts extension charges when applicable', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);
    await expect(
      service.extendReservation('org-1', 'lres-1', {
        checkOutDate: 'bad-date',
      } as never),
    ).rejects.toThrow('Invalid YYYY-MM-DD date');

    let resRows: unknown[] = [
      {
        id: 'lres-1',
        status: 'checked_in',
        room_id: 'lrm-1',
        guest_id: 'lguest-1',
        reservation_number: 'RES-1',
        check_in_date: '2026-01-10',
        check_out_date: '2026-01-12',
        nightly_rate_paise: 350000,
        sac_code: null,
        gst_rate_bps: 0,
        tax_inclusive: false,
        notes: null,
      },
    ];
    let otherRows: unknown[] = [];
    let postedRows: unknown[] = [{ id: 'lchg-1' }];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes('SELECT * FROM lodge_reservations') &&
        text.includes('FOR UPDATE')
      ) {
        return { rows: resRows };
      }
      if (
        text.includes(
          'SELECT reservation_number, check_in_date, check_out_date',
        )
      ) {
        return { rows: otherRows };
      }
      if (text.includes("charge_type = 'room_tariff' AND status = 'posted'")) {
        return { rows: postedRows };
      }
      if (text.includes('SELECT full_name, email')) {
        return { rows: [{ full_name: 'User', email: 'u@example.com' }] };
      }
      return { rows: [] };
    });

    await expect(
      service.extendReservation(
        'org-1',
        'lres-1',
        { checkOutDate: '2026-01-14', notes: 'late checkout' } as never,
        'user-1',
      ),
    ).resolves.toBeDefined();
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO lodge_charges'),
      ),
    ).toBe(true);

    otherRows = [
      {
        reservation_number: 'RES-OTHER',
        check_in_date: '2026-01-13',
        check_out_date: '2026-01-15',
      },
    ];
    await expect(
      service.extendReservation('org-1', 'lres-1', {
        checkOutDate: '2026-01-14',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    otherRows = [];

    resRows = [];
    await expect(
      service.extendReservation('org-1', 'missing', {
        checkOutDate: '2026-01-14',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    resRows = [{ id: 'lres-1', status: 'checked_out' }];
    await expect(
      service.extendReservation('org-1', 'lres-1', {
        checkOutDate: '2026-01-14',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    resRows = [
      {
        id: 'lres-1',
        status: 'confirmed',
        check_in_date: '2026-01-10',
        check_out_date: '2026-01-12',
      },
    ];
    await expect(
      service.extendReservation('org-1', 'lres-1', {
        checkOutDate: '2026-01-12',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid checkout dates and handles revert check-in guards', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getReservationById').mockResolvedValue({} as never);
    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM lodge_reservations')) {
        return {
          rows: [
            {
              id: 'lres-1',
              status: 'checked_in',
              room_id: 'lrm-1',
              guest_id: 'lguest-1',
              check_in_date: '2026-01-10',
              check_out_date: '2026-01-12',
              nightly_rate_paise: 0,
              checked_in_at: '2026-01-10T10:00:00.000Z',
            },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.checkOutReservation('org-1', 'lres-1', {
        asOfDate: '2026-01-09',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.revertCheckInReservation('org-1', 'lres-1', {
        reason: 'x',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
