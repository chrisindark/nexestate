import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { MemberScope } from '../common/types.js';
import { DormitoryController } from './dormitory.controller.js';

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
    getSummary: vi.fn(async () => ({ totalBeds: 1 })),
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
    getAvailableBeds: vi.fn(async () => [
      { id: 'bed-1', businessId: 'biz-1', propertyId: 'prop-1' },
    ]),
    getBeds: vi.fn(async () => [
      { id: 'bed-1', businessId: 'biz-1', propertyId: 'prop-1' },
    ]),
    configureBed: vi.fn(async () => ({ id: 'bed-1' })),
    getBedScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    updateBed: vi.fn(async () => ({ id: 'bed-1' })),
    deleteBed: vi.fn(async () => undefined),
    getResidents: vi.fn(async () => [{ id: 'res-1' }]),
    getResidentScope: vi.fn(async () => [
      { businessId: 'biz-1', propertyId: 'prop-1' },
    ]),
    revealResidentId: vi.fn(async () => ({ idNumber: 'X123' })),
    createResident: vi.fn(async () => ({ id: 'res-1' })),
    updateResident: vi.fn(async () => ({ id: 'res-1' })),
    getAllocations: vi.fn(async () => [{ id: 'alloc-1' }]),
    getAllocationById: vi.fn(async () => ({ id: 'alloc-1' })),
    getAllocationScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    createAllocation: vi.fn(async () => ({ id: 'alloc-1' })),
    updateAllocation: vi.fn(async () => ({ id: 'alloc-1' })),
    moveInAllocation: vi.fn(async () => ({ id: 'alloc-1' })),
    revertMoveInAllocation: vi.fn(async () => ({ id: 'alloc-1' })),
    getAllocationSettlementPreview: vi.fn(async () => ({ totalPaise: 0 })),
    extendAllocation: vi.fn(async () => ({ id: 'alloc-1' })),
    moveOutAllocation: vi.fn(async () => ({ id: 'alloc-1' })),
    transferBed: vi.fn(async () => ({ id: 'alloc-1' })),
    cancelAllocation: vi.fn(async () => ({ id: 'alloc-1' })),
    addFeeCharge: vi.fn(async () => ({ id: 'chg-1' })),
    getChargeScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    voidFeeCharge: vi.fn(async () => ({ id: 'chg-1' })),
    recordPayment: vi.fn(async () => ({ id: 'pay-1' })),
    getPaymentScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    reversePayment: vi.fn(async () => ({ id: 'pay-1' })),
    recordDeposit: vi.fn(async () => ({ id: 'dep-1' })),
  };
  const controller = new DormitoryController(service as never);
  return { controller, service };
}

