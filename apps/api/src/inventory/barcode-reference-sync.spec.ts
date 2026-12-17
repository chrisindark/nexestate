import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import type { PosCashiersService } from '../pos/pos-cashiers.service.js';
import { InventoryService } from './inventory.service.js';

describe('InventoryService barcode reference delta sync', () => {
  const sampleRows = [
    {
      barcode: '8901001',
      name: 'Parle-G 80g',
      brand: 'Parle',
      pack_size: '80g',
      category: 'Biscuits',
      source: 'openfoodfacts',
      updated_at: '2026-12-10T00:00:00.000Z',
    },
    {
      barcode: '8901002',
      name: 'Tata Salt 1kg',
      brand: 'Tata',
      pack_size: '1kg',
      category: 'Staples',
      source: 'openfoodfacts',
      updated_at: '2026-12-15T00:00:00.000Z',
    },
    {
      barcode: '8901003',
      name: 'Amul Butter 100g',
      brand: 'Amul',
      pack_size: '100g',
      category: 'Dairy',
      source: 'openfoodfacts',
      updated_at: '2026-12-16T00:00:00.000Z',
    },
  ];

  function createService() {
    const db = {
      tenantQuery: vi.fn(
        async (_orgId: string, sql: string, params: unknown[] = []) => {
          if (sql.includes('SELECT COUNT(*)::int AS cnt')) {
            return { rows: [{ cnt: sampleRows.length }] };
          }
          let filtered = [...sampleRows];
          let pIdx = 0;
          if (sql.includes('updated_at >')) {
            const after = String(params[pIdx++]);
            filtered = filtered.filter((r) => r.updated_at > after);
          }
          if (sql.includes('barcode >')) {
            const cursor = String(params[pIdx++]);
            filtered = filtered.filter((r) => r.barcode > cursor);
          }
          const limitPlusOne = Number(params[pIdx]);
          return { rows: filtered.slice(0, limitPlusOne) };
        },
      ),
    } as unknown as DatabaseService;

    return new InventoryService(
      db,
      { recordMilestone: vi.fn() } as unknown as FunnelService,
      {} as unknown as PosCashiersService,
      { record: vi.fn() } as unknown as AuditService,
    );
  }

  it('paginates keyset cursor cleanly across barcode_reference rows', async () => {
    const service = createService();
    const page1 = await service.syncBarcodeReference('org-1', { limit: 2 });
    expect(page1.totalCount).toBe(3);
    expect(page1.items.map((i) => i.barcode)).toEqual(['8901001', '8901002']);
    expect(page1.nextCursor).toBe('8901002');

    const page2 = await service.syncBarcodeReference('org-1', {
      cursor: page1.nextCursor ?? undefined,
      limit: 2,
    });
    expect(page2.items.map((i) => i.barcode)).toEqual(['8901003']);
    expect(page2.nextCursor).toBeNull();

    // Watermark is the newest row actually returned, never wall-clock now:
    // rows edited after the SELECT must remain visible to the next delta.
    expect(page1.syncedAt).toBe('2026-12-15T00:00:00.000Z');
    expect(page2.syncedAt).toBe('2026-12-16T00:00:00.000Z');
  });

  it('filters delta updates by updatedAfter timestamp', async () => {
    const service = createService();
    const delta = await service.syncBarcodeReference('org-1', {
      updatedAfter: '2026-12-14T00:00:00.000Z',
      limit: 5000,
    });
    expect(delta.items.map((i) => i.barcode)).toEqual(['8901002', '8901003']);
    expect(delta.nextCursor).toBeNull();
    expect(delta.syncedAt).toBe('2026-12-16T00:00:00.000Z');

    // Empty delta echoes the caller's watermark instead of advancing it.
    const empty = await service.syncBarcodeReference('org-1', {
      updatedAfter: '2027-01-01T00:00:00.000Z',
      limit: 10,
    });
    expect(empty.items).toEqual([]);
    expect(empty.syncedAt).toBe('2027-01-01T00:00:00.000Z');
  });
});
