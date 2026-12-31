import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { MemberScope } from '../common/types.js';
import { FinanceController } from './finance.controller.js';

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
    getAccounts: vi.fn(async () => [{ id: 'acc-1' }]),
    createAccount: vi.fn(async () => ({ id: 'acc-1' })),
    getCategories: vi.fn(async () => [{ id: 'cat-1' }]),
    createCategory: vi.fn(async () => ({ id: 'cat-1' })),
    getSummary: vi.fn(async () => ({ totalIncomePaise: 0 })),
    getReconciliationReport: vi.fn(async () => ({})),
    getSourceScope: vi.fn(async () => ({
      businessIds: ['biz-1'],
      propertyIds: ['prop-1'],
    })),
    reconcileRentPayment: vi.fn(async () => ({ id: 'fin-1' })),
    reconcilePosOrder: vi.fn(async () => ({ id: 'fin-1' })),
    reconcileShopExpense: vi.fn(async () => ({ id: 'fin-1' })),
    reconcileLodgePayment: vi.fn(async () => ({ id: 'fin-1' })),
    reconcileDormPayment: vi.fn(async () => ({ id: 'fin-1' })),
    getTransactions: vi.fn(async () => []),
    exportTransactionsCsv: vi.fn(async () => 'csv'),
    getTransactionById: vi.fn(async () => ({
      id: 'fin-1',
      propertyId: 'prop-1',
      businessId: null,
    })),
    createTransaction: vi.fn(async () => ({ id: 'fin-1' })),
    reverseTransaction: vi.fn(async () => ({ id: 'fin-1' })),
    correctTransaction: vi.fn(async () => ({ id: 'fin-1' })),
    refundTransaction: vi.fn(async () => ({ id: 'fin-1' })),
  };
  const controller = new FinanceController(service as never);
  return { controller, service };
}

