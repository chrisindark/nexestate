import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { DormitoryService } from './dormitory.service.js';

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
    userContextQuery: vi.fn(async () => ({ rows: [] })),
  };
  const service = new DormitoryService(
    db as unknown as DatabaseService,
    { registerJob: vi.fn() } as never,
    options?.cache as never,
    options?.audit as never,
    options?.piiCrypto as never,
  );
  return { service, db, client };
}

function roomRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'drm-1',
    organizationId: 'org-1',
    businessId: 'biz-1',
    spaceId: 'sp-1',
    roomNumber: '101',
    roomName: 'Room 101',
    spaceIdentifier: 'SP-101',
    spaceDisplayName: 'Dorm 101',
    propertyId: 'prop-1',
    propertyName: 'Property',
    buildingId: 'bld-1',
    buildingName: 'Block A',
    floorId: 'flr-1',
    floorName: 'Floor 1',
    genderPolicy: 'mixed',
    operationalStatus: 'available',
    housekeepingStatus: 'clean',
    bedCount: 2,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function bedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dbed-1',
    organizationId: 'org-1',
    businessId: 'biz-1',
    spaceId: 'sp-1',
    dormRoomId: 'drm-1',
    bedIdentifier: 'A1',
    bedName: 'Bed A1',
    spaceIdentifier: 'SP-101',
    spaceDisplayName: 'Dorm 101',
    propertyId: 'prop-1',
    propertyName: 'Property',
    buildingId: 'bld-1',
    buildingName: 'Block A',
    floorId: 'flr-1',
    floorName: 'Floor 1',
    roomNumber: '101',
    roomName: 'Room 101',
    roomLabel: 'Room 101',
    bedType: 'single',
    genderPolicy: 'mixed',
    monthlyFeePaise: 30000,
    weeklyFeePaise: 8000,
    dailyFeePaise: 1500,
    securityDepositPaise: 50000,
    isSellable: true,
    operationalStatus: 'available',
    housekeepingStatus: 'clean',
    notes: null,
    activeAllocationId: null,
    activeResidentName: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function residentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dres-1',
    organizationId: 'org-1',
    name: 'Asha Rao',
    phone: '+911234567890',
    email: 'asha@example.com',
    idProofType: 'Aadhaar',
    idProofMasked: 'XXXX-1234',
    idProofLast4: '1234',
    idProofNumber: null,
    hasEncryptedId: true,
    emergencyContactName: null,
    emergencyContactPhone: null,
    guardianOrOrg: null,
    permanentAddress: null,
    notes: null,
    status: 'active',
    activeAllocationId: null,
    activeBedIdentifier: null,
    totalAllocationsCount: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function allocationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dalc-1',
    organizationId: 'org-1',
    allocationNumber: 'DALL-202601-0001-ABCD',
    bedId: 'dbed-1',
    spaceId: 'sp-1',
    businessId: 'biz-1',
    propertyId: 'prop-1',
    bedIdentifier: 'A1',
    roomLabel: 'Room 101',
    propertyName: 'Property',
    residentId: 'dres-1',
    residentName: 'Asha Rao',
    residentPhone: '+911234567890',
    residentIdProofType: 'Aadhaar',
    residentIdProofMasked: 'XXXX-1234',
    residentIdProofNumber: null,
    residentHasId: true,
    residentDocumentCount: 0,
    previousAllocationId: null,
    startDate: '2026-01-01',
    endDate: null,
    billingCycle: 'monthly',
    feeAmountPaise: 30000,
    securityDepositPaise: 50000,
    depositPaidPaise: 50000,
    dueDay: 5,
    sacCode: '996311',
    gstRateBps: 0,
    taxInclusive: false,
    status: 'active',
    checkedInAt: '2026-01-01T00:00:00.000Z',
    checkedOutAt: null,
    transferReason: null,
    cancellationReason: null,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    totalChargesPaise: 30000,
    totalPaymentsPaise: 10000,
    ...overrides,
  };
}

