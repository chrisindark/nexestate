import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { MemberScope } from '../common/types.js';
import { RentController } from './rent.controller.js';

function makeUser(scopes: MemberScope[]): AuthenticatedUser {
  return {
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'u@example.com',
    fullName: 'User',
    role: 'member',
    memberRole: 'member',
    scopes,
  };
}

function setup() {
  const service = {
    getSummary: vi.fn(async () => ({ totalOutstandingPaise: 0 })),
    getCharges: vi.fn(async () => []),
    getChargesPaginated: vi.fn(async () => ({ items: [], total: 0 })),
    getPropertyIdsForCharge: vi.fn(async () => ['prop-1']),
    getChargeById: vi.fn(async () => ({ id: 'chg-1' })),
    getPropertyIdsForLease: vi.fn(async () => ['prop-1']),
    generateRentCharges: vi.fn(async () => ({ createdCount: 0, charges: [] })),
    createManualCharge: vi.fn(async () => ({ id: 'chg-1' })),
    addAdjustment: vi.fn(async () => ({ id: 'chg-1' })),
    getPropertyIdsForCharges: vi.fn(async () => ['prop-1']),
    bulkVoidCharges: vi.fn(async () => ({ voidedCount: 0, charges: [] })),
    voidCharge: vi.fn(async () => ({ id: 'chg-1' })),
    getPayments: vi.fn(async () => []),
    getPaymentsPaginated: vi.fn(async () => ({ items: [], total: 0 })),
    getPaymentById: vi.fn(async () => ({ id: 'pay-1' })),
    getPropertyIdsForPayment: vi.fn(async () => ['prop-1']),
    recordPayment: vi.fn(async () => ({ id: 'pay-1' })),
    allocatePayment: vi.fn(async () => ({ id: 'pay-1' })),
    reversePayment: vi.fn(async () => ({ id: 'pay-1' })),
  };
  const controller = new RentController(service as never);
  return { controller, service };
}

