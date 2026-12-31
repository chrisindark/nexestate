import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { MemberScope } from '../common/types.js';
import { LodgeController } from './lodge.controller.js';

function scopedUser(scopes: MemberScope[]): AuthenticatedUser {
  return {
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'staff@example.com',
    fullName: 'Staff',
    role: 'member',
    memberRole: 'member',
    scopes,
  };
}

function setup() {
  const service = {
    getSummary: vi.fn(async () => ({ occupancy: 1 })),
    getUnconfiguredSpaces: vi.fn(async () => [
      { propertyId: 'prop-1' },
      { propertyId: 'prop-2' },
    ]),
    getRooms: vi.fn(async () => [
      { id: 'room-1', businessId: 'biz-1', propertyId: 'prop-1' },
    ]),
    getSpacePropertyId: vi.fn(async () => 'prop-1'),
    configureRoom: vi.fn(async () => ({ id: 'room-1' })),
    getRoomScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    updateRoom: vi.fn(async () => ({ id: 'room-1' })),
    deleteRoom: vi.fn(async () => undefined),
    getFloorAvailability: vi.fn(async () => [
      { floorId: 'f-1', businessId: 'biz-1', propertyId: 'prop-1' },
    ]),
    getAvailableRooms: vi.fn(async () => [
      { id: 'room-1', businessId: 'biz-1', propertyId: 'prop-1' },
    ]),
    getGuests: vi.fn(async () => [{ id: 'guest-1' }]),
    getGuestScope: vi.fn(async () => [
      { businessId: 'biz-1', propertyId: 'prop-1' },
    ]),
    revealGuestId: vi.fn(async () => ({ idNumber: 'X123' })),
    createGuest: vi.fn(async () => ({ id: 'guest-1' })),
    updateGuest: vi.fn(async () => ({ id: 'guest-1' })),
    getReservations: vi.fn(async () => [{ id: 'res-1' }]),
    getReservationById: vi.fn(async () => ({ id: 'res-1' })),
    getReservationScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    createReservation: vi.fn(async () => ({ id: 'res-1' })),
    updateReservation: vi.fn(async () => ({ id: 'res-1' })),
    checkInReservation: vi.fn(async () => ({ id: 'res-1' })),
    revertCheckInReservation: vi.fn(async () => ({ id: 'res-1' })),
    addReservationGuest: vi.fn(async () => ({ id: 'res-1' })),
    removeReservationGuest: vi.fn(async () => ({ id: 'res-1' })),
    getReservationSettlementPreview: vi.fn(async () => ({ totalPaise: 0 })),
    extendReservation: vi.fn(async () => ({ id: 'res-1' })),
    checkOutReservation: vi.fn(async () => ({ id: 'res-1' })),
    cancelReservation: vi.fn(async () => ({ id: 'res-1' })),
    markNoShowReservation: vi.fn(async () => ({ id: 'res-1' })),
    addFolioCharge: vi.fn(async () => ({ id: 'chg-1' })),
    getChargeScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    voidFolioCharge: vi.fn(async () => ({ id: 'chg-1' })),
    recordPayment: vi.fn(async () => ({ id: 'pay-1' })),
    getPaymentScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    reversePayment: vi.fn(async () => ({ id: 'pay-1' })),
  };
  const controller = new LodgeController(service as never);
  return { controller, service };
}

