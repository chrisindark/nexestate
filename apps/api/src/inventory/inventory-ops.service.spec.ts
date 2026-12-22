import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { InventoryOpsService } from './inventory-ops.service.js';

function setup() {
  const productUpdates: Array<{ stock: number; productId: string }> = [];
  const ledgerInserts: Array<{ quantity: number; balanceAfter: number }> = [];

  const client = {
    query: vi
      .fn()
      .mockImplementation(async (sql: string, params: unknown[] = []) => {
        if (
          sql.includes('FROM public.products') &&
          sql.includes('FOR UPDATE')
        ) {
          return {
            rows: [{ id: params[2], current_stock: 100 }],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE public.products')) {
          const [stock, _orgId, productId] = params as [number, string, string];
          productUpdates.push({ stock, productId });
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO public.inventory_transactions')) {
          ledgerInserts.push({
            quantity: params[3] as number,
            balanceAfter: params[4] as number,
          });
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM public.products') && sql.includes('ANY')) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 1 };
      }),
  };

  const db = {
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
    tenantQuery: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  };

  const service = new InventoryOpsService(
    db as unknown as DatabaseService,
    {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService,
  );

  return { service, productUpdates, ledgerInserts, client };
}

describe('InventoryOpsService', () => {
  it('accumulates stock cumulatively for duplicate product lines in one receiving', async () => {
    const { service, productUpdates, ledgerInserts } = setup();

    await service.createStockReceiving(
      'org-1',
      'biz-1',
      {
        items: [
          {
            productId: 'prod-1',
            quantityPacks: 4,
            packMultiplier: 10,
            unitCostPaise: 1000,
          },
          {
            productId: 'prod-1',
            quantityPacks: 3,
            packMultiplier: 10,
            unitCostPaise: 1000,
          },
        ],
      } as never,
      'user-1',
    );

    expect(productUpdates).toEqual([
      { stock: 140, productId: 'prod-1' },
      { stock: 170, productId: 'prod-1' },
    ]);
    expect(ledgerInserts).toEqual([
      { quantity: 40, balanceAfter: 140 },
      { quantity: 30, balanceAfter: 170 },
    ]);
  });

  it('rejects duplicate BOM components and unknown components', async () => {
    const { service } = setup();

    await expect(
      service.setProductBom('org-1', 'biz-1', 'prod-parent', {
        items: [
          { componentProductId: 'prod-c1', componentQuantity: 1 },
          { componentProductId: 'prod-c1', componentQuantity: 2 },
        ],
      } as never),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.setProductBom('org-1', 'biz-1', 'prod-parent', {
        items: [{ componentProductId: 'prod-missing', componentQuantity: 1 }],
      } as never),
    ).rejects.toThrow(/not found in this business/);
  });
});
