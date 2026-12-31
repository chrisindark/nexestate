import { describe, expect, it, vi } from 'vitest';
import { PosController } from './pos.controller.js';

function setup() {
  const posService = {
    listOtcItems: vi.fn(async () => []),
    createOtcItem: vi.fn(async () => ({ id: 'item-1' })),
    updateOtcItem: vi.fn(async () => ({ id: 'item-1' })),
    deleteOtcItem: vi.fn(async () => undefined),
    setOtcItemRecipe: vi.fn(async () => []),
    getDailySummary: vi.fn(async () => ({})),
    checkout: vi.fn(async () => ({ id: 'ord-1' })),
    getOrders: vi.fn(async () => []),
    getOrderById: vi.fn(async () => ({ id: 'ord-1', businessId: 'biz-1' })),
    getPrintableReceipt: vi.fn(async () => ({})),
    voidOrder: vi.fn(async () => ({})),
  };
  const cashiersService = {
    listCashiersAndSettings: vi.fn(async () => ({})),
    createCashier: vi.fn(async () => ({ id: 'cash-1' })),
    updateSettings: vi.fn(async () => ({})),
    updateCashier: vi.fn(async () => ({ id: 'cash-1' })),
    verifyPin: vi.fn(async () => ({})),
    lockCashierSession: vi.fn(async () => ({})),
  };
  const ledgerService = {
    updateOrderPaymentState: vi.fn(async () => ({})),
    createPartialReturn: vi.fn(async () => ({})),
    listHeldOrders: vi.fn(async () => []),
    createHeldOrder: vi.fn(async () => ({})),
    resumeHeldOrder: vi.fn(async () => ({})),
    cancelHeldOrder: vi.fn(async () => ({})),
    listCustomers: vi.fn(async () => []),
    createCustomer: vi.fn(async () => ({})),
    updateCustomer: vi.fn(async () => ({})),
    getCustomerLedger: vi.fn(async () => ({})),
    recordCustomerPayment: vi.fn(async () => ({})),
    updateCustomerPaymentState: vi.fn(async () => ({})),
  };
  const shiftsService = {
    recordReceiptPrint: vi.fn(async () => ({})),
    listShifts: vi.fn(async () => []),
    openShift: vi.fn(async () => ({})),
    closeShift: vi.fn(async () => ({})),
    kickCashDrawer: vi.fn(async () => ({})),
  };
  const controller = new PosController(
    posService as never,
    cashiersService as never,
    ledgerService as never,
    shiftsService as never,
  );
  return {
    controller,
    posService,
    cashiersService,
    ledgerService,
    shiftsService,
  };
}

describe('PosController', () => {
  it('delegates cashier and OTC item endpoints', async () => {
    const { controller, posService, cashiersService } = setup();
    await controller.listCashiers('org-1', undefined, { businessId: 'biz-1' });
    await controller.createCashier(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      { name: 'A' } as never,
    );
    await controller.updateCashierSettings(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.updateCashier(
      'org-1',
      undefined,
      { businessId: 'biz-1', cashierId: 'cash-1' },
      {} as never,
    );
    await controller.verifyCashierPin(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.lockCashierSession(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      'token',
    );
    expect(cashiersService.lockCashierSession).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'token',
      undefined,
    );

    await controller.listOtcItems('org-1', undefined, { businessId: 'biz-1' }, {
      includeInactive: true,
    } as never);
    await controller.createOtcItem(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.updateOtcItem(
      'org-1',
      undefined,
      { businessId: 'biz-1', itemId: 'item-1' },
      {} as never,
    );
    await controller.deleteOtcItem('org-1', undefined, {
      businessId: 'biz-1',
      itemId: 'item-1',
    });
    await controller.setOtcItemRecipe(
      'org-1',
      undefined,
      { businessId: 'biz-1', itemId: 'item-1' },
      {} as never,
    );
    expect(posService.listOtcItems).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      true,
    );
    expect(posService.setOtcItemRecipe).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'item-1',
      {},
    );
  });

  it('delegates order, receipt, void, and return operations', async () => {
    const { controller, posService, ledgerService, shiftsService } = setup();
    await controller.getDailySummary(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      { date: '2026-12-01' } as never,
    );
    await controller.checkout(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
      'token',
    );
    await controller.getOrders(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.getOrders('org-1', undefined, { businessId: 'biz-1' }, {
      limit: 10,
    } as never);
    await controller.getOrderById('org-1', undefined, { id: 'ord-1' });
    await controller.getPrintableReceipt('org-1', undefined, { id: 'ord-1' });
    await controller.recordOrderPrint(
      'org-1',
      undefined,
      { id: 'ord-1' },
      {} as never,
      'token',
    );
    await controller.voidOrder(
      'org-1',
      undefined,
      { id: 'ord-1' },
      {} as never,
      'token',
    );
    await controller.updateOrderPaymentState(
      'org-1',
      undefined,
      { orderId: 'ord-1', paymentId: 'pay-1' },
      {} as never,
      'token',
    );
    await controller.createPartialReturn(
      'org-1',
      undefined,
      { id: 'ord-1' },
      {} as never,
      'token',
    );
    expect(posService.getOrders).toHaveBeenCalledWith('org-1', 'biz-1', 50);
    expect(shiftsService.recordReceiptPrint).toHaveBeenCalled();
    expect(ledgerService.updateOrderPaymentState).toHaveBeenCalled();
    expect(ledgerService.createPartialReturn).toHaveBeenCalled();
  });

  it('delegates held order and customer ledger endpoints', async () => {
    const { controller, ledgerService } = setup();
    await controller.listHeldOrders('org-1', undefined, {
      businessId: 'biz-1',
    });
    await controller.createHeldOrder(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
      'token',
    );
    await controller.resumeHeldOrder('org-1', undefined, {
      businessId: 'biz-1',
      holdId: 'hold-1',
    });
    await controller.cancelHeldOrder('org-1', undefined, {
      businessId: 'biz-1',
      holdId: 'hold-1',
    });

    await controller.listCustomers(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      { search: 'a' } as never,
    );
    await controller.createCustomer(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.updateCustomer(
      'org-1',
      undefined,
      { businessId: 'biz-1', customerId: 'cust-1' },
      {} as never,
    );
    await controller.getCustomerLedger('org-1', undefined, {
      businessId: 'biz-1',
      customerId: 'cust-1',
    });
    await controller.recordCustomerPayment(
      'org-1',
      undefined,
      { businessId: 'biz-1', customerId: 'cust-1' },
      {} as never,
      'token',
    );
    await controller.updateCustomerPaymentState(
      'org-1',
      undefined,
      { businessId: 'biz-1', customerId: 'cust-1', paymentId: 'pay-1' },
      {} as never,
      'token',
    );
    expect(ledgerService.listCustomers).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'a',
    );
    expect(ledgerService.cancelHeldOrder).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'hold-1',
      undefined,
    );
    expect(ledgerService.updateCustomerPaymentState).toHaveBeenCalled();
  });

  it('delegates shift and drawer endpoints', async () => {
    const { controller, shiftsService } = setup();
    await controller.listShifts(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.openShift(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
      'token',
    );
    await controller.closeShift(
      'org-1',
      undefined,
      { businessId: 'biz-1', shiftId: 'shift-1' },
      {} as never,
      'token',
    );
    await controller.kickCashDrawer(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
      'token',
    );
    expect(shiftsService.openShift).toHaveBeenCalled();
    expect(shiftsService.closeShift).toHaveBeenCalled();
    expect(shiftsService.kickCashDrawer).toHaveBeenCalled();
  });
});
