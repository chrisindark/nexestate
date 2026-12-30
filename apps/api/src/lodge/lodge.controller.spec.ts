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
    fullName: 'Front Desk',
    role: 'member',
    memberRole: 'member',
    scopes,
  };
}

function makeController() {
  const service = {
    getReservationScope: vi.fn(async () => ({
      businessId: 'biz-1',
      propertyId: 'prop-1',
    })),
    getRoomScope: vi.fn(async () => ({
      businessId: 'biz-2',
      propertyId: 'prop-2',
    })),
    getGuestScope: vi.fn(async () => [
      { businessId: 'biz-2', propertyId: 'prop-2' },
    ]),
    updateReservation: vi.fn(async () => ({}) as never),
    addReservationGuest: vi.fn(async () => ({}) as never),
    removeReservationGuest: vi.fn(async () => ({}) as never),
  };
  const controller = new LodgeController(service as never);
  return { controller, service };
}

describe('LodgeController scope enforcement', () => {
  it('passes canManage=false for scoped members without manage access on the reservation', async () => {
    const { controller, service } = makeController();
    const user = scopedUser([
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
      user,
      { id: 'lres-1' },
      { adultsCount: 2 },
    );

    expect(service.updateReservation).toHaveBeenCalledWith(
      'org-1',
      'lres-1',
      { adultsCount: 2 },
      user,
      { canManage: false },
    );
  });

  it('rejects moving a reservation to a room outside the caller manage scope', async () => {
    const { controller, service } = makeController();
    const user = scopedUser([
      {
        id: 's-1',
        module: 'lodge',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'operate',
      },
    ]);

    await expect(
      controller.updateReservation(
        'org-1',
        user,
        { id: 'lres-1' },
        { roomId: 'lroom-2' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.updateReservation).not.toHaveBeenCalled();
  });

  it('rejects adding a guest whose stay history is outside the caller scope', async () => {
    const { controller, service } = makeController();
    const user = scopedUser([
      {
        id: 's-1',
        module: 'lodge',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'operate',
      },
    ]);

    await expect(
      controller.addReservationGuest(
        'org-1',
        user,
        { id: 'lres-1' },
        { guestId: 'lguest-2' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.addReservationGuest).not.toHaveBeenCalled();
  });
});