describe('LodgeController coverage', () => {
  it('delegates reads and filters rooms by scope', async () => {
    const { controller, service } = setup();
    await controller.getSummary('org-1', undefined);
    expect(service.getSummary).toHaveBeenCalledWith('org-1', {
      businessIds: 'all',
      propertyIds: 'all',
    });

    await controller.getUnconfiguredSpaces('org-1', undefined);
    const user = scopedUser([
      {
        id: 's-1',
        module: 'lodge',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'read',
      },
    ]);
    await expect(
      controller.getUnconfiguredSpaces('org-1', user),
    ).resolves.toEqual([{ propertyId: 'prop-1' }]);

    await controller.getFloorAvailability('org-1', user, {
      propertyId: 'prop-1',
    } as never);
    await controller.getFloorAvailability('org-1', undefined, {} as never);

    await controller.getAvailableRooms('org-1', user, {
      propertyId: 'prop-1',
      checkInDate: '2026-12-01',
      checkOutDate: '2026-12-02',
    } as never);
    await controller.getRooms('org-1', user, { propertyId: 'prop-1' } as never);
    await controller.getRooms('org-1', undefined, {} as never);

    await controller.getGuests('org-1', user, {
      search: 'a',
      updatedSince: '2026-12-01',
    } as never);
    expect(service.getGuests).toHaveBeenCalledWith(
      'org-1',
      'a',
      { businessIds: [], propertyIds: ['prop-1'] },
      '2026-12-01',
    );

    await controller.getReservations('org-1', user, {
      status: 'confirmed',
      roomId: 'room-1',
      guestId: 'guest-1',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      view: 'calendar',
      updatedSince: '2026-12-01',
    } as never);
    expect(service.getReservations).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        status: 'confirmed',
        scope: { businessIds: [], propertyIds: ['prop-1'] },
      }),
    );
    await expect(
      controller.getReservation('org-1', user, { id: 'res-1' }),
    ).resolves.toEqual({ id: 'res-1' });
  });

  it('configures rooms and handles scope fallbacks', async () => {
    const { controller, service } = setup();
    await controller.configureRoom('org-1', undefined, {
      spaceId: 'sp-1',
      businessId: 'biz-1',
    } as never);
    await controller.configureRoom('org-1', undefined, {} as never);

    await controller.updateRoom('org-1', undefined, { id: 'room-1' }, {
      spaceId: 'sp-1',
    } as never);
    await controller.updateRoom('org-1', undefined, { id: 'room-1' }, {
      spaceId: null,
    } as never);
    service.getRoomScope.mockResolvedValueOnce({
      businessId: null,
      propertyId: null,
    });
    await controller.updateRoom(
      'org-1',
      undefined,
      { id: 'room-1' },
      {} as never,
    );

    await controller.deleteRoom('org-1', undefined, { id: 'room-1' });
    service.getRoomScope.mockResolvedValueOnce({
      businessId: null,
      propertyId: null,
    });
    await controller.deleteRoom('org-1', undefined, { id: 'room-1' });

    const user = scopedUser([
      {
        id: 's-1',
        module: 'lodge',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'operate',
      },
    ]);
    await expect(
      controller.deleteRoom('org-1', user, { id: 'room-1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('handles guests and reservations with scope checks', async () => {
    const { controller, service } = setup();
    await controller.revealGuestId(
      'org-1',
      undefined,
      { id: 'guest-1' },
      { reason: 'verify' },
    );
    service.getGuestScope.mockResolvedValueOnce([]);
    await controller.revealGuestId(
      'org-1',
      undefined,
      { id: 'guest-2' },
      { reason: 'verify' },
    );
    await controller.createGuest('org-1', { name: 'G' } as never);
    await controller.updateGuest('org-1', undefined, { id: 'guest-1' }, {
      name: 'G2',
    } as never);

    await controller.createReservation('org-1', undefined, {
      roomId: 'room-1',
      guestId: 'guest-1',
      additionalGuestIds: ['guest-2', 'guest-1'],
    } as never);
    expect(service.createReservation).toHaveBeenCalled();

    await controller.updateReservation('org-1', undefined, { id: 'res-1' }, {
      roomId: 'room-2',
    } as never);
    await controller.updateReservation(
      'org-1',
      undefined,
      { id: 'res-1' },
      {} as never,
    );

    await controller.checkInReservation(
      'org-1',
      undefined,
      { id: 'res-1' },
      {} as never,
    );
    await controller.revertCheckInReservation(
      'org-1',
      undefined,
      { id: 'res-1' },
      {} as never,
    );
    await controller.addReservationGuest('org-1', undefined, { id: 'res-1' }, {
      guestId: 'guest-1',
    } as never);
    await controller.removeReservationGuest(
      'org-1',
      undefined,
      { id: 'res-1', guestId: 'guest-1' },
      { reason: 'r' } as never,
    );
    await controller.getReservationSettlementPreview(
      'org-1',
      undefined,
      { id: 'res-1' },
      '2026-12-31',
    );
    await controller.getReservationSettlementPreview(
      'org-1',
      undefined,
      { id: 'res-1' },
      undefined,
    );
    await controller.extendReservation(
      'org-1',
      undefined,
      { id: 'res-1' },
      {} as never,
    );
    await controller.checkOutReservation(
      'org-1',
      undefined,
      { id: 'res-1' },
      {} as never,
    );
    await controller.cancelReservation('org-1', undefined, { id: 'res-1' }, {
      reason: 'r',
    } as never);
    await controller.markNoShow('org-1', undefined, { id: 'res-1' }, {
      reason: 'r',
    } as never);
    await controller.addFolioCharge(
      'org-1',
      undefined,
      { id: 'res-1' },
      {} as never,
    );
    await controller.voidFolioCharge(
      'org-1',
      undefined,
      { chargeId: 'chg-1' },
      { reason: 'r' } as never,
    );
    await controller.recordPayment(
      'org-1',
      undefined,
      { id: 'res-1' },
      {} as never,
    );
    await controller.reversePayment(
      'org-1',
      undefined,
      { paymentId: 'pay-1' },
      { reason: 'r' } as never,
    );

    expect(service.checkInReservation).toHaveBeenCalled();
    expect(service.checkOutReservation).toHaveBeenCalled();
    expect(service.reversePayment).toHaveBeenCalled();
  });

  it('computes canManage for scoped members on reservation updates', async () => {
    const { controller, service } = setup();
    const operateUser = scopedUser([
      {
        id: 's-1',
        module: 'lodge',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'operate',
      },
    ]);
    await controller.updateReservation(
      'org-1',
      operateUser,
      { id: 'res-1' },
      {} as never,
    );
    expect(service.updateReservation).toHaveBeenLastCalledWith(
      'org-1',
      'res-1',
      {},
      operateUser,
      { canManage: false },
    );

    service.getReservationScope.mockResolvedValueOnce({
      businessId: null,
      propertyId: null,
    });
    const orgManageUser: AuthenticatedUser = {
      ...operateUser,
      scopes: [
        {
          id: 's-2',
          module: 'lodge',
          scopeType: 'organization',
          scopeId: 'org-1',
          accessLevel: 'manage',
        },
      ],
    };
    await controller.updateReservation(
      'org-1',
      orgManageUser,
      { id: 'res-1' },
      {} as never,
    );
    expect(service.updateReservation).toHaveBeenLastCalledWith(
      'org-1',
      'res-1',
      {},
      orgManageUser,
      { canManage: true },
    );
  });
});