describe('DormitoryController', () => {
  it('delegates reads and filters results by scope', async () => {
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
        module: 'dormitory',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'read',
      },
    ]);
    const spaces = await controller.getUnconfiguredSpaces('org-1', user);
    expect(spaces).toEqual([{ propertyId: 'prop-1' }]);

    const rooms = await controller.getRooms('org-1', user, {
      propertyId: 'prop-1',
    } as never);
    expect(rooms).toHaveLength(1);
    await controller.getRooms('org-1', undefined, {} as never);

    const floors = await controller.getFloorAvailability('org-1', user, {
      propertyId: 'prop-1',
    } as never);
    expect(floors).toHaveLength(1);

    const beds = await controller.getAvailableBeds('org-1', user, {
      propertyId: 'prop-1',
      startDate: '2026-12-01',
      endDate: '2026-12-02',
    } as never);
    expect(beds).toHaveLength(1);
    await controller.getBeds('org-1', user, { propertyId: 'prop-1' } as never);
    await controller.getBeds('org-1', undefined, {} as never);

    await controller.getResidents('org-1', user, {
      search: 'a',
      updatedSince: '2026-12-01',
    } as never);
    expect(service.getResidents).toHaveBeenCalledWith(
      'org-1',
      'a',
      { businessIds: [], propertyIds: ['prop-1'] },
      '2026-12-01',
    );

    await controller.getAllocations('org-1', user, {
      status: 'active',
      bedId: 'bed-1',
      residentId: 'res-1',
      updatedSince: '2026-12-01',
    } as never);
    expect(service.getAllocations).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        status: 'active',
        scope: { businessIds: [], propertyIds: ['prop-1'] },
      }),
    );

    const allocation = await controller.getAllocation('org-1', user, {
      id: 'alloc-1',
    });
    expect(allocation).toEqual({ id: 'alloc-1' });
  });

  it('configures rooms and beds with scope enforcement', async () => {
    const { controller, service } = setup();
    await controller.configureRoom('org-1', undefined, {
      spaceId: 'sp-1',
      businessId: 'biz-1',
    } as never);
    expect(service.configureRoom).toHaveBeenCalled();
    expect(service.getSpacePropertyId).toHaveBeenCalledWith('org-1', 'sp-1');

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

    await controller.configureBed('org-1', undefined, {
      dormRoomId: 'room-1',
    } as never);
    await controller.updateBed('org-1', undefined, { id: 'bed-1' }, {
      dormRoomId: 'room-2',
    } as never);
    service.getBedScope.mockResolvedValueOnce({
      businessId: null,
      propertyId: null,
    });
    await controller.updateBed(
      'org-1',
      undefined,
      { id: 'bed-1' },
      {} as never,
    );
    await controller.deleteBed('org-1', undefined, { id: 'bed-1' });
    service.getBedScope.mockResolvedValueOnce({
      businessId: null,
      propertyId: null,
    });
    await controller.deleteBed('org-1', undefined, { id: 'bed-1' });
  });

  it('handles residents with scope checks', async () => {
    const { controller, service } = setup();
    await controller.revealResidentId(
      'org-1',
      undefined,
      { id: 'res-1' },
      { reason: 'verify' },
    );
    expect(service.revealResidentId).toHaveBeenCalledWith(
      'org-1',
      'res-1',
      'verify',
      undefined,
    );

    service.getResidentScope.mockResolvedValueOnce([]);
    await controller.revealResidentId(
      'org-1',
      undefined,
      { id: 'res-2' },
      { reason: 'verify' },
    );

    await controller.createResident('org-1', { name: 'R' } as never);
    await controller.updateResident('org-1', undefined, { id: 'res-1' }, {
      name: 'R2',
    } as never);
    expect(service.updateResident).toHaveBeenCalledWith('org-1', 'res-1', {
      name: 'R2',
    });

    const user = scopedUser([
      {
        id: 's-1',
        module: 'dormitory',
        scopeType: 'property',
        scopeId: 'prop-2',
        accessLevel: 'read',
      },
    ]);
    await expect(
      controller.updateResident('org-1', user, { id: 'res-1' }, {
        name: 'R2',
      } as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('delegates allocation lifecycle and fee operations', async () => {
    const { controller, service } = setup();
    await controller.createAllocation('org-1', undefined, {
      bedId: 'bed-1',
      residentId: 'res-1',
    } as never);
    expect(service.createAllocation).toHaveBeenCalled();
    service.getResidentScope.mockResolvedValueOnce([]);
    await controller.createAllocation('org-1', undefined, {
      bedId: 'bed-1',
      residentId: 'res-new',
    } as never);

    await controller.updateAllocation('org-1', undefined, { id: 'alloc-1' }, {
      bedId: 'bed-2',
    } as never);
    await controller.updateAllocation(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      {} as never,
    );

    await controller.moveInAllocation('org-1', undefined, { id: 'alloc-1' });
    await controller.revertMoveInAllocation(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      { reason: 'r' } as never,
    );
    await controller.getAllocationSettlementPreview(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      '2026-12-31',
    );
    await controller.getAllocationSettlementPreview(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      undefined,
    );
    await controller.extendAllocation(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      {} as never,
    );
    await controller.moveOutAllocation(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      {} as never,
    );
    await controller.transferBed('org-1', undefined, { id: 'alloc-1' }, {
      targetBedId: 'bed-2',
    } as never);
    await controller.cancelAllocation('org-1', undefined, { id: 'alloc-1' }, {
      reason: 'r',
    } as never);
    await controller.addFeeCharge(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      {} as never,
    );
    await controller.voidFeeCharge('org-1', undefined, { chargeId: 'chg-1' }, {
      reason: 'r',
    } as never);
    await controller.recordPayment(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      {} as never,
    );
    await controller.reversePayment(
      'org-1',
      undefined,
      { paymentId: 'pay-1' },
      { reason: 'r' } as never,
    );
    await controller.recordDeposit(
      'org-1',
      undefined,
      { id: 'alloc-1' },
      {} as never,
    );

    expect(service.moveInAllocation).toHaveBeenCalledWith(
      'org-1',
      'alloc-1',
      undefined,
    );
    expect(service.transferBed).toHaveBeenCalled();
    expect(service.recordDeposit).toHaveBeenCalled();
  });

  it('evaluates canManage for scoped members on allocation updates', async () => {
    const { controller, service } = setup();
    const operateUser = scopedUser([
      {
        id: 's-1',
        module: 'dormitory',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'operate',
      },
    ]);
    await controller.updateAllocation(
      'org-1',
      operateUser,
      { id: 'alloc-1' },
      {} as never,
    );
    expect(service.updateAllocation).toHaveBeenLastCalledWith(
      'org-1',
      'alloc-1',
      {},
      operateUser,
      { canManage: false },
    );

    service.getAllocationScope.mockResolvedValueOnce({
      businessId: null,
      propertyId: null,
    });
    const orgManageUser: AuthenticatedUser = {
      ...operateUser,
      scopes: [
        {
          id: 's-2',
          module: 'dormitory',
          scopeType: 'organization',
          scopeId: 'org-1',
          accessLevel: 'manage',
        },
      ],
    };
    await controller.updateAllocation(
      'org-1',
      orgManageUser,
      { id: 'alloc-1' },
      {} as never,
    );
    expect(service.updateAllocation).toHaveBeenLastCalledWith(
      'org-1',
      'alloc-1',
      {},
      orgManageUser,
      { canManage: true },
    );
  });

  it('enforces target scope for member mutations', async () => {
    const { controller } = setup();
    const user = scopedUser([
      {
        id: 's-1',
        module: 'dormitory',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'operate',
      },
    ]);
    await expect(
      controller.createAllocation('org-1', user, {
        bedId: 'bed-1',
        residentId: 'res-1',
      } as never),
    ).resolves.toEqual({ id: 'alloc-1' });

    await expect(
      controller.deleteRoom('org-1', user, { id: 'room-1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
