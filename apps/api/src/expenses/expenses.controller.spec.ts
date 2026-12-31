import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ExpensesController } from './expenses.controller.js';
import type { ExpensesService } from './expenses.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup() {
  const service = {
    getExpenses: vi.fn(async () => []),
    createExpense: vi.fn(async () => ({ id: 'exp-1' })),
    getDayEndReconciliation: vi.fn(async () => ({})),
    listVendorBills: vi.fn(async () => [{ id: 'bill-1', businessId: 'biz-1' }]),
    createVendorBill: vi.fn(async () => ({ id: 'bill-new' })),
    recordVendorBillPayment: vi.fn(async () => ({ id: 'pay-1' })),
    updateVendorBillPaymentState: vi.fn(async () => ({ id: 'pay-1' })),
  };
  const controller = new ExpensesController(
    service as unknown as ExpensesService,
  );
  return { controller, service };
}

describe('ExpensesController', () => {
  it('delegates expense listing and creation', async () => {
    const { controller, service } = setup();

    await controller.getExpenses('org-1', owner, { businessId: 'biz-1' }, {
      date: '2026-01-31',
    } as never);
    await controller.createExpense('org-1', owner, { businessId: 'biz-1' }, {
      amountPaise: 100,
    } as never);

    expect(service.getExpenses).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      '2026-01-31',
    );
    expect(service.createExpense).toHaveBeenCalledWith('org-1', 'biz-1', {
      amountPaise: 100,
    });
  });

  it('converts reconciliation opening cash to paise with defaults', async () => {
    const { controller, service } = setup();

    await controller.getDayEndReconciliation(
      'org-1',
      owner,
      { businessId: 'biz-1' },
      { date: '2026-01-31' } as never,
    );
    expect(service.getDayEndReconciliation).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      '2026-01-31',
      0,
    );

    await controller.getDayEndReconciliation(
      'org-1',
      owner,
      { businessId: 'biz-1' },
      { date: '2026-01-31', openingCash: 12.345 } as never,
    );
    expect(service.getDayEndReconciliation).toHaveBeenLastCalledWith(
      'org-1',
      'biz-1',
      '2026-01-31',
      1235,
    );
  });

  it('lists and creates vendor bills with actor context', async () => {
    const { controller, service } = setup();

    await controller.listVendorBills('org-1', owner, { businessId: 'biz-1' });
    await controller.createVendorBill('org-1', owner, { businessId: 'biz-1' }, {
      amountPaise: 500,
    } as never);

    expect(service.listVendorBills).toHaveBeenCalledWith('org-1', 'biz-1');
    expect(service.createVendorBill).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      { amountPaise: 500 },
      'user-1',
    );
  });

  it('delegates vendor bill payment creation and state updates', async () => {
    const { controller, service } = setup();

    await controller.recordVendorBillPayment('org-1', owner, { id: 'bill-1' }, {
      amountPaise: 300,
    } as never);
    expect(service.recordVendorBillPayment).toHaveBeenCalledWith(
      'org-1',
      'bill-1',
      { amountPaise: 300 },
      'user-1',
    );

    await controller.updateVendorBillPaymentState(
      'org-1',
      owner,
      { billId: 'bill-1', paymentId: 'pay-1' },
      { status: 'cleared' } as never,
    );
    expect(service.updateVendorBillPaymentState).toHaveBeenCalledWith(
      'org-1',
      'bill-1',
      'pay-1',
      { status: 'cleared' },
      'user-1',
    );
  });

  it('skips scope assertion when the vendor bill has no businessId', async () => {
    const { controller, service } = setup();
    service.listVendorBills.mockResolvedValueOnce([
      { id: 'bill-legacy', businessId: null },
    ]);

    await controller.recordVendorBillPayment(
      'org-1',
      owner,
      { id: 'bill-legacy' },
      {} as never,
    );

    expect(service.recordVendorBillPayment).toHaveBeenCalledWith(
      'org-1',
      'bill-legacy',
      {},
      'user-1',
    );
  });
});