describe('FinanceController', () => {
  it('delegates account and category endpoints', async () => {
    const { controller, service } = setup();
    await expect(controller.getAccounts('org-1')).resolves.toEqual([
      { id: 'acc-1' },
    ]);
    await controller.createAccount('org-1', undefined, {
      name: 'Bank',
      accountType: 'bank',
    });
    expect(service.createAccount).toHaveBeenCalledWith('org-1', {
      name: 'Bank',
      accountType: 'bank',
    });
    await controller.getCategories('org-1', { kind: 'income' });
    expect(service.getCategories).toHaveBeenCalledWith('org-1', 'income');
    await controller.createCategory('org-1', undefined, {
      name: 'Sales',
      kind: 'income',
    });
    expect(service.createCategory).toHaveBeenCalledWith('org-1', {
      name: 'Sales',
      kind: 'income',
    });
  });

  it('delegates summary, reconciliation, and scoped queries', async () => {
    const { controller, service } = setup();
    const owner = undefined;
    await controller.getSummary('org-1', owner, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      domain: 'all',
    });
    expect(service.getSummary).toHaveBeenCalledWith(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      { businessIds: 'all', propertyIds: 'all' },
      'all',
      undefined,
    );

    await controller.getReconciliation('org-1', owner, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(service.getReconciliationReport).toHaveBeenCalledWith(
      'org-1',
      '2026-12-01',
      '2026-12-31',
      undefined,
      undefined,
    );

    const user = makeUser([
      {
        id: 's-1',
        module: 'finance',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'manage',
      },
    ]);
    await controller.getSummary('org-1', user, {
      propertyId: 'prop-1',
    });
    expect(service.getSummary).toHaveBeenCalledWith(
      'org-1',
      undefined,
      undefined,
      { businessIds: [], propertyIds: ['prop-1'] },
      undefined,
      'prop-1',
    );

    await controller.getTransactions('org-1', user, {
      propertyId: 'prop-1',
      leaseId: 'lse-1',
      accountId: 'acc-1',
      categoryId: 'cat-1',
    } as never);
    expect(service.getTransactions).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        propertyId: 'prop-1',
        leaseId: 'lse-1',
        scope: { businessIds: [], propertyIds: ['prop-1'] },
      }),
    );

    await controller.exportCsv('org-1', user, {
      propertyId: 'prop-1',
      status: 'posted',
    } as never);
    expect(service.exportTransactionsCsv).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        propertyId: 'prop-1',
        status: 'posted',
      }),
    );
  });

  it('rejects out-of-scope reconciliation and transaction access', async () => {
    const { controller, service } = setup();
    const user = makeUser([
      {
        id: 's-1',
        module: 'finance',
        scopeType: 'property',
        scopeId: 'prop-2',
        accessLevel: 'read',
      },
    ]);
    await expect(
      controller.reconcileRentPayment(
        'org-1',
        user,
        { paymentId: 'pay-1' },
        { accountId: 'acc-1' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.reconcileRentPayment).not.toHaveBeenCalled();

    expect(() =>
      controller.createTransaction('org-1', user, {
        transactionType: 'income',
        accountId: 'acc-1',
        categoryId: 'cat-1',
        amountPaise: 100,
        propertyId: 'prop-1',
      }),
    ).toThrow(ForbiddenException);

    expect(() =>
      controller.getReconciliation('org-1', user, { propertyId: 'prop-1' }),
    ).toThrow(ForbiddenException);
  });

  it('reconciles all source types with actor metadata', async () => {
    const { controller, service } = setup();
    const user = makeUser([
      {
        id: 's-1',
        module: 'finance',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'operate',
      },
    ]);
    const dto = { accountId: 'acc-1' };
    await controller.reconcileRentPayment(
      'org-1',
      user,
      { paymentId: 'pay-1' },
      dto,
    );
    await controller.reconcilePosOrder(
      'org-1',
      user,
      { orderId: 'ord-1' },
      dto,
    );
    await controller.reconcileShopExpense(
      'org-1',
      user,
      { expenseId: 'exp-1' },
      dto,
    );
    await controller.reconcileLodgePayment(
      'org-1',
      user,
      { paymentId: 'lp-1' },
      dto,
    );
    await controller.reconcileDormPayment(
      'org-1',
      user,
      { paymentId: 'dp-1' },
      dto,
    );
    expect(service.reconcileRentPayment).toHaveBeenCalledWith(
      'org-1',
      'pay-1',
      dto,
      'user-1',
    );
    expect(service.reconcilePosOrder).toHaveBeenCalledWith(
      'org-1',
      'ord-1',
      dto,
      'user-1',
    );
    expect(service.reconcileShopExpense).toHaveBeenCalledWith(
      'org-1',
      'exp-1',
      dto,
      'user-1',
    );
    expect(service.reconcileLodgePayment).toHaveBeenCalledWith(
      'org-1',
      'lp-1',
      dto,
      'user-1',
    );
    expect(service.reconcileDormPayment).toHaveBeenCalledWith(
      'org-1',
      'dp-1',
      dto,
      'user-1',
    );
  });

  it('creates, reads, reverses, corrects, and refunds transactions', async () => {
    const { controller, service } = setup();
    const user = makeUser([
      {
        id: 's-1',
        module: 'finance',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'manage',
      },
    ]);
    const dto = {
      transactionType: 'income' as const,
      accountId: 'acc-1',
      categoryId: 'cat-1',
      amountPaise: 100,
      propertyId: 'prop-1',
    };
    await controller.createTransaction('org-1', user, dto);
    expect(service.createTransaction).toHaveBeenCalledWith(
      'org-1',
      dto,
      'user-1',
    );

    const tx = await controller.getTransaction('org-1', user, { id: 'fin-1' });
    expect(tx).toEqual({
      id: 'fin-1',
      propertyId: 'prop-1',
      businessId: null,
    });
    await controller.reverseTransaction(
      'org-1',
      user,
      { id: 'fin-1' },
      { reason: 'r' },
    );
    await controller.correctTransaction(
      'org-1',
      user,
      { id: 'fin-1' },
      { reason: 'r' },
    );
    await controller.refundTransaction(
      'org-1',
      user,
      { id: 'fin-1' },
      { amountPaise: 10, reason: 'r' },
    );
    expect(service.reverseTransaction).toHaveBeenCalledWith(
      'org-1',
      'fin-1',
      { reason: 'r' },
      'user-1',
    );
    expect(service.correctTransaction).toHaveBeenCalledWith(
      'org-1',
      'fin-1',
      { reason: 'r' },
      'user-1',
    );
    expect(service.refundTransaction).toHaveBeenCalledWith(
      'org-1',
      'fin-1',
      { amountPaise: 10, reason: 'r' },
      'user-1',
    );
  });
});