describe('RentController', () => {
  it('delegates summary, charge list, and pagination', async () => {
    const { controller, service } = setup();
    await controller.getSummary('org-1', undefined, {});
    expect(service.getSummary).toHaveBeenCalledWith('org-1', 7, undefined);

    await controller.getCharges('org-1', undefined, {
      overdueOnly: true,
      upcomingOnly: false,
      includeVoid: false,
    } as never);
    expect(service.getCharges).toHaveBeenCalledWith('org-1', {
      leaseId: undefined,
      tenantId: undefined,
      status: undefined,
      overdueOnly: true,
      upcomingOnly: false,
      includeVoid: false,
      allowedPropertyIds: undefined,
    });

    await controller.getCharges('org-1', undefined, {
      page: 2,
      limit: 10,
    } as never);
    expect(service.getChargesPaginated).toHaveBeenCalledWith('org-1', {
      leaseId: undefined,
      tenantId: undefined,
      status: undefined,
      overdueOnly: false,
      upcomingOnly: false,
      includeVoid: false,
      allowedPropertyIds: undefined,
      page: 2,
      limit: 10,
    });
  });

  it('scopes summary, charge reads, and charge writes', async () => {
    const { controller, service } = setup();
    const user = makeUser([
      {
        id: 's-1',
        module: 'tenancy',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'manage',
      },
    ]);
    await controller.getSummary('org-1', user, { upcomingDays: 14 });
    expect(service.getSummary).toHaveBeenCalledWith('org-1', 14, ['prop-1']);

    await controller.getCharges('org-1', user, {} as never);
    expect(service.getCharges).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ allowedPropertyIds: ['prop-1'] }),
    );

    await controller.getCharge('org-1', user, { id: 'chg-1' });
    expect(service.getChargeById).toHaveBeenCalledWith('org-1', 'chg-1');

    await controller.generateCharges('org-1', user, { leaseId: 'lse-1' });
    expect(service.generateRentCharges).toHaveBeenCalledWith('org-1', {
      leaseId: 'lse-1',
    });

    await controller.createCharge('org-1', user, {
      leaseId: 'lse-1',
    } as never);
    expect(service.createManualCharge).toHaveBeenCalledWith(
      'org-1',
      { leaseId: 'lse-1' },
      'user-1',
    );

    await controller.addAdjustment(
      'org-1',
      user,
      { id: 'chg-1' },
      { adjustmentType: 'waiver', amountPaise: -1, reason: 'r' },
    );
    expect(service.addAdjustment).toHaveBeenCalledWith(
      'org-1',
      'chg-1',
      { adjustmentType: 'waiver', amountPaise: -1, reason: 'r' },
      'user-1',
    );

    await controller.bulkVoidCharges('org-1', user, {
      chargeIds: ['chg-1', 'chg-1', 'chg-2'],
      reason: 'cleanup',
    });
    expect(service.bulkVoidCharges).toHaveBeenCalledWith(
      'org-1',
      { chargeIds: ['chg-1', 'chg-2'], reason: 'cleanup' },
      'user-1',
    );

    await controller.voidCharge(
      'org-1',
      user,
      { id: 'chg-1' },
      { reason: 'r' },
    );
    expect(service.voidCharge).toHaveBeenCalledWith(
      'org-1',
      'chg-1',
      { reason: 'r' },
      'user-1',
    );

    // Org-wide generate and charge without property links use org scope.
    await controller.generateCharges('org-1', undefined, {});
    expect(service.generateRentCharges).toHaveBeenCalledWith('org-1', {});
    service.getPropertyIdsForCharge.mockResolvedValueOnce([]);
    await controller.voidCharge(
      'org-1',
      user,
      { id: 'chg-2' },
      { reason: 'r' },
    );
  });

  it('rejects out-of-scope charge access', async () => {
    const { controller, service } = setup();
    const user = makeUser([
      {
        id: 's-1',
        module: 'tenancy',
        scopeType: 'property',
        scopeId: 'prop-2',
        accessLevel: 'read',
      },
    ]);
    await expect(
      controller.getCharge('org-1', user, { id: 'chg-1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    service.getPropertyIdsForCharge.mockResolvedValue([]);
    await expect(
      controller.getCharge('org-1', user, { id: 'chg-1' }),
    ).resolves.toEqual({ id: 'chg-1' });
  });

  it('delegates payment endpoints with scope checks', async () => {
    const { controller, service } = setup();
    await controller.getPayments('org-1', undefined, {} as never);
    expect(service.getPayments).toHaveBeenCalledWith('org-1', {
      leaseId: undefined,
      tenantId: undefined,
      status: undefined,
      allowedPropertyIds: undefined,
    });
    await controller.getPayments('org-1', undefined, {
      page: 1,
      limit: 25,
    } as never);
    expect(service.getPaymentsPaginated).toHaveBeenCalledWith('org-1', {
      leaseId: undefined,
      tenantId: undefined,
      status: undefined,
      allowedPropertyIds: undefined,
      page: 1,
      limit: 25,
    });

    const user = makeUser([
      {
        id: 's-1',
        module: 'tenancy',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'manage',
      },
    ]);
    await controller.getPayment('org-1', user, { id: 'pay-1' });
    expect(service.getPaymentById).toHaveBeenCalledWith('org-1', 'pay-1');

    service.getPropertyIdsForPayment.mockResolvedValueOnce([]);
    await controller.getPayment('org-1', undefined, { id: 'pay-1' });

    await controller.recordPayment('org-1', user, {
      tenantId: 'ten-1',
      leaseId: 'lse-1',
      amountPaise: 100,
      paymentMethod: 'CASH',
    });
    expect(service.recordPayment).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ leaseId: 'lse-1' }),
      'user-1',
    );

    await controller.recordPayment('org-1', user, {
      tenantId: 'ten-1',
      amountPaise: 100,
      paymentMethod: 'CASH',
      allocations: [{ chargeId: 'chg-1', amountPaise: 100 }],
    });

    await controller.recordPayment('org-1', undefined, {
      tenantId: 'ten-1',
      amountPaise: 100,
      paymentMethod: 'CASH',
    });

    await controller.allocatePayment(
      'org-1',
      user,
      { id: 'pay-1' },
      { allocations: [{ chargeId: 'chg-1', amountPaise: 100 }] },
    );
    expect(service.allocatePayment).toHaveBeenCalledWith(
      'org-1',
      'pay-1',
      { allocations: [{ chargeId: 'chg-1', amountPaise: 100 }] },
      'user-1',
    );

    service.getPropertyIdsForPayment.mockResolvedValueOnce([]);
    await controller.allocatePayment('org-1', undefined, { id: 'pay-1' }, {});

    await controller.reversePayment(
      'org-1',
      user,
      { id: 'pay-1' },
      { reason: 'r' },
    );
    expect(service.reversePayment).toHaveBeenCalledWith(
      'org-1',
      'pay-1',
      { reason: 'r' },
      'user-1',
    );
    service.getPropertyIdsForPayment.mockResolvedValueOnce([]);
    await controller.reversePayment(
      'org-1',
      undefined,
      { id: 'pay-1' },
      {
        reason: 'r',
      },
    );
  });
});