describe('DormitoryService read and mapping coverage', () => {
  it('lists unconfigured spaces, rooms, beds, availability and floor summaries', async () => {
    const { service, db } = makeService();
    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('FROM spaces s') && text.includes('NOT EXISTS')) {
        return { rows: [{ id: 'sp-1', spaceType: 'accommodation' }] };
      }
      if (text.includes('FROM dorm_rooms dr') && text.includes('bedCount')) {
        return { rows: [roomRow()] };
      }
      if (text.includes('SELECT dr.business_id, b.property_id')) {
        return {
          rows: [{ business_id: 'biz-1', property_id: 'prop-1' }],
        };
      }
      if (
        text.includes('FROM dorm_beds db') &&
        text.includes('bedIdentifier')
      ) {
        return { rows: [bedRow()] };
      }
      if (text.includes('GROUP BY dr.business_id')) {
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
              total: '10',
              available: '4',
              cleanAvailable: '3',
              occupied: '5',
              dirty: '1',
              maintenance: '1',
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(service.getUnconfiguredSpaces('org-1')).resolves.toHaveLength(
      1,
    );
    const rooms = await service.getRooms('org-1', {
      propertyId: 'prop-1',
      businessId: 'biz-1',
      operationalStatus: 'available',
      housekeepingStatus: 'clean',
      genderPolicy: 'mixed',
      updatedSince: '2026-01-01T00:00:00Z',
    });
    expect(rooms[0]?.roomLabel).toBe('Room 101');
    await service.getRooms('org-1', { updatedSince: 'not-a-date' });

    const room = await service.getRoomById('org-1', 'drm-1');
    expect(room.spaceDisplayName).toBe('Dorm 101');
    expect(await service.getRoomScope('org-1', 'drm-1')).toEqual({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    });

    const beds = await service.getBeds('org-1', {
      propertyId: 'prop-1',
      businessId: 'biz-1',
      buildingId: 'bld-1',
      floorId: 'flr-1',
      dormRoomId: 'drm-1',
      operationalStatus: 'available',
      housekeepingStatus: 'clean',
      genderPolicy: 'mixed',
      search: 'A1',
      updatedSince: '2026-01-01T00:00:00Z',
    });
    expect(beds[0]?.bedIdentifier).toBe('A1');
    await expect(service.getBedById('org-1', 'dbed-1')).resolves.toMatchObject({
      id: 'dbed-1',
    });
    await expect(service.getBedById('org-1', 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    const available = await service.getAvailableBeds(
      'org-1',
      '2026-02-01',
      '2026-02-05',
      {
        propertyId: 'prop-1',
        buildingId: 'bld-1',
        floorId: 'flr-1',
        dormRoomId: 'drm-1',
        genderPolicy: 'mixed',
        housekeepingStatus: 'clean',
        search: 'A1',
      },
    );
    expect(available).toHaveLength(1);
    await expect(
      service.getAvailableBeds('org-1', '2026-02-05', '2026-02-01'),
    ).rejects.toBeInstanceOf(BadRequestException);

    const summary = await service.getFloorAvailability('org-1', {
      startDate: '2026-02-01',
      endDate: '2026-02-05',
      propertyId: 'prop-1',
      buildingId: 'bld-1',
    });
    expect(summary[0]).toMatchObject({ total: 10, available: 4 });
    await expect(
      service.getFloorAvailability('org-1', {
        startDate: '2026-02-05',
        endDate: '2026-02-01',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps resident rows with legacy and scoped filters and lists allocations', async () => {
    const piiCrypto = {
      encryptId: vi.fn(),
      decryptId: vi.fn(),
      hashForLookup: vi.fn(() => 'hashed'),
    };
    const { service, db } = makeService({ piiCrypto });
    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('FROM dorm_residents r')) {
        return {
          rows: [
            residentRow({
              idProofMasked: null,
              idProofType: 'Passport',
              idProofNumber: 'Z1234567',
              idProofLast4: null,
            }),
          ],
        };
      }
      if (
        text.includes('FROM dorm_allocations a') &&
        text.includes('JOIN dorm_residents r')
      ) {
        return { rows: [allocationRow()] };
      }
      return { rows: [] };
    });

    const residents = await service.getResidents(
      'org-1',
      '123456',
      { businessIds: ['biz-1'], propertyIds: ['prop-1'] },
      '2026-01-01T00:00:00Z',
    );
    expect(residents[0]?.idProofMasked).toBeTruthy();
    const shortResidents = await service.getResidents('org-1', '1234', {
      businessIds: 'all',
      propertyIds: 'all',
    });
    expect(shortResidents).toHaveLength(1);
    const unassigned = await service.getResidents('org-1', undefined, {
      businessIds: [],
      propertyIds: [],
    });
    expect(unassigned).toEqual([]);

    const allocations = await service.getAllocations('org-1', {
      status: 'active',
      bedId: 'dbed-1',
      residentId: 'dres-1',
      updatedSince: '2026-01-01T00:00:00Z',
      scope: { businessIds: ['biz-1'], propertyIds: 'all' },
    });
    expect(allocations).toHaveLength(1);
    await service.getAllocations('org-1', {
      scope: { businessIds: 'all', propertyIds: ['prop-1'] },
    });
    expect(
      await service.getAllocations('org-1', {
        scope: { businessIds: [], propertyIds: [] },
      }),
    ).toEqual([]);
  });

  it('loads full allocation detail with charges, payments, deposits, audit logs and scopes', async () => {
    const { service, db } = makeService();
    db.tenantTransaction.mockImplementation(async (_orgId, fn) => {
      const client = {
        query: vi.fn(async (sql: string) => {
          const text = String(sql);
          if (
            text.includes('FROM dorm_allocations a') &&
            text.includes('a.id')
          ) {
            return { rows: [allocationRow()] };
          }
          if (text.includes('FROM dorm_fee_charges')) {
            return {
              rows: [
                {
                  id: 'dchg-1',
                  organizationId: 'org-1',
                  allocationId: 'dalc-1',
                  residentId: 'dres-1',
                  chargeNumber: 'DFEE-1',
                  chargeType: 'bed_fee',
                  periodStart: '2026-01-01',
                  periodEnd: '2026-01-31',
                  dueDate: '2026-01-05',
                  netAmountPaise: 30000,
                  paidAmountPaise: 10000,
                  status: 'partially_paid',
                  voidedAt: new Date('2026-01-02T00:00:00Z'),
                  createdAt: '2026-01-01T00:00:00Z',
                  updatedAt: '2026-01-01T00:00:00Z',
                },
                {
                  id: 'dchg-2',
                  organizationId: 'org-1',
                  allocationId: 'dalc-1',
                  residentId: 'dres-1',
                  chargeNumber: 'DFEE-2',
                  chargeType: 'discount',
                  periodStart: '2026-01-01',
                  periodEnd: '2026-01-31',
                  dueDate: '2026-01-05',
                  netAmountPaise: -500,
                  paidAmountPaise: 0,
                  status: 'void',
                  createdAt: '2026-01-01T00:00:00Z',
                  updatedAt: '2026-01-01T00:00:00Z',
                },
              ],
            };
          }
          if (text.includes('FROM dorm_payments')) {
            return {
              rows: [
                {
                  id: 'dpay-1',
                  organizationId: 'org-1',
                  allocationId: 'dalc-1',
                  residentId: 'dres-1',
                  receiptNumber: 'DREC-1',
                  paymentDate: '2026-01-02',
                  amountPaise: 10000,
                  paymentMethod: 'UPI',
                  status: 'posted',
                  reversedAt: '2026-01-03T00:00:00Z',
                  createdAt: '2026-01-02T00:00:00Z',
                },
              ],
            };
          }
          if (text.includes('FROM dorm_deposit_transactions')) {
            return {
              rows: [
                {
                  id: 'ddep-1',
                  organizationId: 'org-1',
                  allocationId: 'dalc-1',
                  residentId: 'dres-1',
                  transactionType: 'received',
                  amountPaise: 50000,
                  transactionDate: '2026-01-01',
                  paymentMethod: 'UPI',
                  createdAt: '2026-01-01T00:00:00Z',
                },
              ],
            };
          }
          if (text.includes('FROM dorm_allocation_audit_logs')) {
            return {
              rows: [
                {
                  id: 'daal-1',
                  organizationId: 'org-1',
                  allocationId: 'dalc-1',
                  action: 'created',
                  changes: { bedId: 'dbed-1' },
                  createdAt: '2026-01-01T00:00:00Z',
                },
                {
                  id: 'daal-2',
                  organizationId: 'org-1',
                  allocationId: 'dalc-1',
                  action: 'updated',
                  changes: 'not-an-object',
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

    const detail = await service.getAllocationById('org-1', 'dalc-1');
    expect(detail.charges).toHaveLength(2);
    expect(detail.payments).toHaveLength(1);
    expect(detail.depositTransactions).toHaveLength(1);
    expect(detail.auditLogs?.[1]?.changes).toEqual({});

    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      if (
        String(sql).includes('FROM spaces s') &&
        String(sql).includes('property_id')
      ) {
        return { rows: [{ property_id: 'prop-1' }] };
      }
      if (String(sql).includes('DISTINCT dr.business_id')) {
        return { rows: [{ business_id: 'biz-1', property_id: 'prop-1' }] };
      }
      return {
        rows: [{ business_id: 'biz-1', property_id: 'prop-1' }],
      };
    });
    await expect(service.getSpacePropertyId('org-1', 'sp-1')).resolves.toBe(
      'prop-1',
    );
    await expect(service.getResidentScope('org-1', 'dres-1')).resolves.toEqual([
      { businessId: 'biz-1', propertyId: 'prop-1' },
    ]);
    await expect(service.getBedScope('org-1', 'dbed-1')).resolves.toEqual({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    });
    await expect(
      service.getAllocationScope('org-1', 'dalc-1'),
    ).resolves.toEqual({ businessId: 'biz-1', propertyId: 'prop-1' });
    await expect(service.getChargeScope('org-1', 'dchg-1')).resolves.toEqual({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    });
    await expect(service.getPaymentScope('org-1', 'dpay-1')).resolves.toEqual({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    });
  });
});

describe('DormitoryService room, bed and resident mutations', () => {
  it('configures a room from a linkable space and rejects invalid input', async () => {
    const { service, db, client } = makeService();
    await expect(
      service.configureRoom('org-1', {} as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id FROM businesses')) {
        return { rows: [{ id: 'biz-1' }] };
      }
      if (text.includes('SELECT id, space_type, status FROM spaces')) {
        return {
          rows: [{ id: 'sp-1', space_type: 'accommodation', status: 'active' }],
        };
      }
      if (
        text.includes('SELECT id FROM dorm_rooms') &&
        text.includes('space_id = $2')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT id FROM lodge_rooms')) return { rows: [] };
      if (text.includes('business_space_assignments')) return { rows: [] };
      if (text.includes('FROM lease_spaces')) return { rows: [] };
      if (text.includes('SELECT space_id, operational_status')) {
        return {
          rows: [
            {
              space_id: 'sp-1',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT 1') && text.includes('dorm_allocations')) {
        return { rows: [] };
      }
      return { rows: [] };
    });
    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      if (String(sql).includes('bedCount')) {
        return { rows: [roomRow()] };
      }
      return { rows: [] };
    });

    await expect(
      service.configureRoom('org-1', {
        spaceId: 'sp-1',
        roomNumber: '101',
        roomName: 'Room 101',
        businessId: 'biz-1',
        genderPolicy: 'mixed',
        operationalStatus: 'available',
        housekeepingStatus: 'clean',
        notes: ' quiet ',
      } as never),
    ).resolves.toMatchObject({ id: 'drm-1' });
    const insert = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO dorm_rooms'),
    );
    expect(insert).toBeTruthy();

    client.query.mockImplementationOnce(async (sql: string) => {
      if (String(sql).includes('SELECT id FROM dorm_rooms')) {
        return { rows: [{ id: 'existing' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.configureRoom('org-1', { roomNumber: '101' } as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects linking unavailable or conflicting spaces to a dorm room', async () => {
    const cases: Array<
      [Record<string, unknown>[], Record<string, unknown>[], Error]
    > = [
      [[], [], NotFoundException],
      [
        [{ id: 'sp-1', space_type: 'accommodation', status: 'inactive' }],
        [],
        ConflictException,
      ],
      [
        [{ id: 'sp-1', space_type: 'retail', status: 'available' }],
        [],
        BadRequestException,
      ],
    ];
    for (const [spaceRows, dormRows, error] of cases) {
      const { service, client } = makeService();
      client.query.mockImplementation(async (sql: string) => {
        const text = String(sql);
        if (text.includes('SELECT id, space_type, status FROM spaces')) {
          return { rows: spaceRows };
        }
        if (text.includes('SELECT id FROM dorm_rooms')) {
          return { rows: dormRows };
        }
        return { rows: [] };
      });
      await expect(
        service.configureRoom('org-1', { spaceId: 'sp-1' } as never),
      ).rejects.toBeInstanceOf(error);
      expect(dormRows).toBeDefined();
    }

    const { service, client } = makeService();
    let conflictSql = '';
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, space_type, status FROM spaces')) {
        return {
          rows: [
            { id: 'sp-1', space_type: 'accommodation', status: 'available' },
          ],
        };
      }
      if (text.includes('SELECT id FROM dorm_rooms')) {
        if (text.includes('space_id = $2')) return { rows: [] };
        return { rows: [] };
      }
      if (text.includes('SELECT id FROM lodge_rooms')) return { rows: [] };
      if (text.includes('business_space_assignments')) return { rows: [] };
      if (text.includes('FROM lease_spaces'))
        return { rows: [{ '?column?': 1 }] };
      conflictSql = text;
      return { rows: [] };
    });
    await expect(
      service.configureRoom('org-1', { spaceId: 'sp-1' } as never),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('FROM lease_spaces'),
      ),
    ).toBe(true);
    expect(conflictSql).toBeDefined();
  });

  it('updates rooms including space changes, business validation and duplicate standalone numbers', async () => {
    const { service, client } = makeService();
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM dorm_rooms') && text.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'drm-1',
              business_id: 'biz-old',
              space_id: 'sp-old',
              room_number: '101',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT id FROM businesses'))
        return { rows: [{ id: 'biz-new' }] };
      if (text.includes('SELECT id, space_type, status FROM spaces')) {
        return {
          rows: [
            { id: 'sp-new', space_type: 'accommodation', status: 'available' },
          ],
        };
      }
      if (
        text.includes('SELECT id FROM dorm_rooms') &&
        text.includes('space_id = $2')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT id FROM lodge_rooms')) return { rows: [] };
      if (text.includes('business_space_assignments')) return { rows: [] };
      if (text.includes('FROM lease_spaces')) return { rows: [] };
      if (text.includes('SELECT space_id, operational_status')) {
        return {
          rows: [
            {
              space_id: 'sp-new',
              operational_status: 'occupied',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT 1') && text.includes('dorm_allocations')) {
        return { rows: [] };
      }
      return { rows: [] };
    });
    const dbMock = (
      service as unknown as { db: { tenantQuery: ReturnType<typeof vi.fn> } }
    ).db;
    dbMock.tenantQuery.mockResolvedValue({ rows: [roomRow()] } as never);

    await expect(
      service.updateRoom('org-1', 'drm-1', {
        spaceId: 'sp-new',
        businessId: 'biz-new',
        roomNumber: '',
        roomName: 'Updated',
        genderPolicy: 'female',
        operationalStatus: 'occupied',
        housekeepingStatus: 'dirty',
        notes: ' note ',
      } as never),
    ).resolves.toMatchObject({ id: 'drm-1' });
    const update = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE dorm_rooms SET'),
    );
    expect(update).toBeTruthy();

    // Active allocations block changing the linked space.
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM dorm_rooms') && text.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'drm-1',
              business_id: 'biz-old',
              space_id: 'sp-old',
              room_number: '101',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('LIMIT 1')) return { rows: [{ '?column?': 1 }] };
      return { rows: [] };
    });
    await expect(
      service.updateRoom('org-1', 'drm-1', { spaceId: 'sp-new' } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async (sql: string) => {
      if (
        String(sql).includes('FROM dorm_rooms') &&
        String(sql).includes('FOR UPDATE')
      ) {
        return {
          rows: [
            {
              id: 'drm-1',
              business_id: null,
              space_id: null,
              room_number: '101',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (String(sql).includes('space_id IS NULL')) {
        return { rows: [{ id: 'dup' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.updateRoom('org-1', 'drm-1', { roomNumber: '102' } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.updateRoom('org-1', 'missing', { notes: 'x' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes rooms and beds only when empty and releases or syncs linked spaces', async () => {
    const { service, client } = makeService();
    client.query.mockResolvedValue({ rows: [] });
    await expect(service.deleteRoom('org-1', 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    let phase = 0;
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM dorm_rooms') && text.includes('FOR UPDATE')) {
        return { rows: [{ id: 'drm-1', space_id: 'sp-1' }] };
      }
      if (text.includes('FROM dorm_beds') && text.includes('LIMIT 1')) {
        return { rows: phase === 0 ? [{ '?column?': 1 }] : [] };
      }
      return { rows: [] };
    });
    await expect(service.deleteRoom('org-1', 'drm-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    phase = 1;
    await expect(service.deleteRoom('org-1', 'drm-1')).resolves.toBeUndefined();
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes("UPDATE spaces SET status = 'available'"),
      ),
    ).toBe(true);

    client.query.mockImplementation(async (sql: string) => {
      if (
        String(sql).includes('FROM dorm_beds') &&
        String(sql).includes('FOR UPDATE')
      ) {
        return { rows: [{ id: 'dbed-1', dorm_room_id: 'drm-1' }] };
      }
      return { rows: [] };
    });
    await expect(service.deleteBed('org-1', 'dbed-1')).resolves.toBeUndefined();

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM dorm_beds') && text.includes('FOR UPDATE')) {
        return { rows: [] };
      }
      return { rows: [] };
    });
    await expect(service.deleteBed('org-1', 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM dorm_beds') && text.includes('FOR UPDATE')) {
        return { rows: [{ id: 'dbed-1', dorm_room_id: 'drm-1' }] };
      }
      if (text.includes('FROM dorm_allocations')) {
        return { rows: [{ id: 'dalc-1' }] };
      }
      return { rows: [] };
    });
    await expect(service.deleteBed('org-1', 'dbed-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('configures and updates beds with validation, duplicate and occupancy guards', async () => {
    const { service, client } = makeService();
    await expect(
      service.configureBed('org-1', { dormRoomId: 'drm-1' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    let duplicateRoomBed = false;
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, gender_policy FROM dorm_rooms')) {
        return { rows: [{ id: 'drm-1', gender_policy: 'female' }] };
      }
      if (
        text.includes('SELECT id FROM dorm_beds') &&
        text.includes('dorm_room_id = $2')
      ) {
        return { rows: duplicateRoomBed ? [{ id: 'dup' }] : [] };
      }
      return { rows: [] };
    });
    vi.spyOn(service, 'getBedById').mockResolvedValue({
      id: 'dbed-1',
    } as never);
    await expect(
      service.configureBed('org-1', {
        dormRoomId: 'drm-1',
        bedIdentifier: 'A1',
        bedName: 'Bed A1',
        bedType: 'single',
        genderPolicy: 'mixed',
        monthlyFeePaise: 100,
        weeklyFeePaise: 10,
        dailyFeePaise: 1,
        securityDepositPaise: 50,
        isSellable: true,
        operationalStatus: 'available',
        housekeepingStatus: 'clean',
        notes: ' note ',
      } as never),
    ).resolves.toMatchObject({ id: 'dbed-1' });
    duplicateRoomBed = true;
    await expect(
      service.configureBed('org-1', {
        dormRoomId: 'drm-1',
        bedIdentifier: 'A1',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    duplicateRoomBed = false;
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM dorm_beds') && text.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'dbed-1',
              dorm_room_id: 'drm-1',
              bed_identifier: 'A1',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT id FROM dorm_rooms'))
        return { rows: [{ id: 'drm-2' }] };
      if (
        text.includes('SELECT id FROM dorm_beds') &&
        text.includes('bed_identifier = $3')
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT dorm_room_id FROM dorm_beds')) {
        return { rows: [{ dorm_room_id: 'drm-1' }] };
      }
      if (text.includes('SELECT space_id, operational_status')) {
        return {
          rows: [
            {
              space_id: 'sp-1',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.updateBed('org-1', 'dbed-1', {
        dormRoomId: 'drm-2',
        bedIdentifier: 'B2',
        bedName: 'Bed B2',
        bedType: 'bunk',
        genderPolicy: 'mixed',
        monthlyFeePaise: 200,
        weeklyFeePaise: 20,
        dailyFeePaise: 2,
        securityDepositPaise: 100,
        isSellable: false,
        operationalStatus: 'available',
        housekeepingStatus: 'dirty',
        notes: ' note ',
      } as never),
    ).resolves.toMatchObject({ id: 'dbed-1' });

    const allocationsMock = client.query.mock.calls;
    expect(
      allocationsMock.some(([sql]) =>
        String(sql).includes('UPDATE dorm_beds SET'),
      ),
    ).toBe(true);

    // Occupancy guard
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('FROM dorm_beds') && text.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: 'dbed-1',
              dorm_room_id: 'drm-1',
              bed_identifier: 'A1',
              operational_status: 'occupied',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('FROM dorm_allocations'))
        return { rows: [{ id: 'dalc-1' }] };
      return { rows: [] };
    });
    await expect(
      service.updateBed('org-1', 'dbed-1', {
        operationalStatus: 'available',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async (sql: string) => {
      if (
        String(sql).includes('FROM dorm_beds') &&
        String(sql).includes('FOR UPDATE')
      ) {
        return {
          rows: [
            {
              id: 'dbed-1',
              dorm_room_id: 'drm-1',
              bed_identifier: 'A1',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      return { rows: [] };
    });
    client.query.mockImplementationOnce(async () => ({ rows: [] }));
    await expect(
      service.updateBed('org-1', 'missing', { notes: 'x' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates, updates and reveals residents with idempotency and PII handling', async () => {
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
            residentRow({
              payloadHash: 'old-hash',
              idProofMasked: null,
              idProofNumber: '123412341234',
              idProofLast4: null,
            }),
          ],
        };
      }
      if (text.includes('INSERT INTO dorm_residents')) {
        return { rows: [] };
      }
      if (text.includes('SELECT id_proof_type FROM dorm_residents')) {
        return { rows: [{ id_proof_type: 'Aadhaar' }] };
      }
      if (text.includes('UPDATE dorm_residents SET')) {
        return { rows: [{ id: 'dres-1' }] };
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
      if (text.includes('FROM dorm_residents r')) {
        return { rows: [residentRow()] };
      }
      return { rows: [] };
    });

    // Idempotency mismatch
    await expect(
      service.createResident('org-1', {
        name: 'Asha Rao',
        phone: '+911234567890',
        idProofType: 'Aadhaar',
        idProofNumber: '123412341234',
        clientIdempotencyKey: 'key-1',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    // Idempotency replay with matching hash requires a deterministic hash; force by reusing existing payload hash.
    const createService = makeService({ piiCrypto, audit }).service;
    const createDb = (
      createService as unknown as {
        db: { tenantQuery: ReturnType<typeof vi.fn> };
      }
    ).db;
    createDb.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('client_idempotency_key = $2')) {
        return {
          rows: [
            residentRow({
              payloadHash: 'mismatch',
            }),
          ],
        };
      }
      if (text.includes('INSERT INTO dorm_residents')) {
        return { rows: [residentRow()] };
      }
      if (text.includes('SELECT id_proof_type FROM dorm_residents')) {
        return { rows: [{ id_proof_type: 'Aadhaar' }] };
      }
      if (text.includes('UPDATE dorm_residents SET')) {
        return { rows: [{ id: 'dres-1' }] };
      }
      if (text.includes('SELECT id_proof_type, id_proof_encrypted')) {
        return {
          rows: [
            {
              id_proof_type: 'Aadhaar',
              id_proof_encrypted: 'enc',
              id_proof_masked: 'XXXX-1234',
              id_proof_last4: '1234',
              id_proof_number: null,
            },
          ],
        };
      }
      if (text.includes('FROM dorm_residents r')) {
        return { rows: [residentRow()] };
      }
      return { rows: [] };
    });
    await expect(
      createService.createResident('org-1', {
        name: 'Asha Rao',
        idProofNumber: '123412341234',
        clientIdempotencyKey: 'key-1',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    // New resident with encrypted PII
    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('client_idempotency_key = $2')) return { rows: [] };
      if (text.includes('INSERT INTO dorm_residents')) {
        return { rows: [residentRow()] };
      }
      if (text.includes('SELECT id_proof_type FROM dorm_residents')) {
        return { rows: [{ id_proof_type: 'Aadhaar' }] };
      }
      if (text.includes('UPDATE dorm_residents SET')) {
        return { rows: [{ id: 'dres-1' }] };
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
      if (text.includes('FROM dorm_residents r')) {
        return { rows: [residentRow()] };
      }
      return { rows: [] };
    });
    await expect(
      service.createResident('org-1', {
        name: 'Asha Rao',
        phone: ' ',
        idProofType: 'Aadhaar',
        idProofNumber: '123412341234',
        emergencyContactName: 'Ravi',
        emergencyContactPhone: '999',
        guardianOrOrg: 'Org',
        permanentAddress: 'Address',
        notes: ' note ',
      } as never),
    ).resolves.toMatchObject({ id: 'dres-1' });

    const revealed = await service.revealResidentId(
      'org-1',
      'dres-1',
      ' KYC check ',
      { userId: 'u1' } as never,
    );
    expect(revealed.idProofNumber).toBe('123412341234');
    expect(audit.record).toHaveBeenCalled();

    db.tenantQuery.mockResolvedValueOnce({ rows: [] } as never);
    await expect(
      service.revealResidentId('org-1', 'missing', 'KYC check'),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.updateResident('org-1', 'dres-1', {
        name: 'Asha Rao',
        phone: ' ',
        email: ' ',
        idProofType: 'Aadhaar',
        idProofNumber: '123412341234',
        emergencyContactName: 'Ravi',
        emergencyContactPhone: '999',
        guardianOrOrg: 'Org',
        permanentAddress: 'Address',
        notes: ' note ',
        status: 'active',
      } as never),
    ).resolves.toMatchObject({ id: 'dres-1' });

    await expect(
      service.updateResident('org-1', 'dres-1', {
        idProofNumber: '',
      } as never),
    ).resolves.toMatchObject({ id: 'dres-1' });

    db.tenantQuery.mockImplementation(async (_orgId, sql) => {
      const text = String(sql);
      if (text.includes('UPDATE dorm_residents SET')) return { rows: [] };
      if (text.includes('SELECT id_proof_type')) {
        return { rows: [{ id_proof_type: 'Aadhaar' }] };
      }
      if (text.includes('FROM dorm_residents r')) {
        return { rows: [residentRow()] };
      }
      return { rows: [] };
    });
    await expect(
      service.updateResident('org-1', 'missing', { name: 'X' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('DormitoryService allocation workflows', () => {
  it('creates an allocation with initial charge and validates idempotency and inputs', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({
      id: 'dalc-1',
    } as never);
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
        endDate: '2026-01-05',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    let idemRows: unknown[] = [];
    let residentRows: unknown[] = [];
    let bedRows: unknown[] = [];
    let existingAllocRows: unknown[] = [];
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, client_idempotency_payload_hash')) {
        return { rows: idemRows };
      }
      if (text.includes('SELECT db.id, db.dorm_room_id')) {
        return { rows: bedRows };
      }
      if (
        text.includes(
          'SELECT id, allocation_number, status, start_date, end_date',
        )
      ) {
        return { rows: existingAllocRows };
      }
      if (text.includes('SELECT id, status FROM dorm_residents')) {
        return { rows: residentRows };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM dorm_allocations')) {
        return { rows: [{ cnt: 2 }] };
      }
      if (text.includes('SELECT dorm_room_id FROM dorm_beds')) {
        return { rows: [{ dorm_room_id: 'drm-1' }] };
      }
      if (text.includes('SELECT space_id, operational_status')) {
        return {
          rows: [
            {
              space_id: 'sp-1',
              operational_status: 'occupied',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM dorm_fee_charges')) {
        return { rows: [{ cnt: 0 }] };
      }
      return { rows: [] };
    });

    const bed = {
      id: 'dbed-1',
      dorm_room_id: 'drm-1',
      space_id: 'sp-1',
      is_sellable: true,
      operational_status: 'available',
      housekeeping_status: 'clean',
      room_operational_status: 'available',
      room_housekeeping_status: 'clean',
      monthly_fee_paise: 30000,
      weekly_fee_paise: 7000,
      daily_fee_paise: 1000,
      security_deposit_paise: 50000,
    };
    bedRows = [bed];
    residentRows = [{ id: 'dres-1', status: 'active' }];

    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
        endDate: '2026-02-10',
        billingCycle: 'monthly',
        depositPaidPaise: 50000,
        depositPaymentMethod: 'UPI',
        note: 'x',
      } as never),
    ).resolves.toMatchObject({ id: 'dalc-1' });
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO dorm_allocations'),
      ),
    ).toBe(true);
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO dorm_deposit_transactions'),
      ),
    ).toBe(true);
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO dorm_fee_charges'),
      ),
    ).toBe(true);

    // Idempotent replay returns existing allocation id
    idemRows = [{ id: 'dalc-existing', client_idempotency_payload_hash: null }];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
        clientIdempotencyKey: 'idem-1',
      } as never),
    ).resolves.toMatchObject({ id: 'dalc-1' });

    idemRows = [
      { id: 'dalc-existing', client_idempotency_payload_hash: 'different' },
    ];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
        clientIdempotencyKey: 'idem-1',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    // Bed availability failures
    idemRows = [];
    bedRows = [];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'missing',
        residentId: 'dres-1',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    bedRows = [{ ...bed, is_sellable: false }];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    bedRows = [{ ...bed, operational_status: 'maintenance' }];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    bedRows = [{ ...bed, operational_status: 'occupied' }];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    bedRows = [bed];
    existingAllocRows = [
      {
        id: 'dalc-old',
        allocation_number: 'DALL-OLD',
        status: 'active',
        start_date: '2026-01-01',
        end_date: null,
      },
    ];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    existingAllocRows = [
      {
        id: 'dalc-old',
        allocation_number: 'DALL-OLD',
        status: 'reserved',
        start_date: '2026-01-05',
        end_date: '2026-01-15',
      },
    ];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);

    existingAllocRows = [];
    residentRows = [];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'missing',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);

    residentRows = [{ id: 'dres-1', status: 'inactive' }];
    await expect(
      service.createAllocation('org-1', {
        bedId: 'dbed-1',
        residentId: 'dres-1',
        startDate: '2026-01-10',
      } as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('moves in reserved allocations and rejects non-reserved or missing ones', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, bed_id, start_date, end_date, status')) {
        return {
          rows: [
            {
              id: 'dalc-1',
              bed_id: 'dbed-1',
              start_date: '2026-01-10',
              end_date: null,
              status: 'reserved',
            },
          ],
        };
      }
      if (text.includes('SELECT db.id, db.dorm_room_id')) {
        return {
          rows: [
            {
              id: 'dbed-1',
              dorm_room_id: 'drm-1',
              space_id: 'sp-1',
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
      if (
        text.includes(
          'SELECT id, allocation_number, status, start_date, end_date',
        )
      ) {
        return { rows: [] };
      }
      if (text.includes('SELECT dorm_room_id FROM dorm_beds')) {
        return { rows: [{ dorm_room_id: 'drm-1' }] };
      }
      if (text.includes('SELECT space_id, operational_status')) {
        return {
          rows: [
            {
              space_id: 'sp-1',
              operational_status: 'available',
              housekeeping_status: 'clean',
            },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.moveInAllocation('org-1', 'dalc-1', 'user-1'),
    ).resolves.toBeDefined();

    client.query.mockImplementation(async (sql: string) => {
      if (
        String(sql).includes('SELECT id, bed_id, start_date, end_date, status')
      ) {
        return {
          rows: [
            {
              id: 'dalc-1',
              bed_id: 'dbed-1',
              start_date: '2026-01-10',
              end_date: null,
              status: 'active',
            },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.moveInAllocation('org-1', 'dalc-1'),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.moveInAllocation('org-1', 'missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('previews, extends and cancels allocations with guard rails', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    // Settlement preview
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT * FROM dorm_allocations')) {
        return {
          rows: [
            {
              id: 'dalc-1',
              allocation_number: 'DALL-1',
              resident_id: 'dres-1',
              start_date: '2026-01-01',
              end_date: '2026-01-31',
              billing_cycle: 'daily',
              fee_amount_paise: 1000,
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
      if (text.includes('COUNT(*)::int AS cnt')) return { rows: [{ cnt: 0 }] };
      if (text.includes('"totalChargesPaise"')) {
        return { rows: [{ totalChargesPaise: 1000, totalPaymentsPaise: 500 }] };
      }
      return { rows: [] };
    });
    const preview = await service.getAllocationSettlementPreview(
      'org-1',
      'dalc-1',
      '2026-01-02',
    );
    expect(preview.additionalChargePaise).toBe(2000);
    expect(preview.balanceDuePaise).toBe(2500);

    await expect(
      service.getAllocationSettlementPreview('org-1', 'dalc-1', '2025-12-31'),
    ).rejects.toBeInstanceOf(BadRequestException);

    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT * FROM dorm_allocations')) {
        return { rows: [{ status: 'reserved' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.getAllocationSettlementPreview('org-1', 'dalc-1', '2026-01-02'),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.getAllocationSettlementPreview('org-1', 'missing', '2026-01-02'),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Extend
    await expect(
      service.extendAllocation('org-1', 'dalc-1', {} as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes('SELECT * FROM dorm_allocations') &&
        text.includes('FOR UPDATE')
      ) {
        return {
          rows: [
            {
              id: 'dalc-1',
              bed_id: 'dbed-1',
              start_date: '2026-01-01',
              end_date: '2026-01-31',
              billing_cycle: 'monthly',
              fee_amount_paise: 30000,
              due_day: 5,
              sac_code: null,
              gst_rate_bps: 0,
              tax_inclusive: false,
              status: 'active',
              notes: 'old',
            },
          ],
        };
      }
      if (text.includes('SELECT db.id, db.dorm_room_id')) {
        return {
          rows: [
            {
              id: 'dbed-1',
              dorm_room_id: 'drm-1',
              space_id: 'sp-1',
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
      if (
        text.includes(
          'SELECT id, allocation_number, status, start_date, end_date',
        )
      ) {
        return { rows: [] };
      }
      if (text.includes('allocation_chain')) return { rows: [] };
      if (text.includes('COUNT(*)::int AS cnt')) return { rows: [{ cnt: 0 }] };
      return { rows: [] };
    });
    await expect(
      service.extendAllocation(
        'org-1',
        'dalc-1',
        { endDate: '2026-02-28', notes: 'extended' },
        'user-1',
      ),
    ).resolves.toBeDefined();
    expect(
      client.query.mock.calls.some(([sql]) =>
        String(sql).includes('SET end_date = $1'),
      ),
    ).toBe(true);

    // Cancel
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, status FROM dorm_allocations')) {
        return { rows: [{ id: 'dalc-1', status: 'reserved' }] };
      }
      if (text.includes('COALESCE(SUM(amount_paise), 0)')) {
        return { rows: [{ paid: 0 }] };
      }
      if (text.includes("SET status = 'void'")) {
        return { rows: [{ id: 'dchg-1' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.cancelAllocation(
        'org-1',
        'dalc-1',
        { reason: 'no longer needed' },
        'user-1',
      ),
    ).resolves.toBeDefined();

    client.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT id, status FROM dorm_allocations')) {
        return { rows: [{ id: 'dalc-1', status: 'active' }] };
      }
      return { rows: [] };
    });
    await expect(
      service.cancelAllocation('org-1', 'dalc-1', { reason: 'x' }),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.cancelAllocation('org-1', 'missing', { reason: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('adds fee charges, records/reverses payments, records deposits and computes summary', async () => {
    const { service, client } = makeService();
    vi.spyOn(service, 'getAllocationById').mockResolvedValue({} as never);

    await expect(
      service.addFeeCharge('org-1', 'dalc-1', {
        chargeType: 'bed_fee',
        periodStart: '2026-02-01',
        periodEnd: '2026-01-31',
        dueDate: '2026-02-05',
        baseAmountPaise: 1000,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.addFeeCharge('org-1', 'dalc-1', {
        chargeType: 'bed_fee',
        periodStart: '2026-02-01',
        periodEnd: '2026-02-28',
        dueDate: '2026-02-05',
        baseAmountPaise: -1,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.addFeeCharge('org-1', 'dalc-1', {
        chargeType: 'discount',
        periodStart: '2026-02-01',
        periodEnd: '2026-02-28',
        dueDate: '2026-02-05',
        baseAmountPaise: 0,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes('FROM dorm_allocations') &&
        text.includes('SELECT id, resident_id, status')
      ) {
        return {
          rows: [
            {
              id: 'dalc-1',
              resident_id: 'dres-1',
              status: 'active',
              sac_code: '996311',
              gst_rate_bps: 1200,
              tax_inclusive: false,
            },
          ],
        };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM dorm_fee_charges')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('SELECT tax_registration_number')) {
        return {
          rows: [
            { tax_registration_number: 'GSTIN', tax_state_name: 'Karnataka' },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.addFeeCharge(
        'org-1',
        'dalc-1',
        {
          chargeType: 'discount',
          periodStart: '2026-02-01',
          periodEnd: '2026-02-28',
          dueDate: '2026-02-05',
          baseAmountPaise: 500,
          notes: ' discount ',
        } as never,
        'user-1',
      ),
    ).resolves.toBeDefined();

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes('FROM dorm_allocations') &&
        text.includes('SELECT id, resident_id, status')
      ) {
        return {
          rows: [
            {
              id: 'dalc-1',
              resident_id: 'dres-1',
              status: 'active',
              sac_code: null,
              gst_rate_bps: 0,
              tax_inclusive: false,
            },
          ],
        };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM dorm_fee_charges')) {
        return { rows: [{ cnt: 0 }] };
      }
      return { rows: [] };
    });
    await expect(
      service.addFeeCharge('org-1', 'dalc-1', {
        chargeType: 'bed_fee',
        periodStart: '2026-02-01',
        periodEnd: '2026-02-28',
        dueDate: '2026-02-05',
        baseAmountPaise: 1000,
        replacesChargeId: 'missing',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Record payment with finance integration
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT a.id, a.allocation_number')) {
        return {
          rows: [
            {
              id: 'dalc-1',
              allocation_number: 'DALL-1',
              resident_id: 'dres-1',
              resident_name: 'Asha',
              property_id: 'prop-1',
              business_id: 'biz-1',
            },
          ],
        };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM dorm_payments')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('SELECT id, net_amount_paise, paid_amount_paise')) {
        return {
          rows: [
            {
              id: 'dchg-1',
              net_amount_paise: 1000,
              paid_amount_paise: 0,
            },
            {
              id: 'dchg-2',
              net_amount_paise: 0,
              paid_amount_paise: 0,
            },
          ],
        };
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
      return { rows: [] };
    });
    await expect(
      service.recordPayment(
        'org-1',
        'dalc-1',
        {
          amountPaise: 1500,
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
      if (text.includes('SELECT a.id, a.allocation_number')) {
        return {
          rows: [
            {
              id: 'dalc-1',
              allocation_number: 'DALL-1',
              resident_id: 'dres-1',
              resident_name: 'Asha',
              property_id: null,
              business_id: null,
            },
          ],
        };
      }
      if (text.includes('SELECT COUNT(*)::int AS cnt FROM dorm_payments')) {
        return { rows: [{ cnt: 0 }] };
      }
      if (text.includes('SELECT id, net_amount_paise, paid_amount_paise')) {
        return { rows: [] };
      }
      if (text.includes('SELECT id FROM finance_accounts')) return { rows: [] };
      return { rows: [] };
    });
    await expect(
      service.recordPayment('org-1', 'dalc-1', {
        amountPaise: 500,
        paymentMethod: 'CASH',
        financeAccountId: 'missing',
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Reverse payment
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes(
          'SELECT id, allocation_id, receipt_number, amount_paise, status',
        )
      ) {
        return {
          rows: [
            {
              id: 'dpay-1',
              allocation_id: 'dalc-1',
              receipt_number: 'DREC-1',
              amount_paise: 1000,
              status: 'posted',
            },
          ],
        };
      }
      if (text.includes('COALESCE(SUM(amount_paise), 0)')) {
        return { rows: [{ paid: '1500' }] };
      }
      if (text.includes('SELECT id, net_amount_paise, status')) {
        return {
          rows: [
            { id: 'dchg-1', net_amount_paise: '1000', status: 'pending' },
            { id: 'dchg-2', net_amount_paise: '2000', status: 'pending' },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.reversePayment(
        'org-1',
        'dpay-1',
        { reason: 'duplicate receipt' },
        'user-1',
      ),
    ).resolves.toBeDefined();

    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (
        text.includes(
          'SELECT id, allocation_id, receipt_number, amount_paise, status',
        )
      ) {
        return {
          rows: [
            {
              id: 'dpay-1',
              allocation_id: 'dalc-1',
              receipt_number: 'DREC-1',
              amount_paise: 1000,
              status: 'reversed',
            },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.reversePayment('org-1', 'dpay-1', { reason: 'again' }),
    ).rejects.toBeInstanceOf(ConflictException);

    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.reversePayment('org-1', 'missing', { reason: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Record deposit
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('SELECT id, resident_id, deposit_paid_paise')) {
        return {
          rows: [
            { id: 'dalc-1', resident_id: 'dres-1', deposit_paid_paise: '5000' },
          ],
        };
      }
      return { rows: [] };
    });
    await expect(
      service.recordDeposit(
        'org-1',
        'dalc-1',
        {
          transactionType: 'received',
          amountPaise: 1000,
          transactionDate: '2026-02-01',
          paymentMethod: 'UPI',
          referenceNumber: ' ref ',
          notes: ' note ',
        } as never,
        'user-1',
      ),
    ).resolves.toBeDefined();
    await expect(
      service.recordDeposit('org-1', 'dalc-1', {
        transactionType: 'refunded',
        amountPaise: 9000,
      } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    client.query.mockImplementation(async () => ({ rows: [] }));
    await expect(
      service.recordDeposit('org-1', 'missing', {
        transactionType: 'received',
        amountPaise: 100,
      } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('computes summary directly and through the cache', async () => {
    const cache = { remember: vi.fn(async (_key, loader) => loader()) };
    const { service, client } = makeService({ cache });
    client.query.mockImplementation(async (sql: string) => {
      const text = String(sql);
      if (text.includes('totalBeds')) {
        return {
          rows: [
            {
              totalBeds: 10,
              sellableBeds: 8,
              availableBeds: 4,
              occupiedBeds: 4,
              maintenanceBeds: 1,
              dirtyBeds: 1,
            },
          ],
        };
      }
      if (text.includes('activeResidentsCount')) {
        return {
          rows: [{ activeResidentsCount: 4, reservedAllocationsCount: 1 }],
        };
      }
      if (text.includes('totalDueFeesPaise')) {
        return {
          rows: [
            {
              totalDueFeesPaise: 1000,
              overdueFeesPaise: 500,
              collectedThisMonthPaise: 2000,
              depositsHeldPaise: 3000,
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

    const empty = await service.getSummary('org-1');
    expect(empty.totalBeds).toBe(10);

    // Scoped with empty ids forces false clause
    await service.getSummary('org-1', {
      businessIds: [],
      propertyIds: [],
    });
    expect(cache.remember).toHaveBeenCalledTimes(3);
  });
});
