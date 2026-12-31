import { describe, expect, it, vi } from 'vitest';
import { PosCafeOpsController } from './pos-cafe-ops.controller.js';

function setup() {
  const ops = {
    getPublicMenu: vi.fn(async () => ({ items: [] })),
    listCashMovements: vi.fn(async () => []),
    recordCashMovement: vi.fn(async () => ({ id: 'mov-1' })),
    closeShiftWithDenominations: vi.fn(async () => ({})),
    listDayparts: vi.fn(async () => []),
    createDaypart: vi.fn(async () => ({})),
    updateDaypart: vi.fn(async () => ({})),
    deleteDaypart: vi.fn(async () => undefined),
    updateMenuMetadata: vi.fn(async () => ({})),
    listServiceSlots: vi.fn(async () => []),
    createServiceSlot: vi.fn(async () => ({})),
    updateServiceSlot: vi.fn(async () => ({})),
    listKitchenTickets: vi.fn(async () => []),
    fireKitchenTicket: vi.fn(async () => ({})),
    updateKitchenTicketStatus: vi.fn(async () => ({})),
    previewBillSplit: vi.fn(async () => ({})),
    chargeOrderToLodgeFolio: vi.fn(async () => ({})),
    correctOrderPayment: vi.fn(async () => ({})),
    checkMoneyInvariants: vi.fn(async () => ({})),
    getCounterSettings: vi.fn(async () => ({})),
    updateCounterSettings: vi.fn(async () => ({})),
  };
  const controller = new PosCafeOpsController(ops as never);
  return { controller, ops };
}

describe('PosCafeOpsController', () => {
  it('delegates public menu and cash movement endpoints', async () => {
    const { controller, ops } = setup();
    await controller.getPublicMenu({ businessId: 'biz-1' });
    await controller.listCashMovements('org-1', undefined, {
      businessId: 'biz-1',
      shiftId: 'shift-1',
    });
    await controller.recordCashMovement(
      'org-1',
      undefined,
      { businessId: 'biz-1', shiftId: 'shift-1' },
      {} as never,
    );
    await controller.closeWithDenominations(
      'org-1',
      undefined,
      { businessId: 'biz-1', shiftId: 'shift-1' },
      {} as never,
    );
    expect(ops.getPublicMenu).toHaveBeenCalledWith('biz-1');
    expect(ops.recordCashMovement).toHaveBeenCalled();
    expect(ops.closeShiftWithDenominations).toHaveBeenCalled();
  });

  it('delegates daypart, menu metadata, and service slot endpoints', async () => {
    const { controller, ops } = setup();
    await controller.listDayparts('org-1', { businessId: 'biz-1' });
    await controller.createDaypart(
      'org-1',
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.updateDaypart(
      'org-1',
      { businessId: 'biz-1', daypartId: 'dp-1' },
      {} as never,
    );
    await controller.deleteDaypart('org-1', {
      businessId: 'biz-1',
      daypartId: 'dp-1',
    });
    await controller.updateMenuMetadata(
      'org-1',
      { businessId: 'biz-1', itemType: 'product', itemId: 'p-1' },
      {} as never,
    );
    await controller.listServiceSlots('org-1', { businessId: 'biz-1' });
    await controller.createServiceSlot(
      'org-1',
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.updateServiceSlot(
      'org-1',
      { businessId: 'biz-1', slotId: 'slot-1' },
      {} as never,
    );
    expect(ops.updateMenuMetadata).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'product',
      'p-1',
      {},
    );
    expect(ops.updateServiceSlot).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      'slot-1',
      {},
    );
  });

  it('delegates kitchen ticket endpoints with filtered statuses', async () => {
    const { controller, ops } = setup();
    await controller.listKitchenTickets('org-1', { businessId: 'biz-1' });
    await controller.listKitchenTickets(
      'org-1',
      { businessId: 'biz-1' },
      'queued, preparing, bogus',
    );
    expect(ops.listKitchenTickets).toHaveBeenNthCalledWith(
      1,
      'org-1',
      'biz-1',
      undefined,
    );
    expect(ops.listKitchenTickets).toHaveBeenNthCalledWith(
      2,
      'org-1',
      'biz-1',
      ['queued', 'preparing'],
    );

    await controller.fireKitchenTicket(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    await controller.updateKotStatus(
      'org-1',
      { businessId: 'biz-1', ticketId: 't-1' },
      { status: 'ready' } as never,
    );
    expect(ops.updateKitchenTicketStatus).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      't-1',
      'ready',
    );
  });

  it('delegates bill split, folio, payments, audit and settings', async () => {
    const { controller, ops } = setup();
    await controller.previewBillSplit({} as never);
    await controller.chargeToLodgeFolio(
      'org-1',
      undefined,
      { businessId: 'biz-1', orderId: 'ord-1' },
      {} as never,
    );
    await controller.correctOrderPayment(
      'org-1',
      undefined,
      { businessId: 'biz-1', orderId: 'ord-1' },
      {} as never,
    );
    await controller.checkInvariants('org-1', { businessId: 'biz-1' });
    await controller.getCounterSettings('org-1', { businessId: 'biz-1' });
    await controller.updateCounterSettings(
      'org-1',
      undefined,
      { businessId: 'biz-1' },
      {} as never,
    );
    expect(ops.previewBillSplit).toHaveBeenCalledWith({});
    expect(ops.chargeOrderToLodgeFolio).toHaveBeenCalled();
    expect(ops.correctOrderPayment).toHaveBeenCalled();
    expect(ops.checkMoneyInvariants).toHaveBeenCalledWith('org-1', 'biz-1');
    expect(ops.updateCounterSettings).toHaveBeenCalledWith(
      'org-1',
      'biz-1',
      {},
      undefined,
    );
  });
});
