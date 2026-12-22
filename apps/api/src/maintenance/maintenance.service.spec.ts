import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import { MaintenanceService } from './maintenance.service.js';

describe('MaintenanceService', () => {
  it('blocks posting expense twice for the same ticket', async () => {
    const client = {
      query: vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'mnt-1',
            ticket_number: 'MNT-20261220-0001-ABCD',
            title: 'Fix leak',
            property_id: null,
            business_id: null,
            vendor_name: 'Plumber',
            actual_cost_paise: 50000,
            finance_transaction_id: 'fin-existing',
          },
        ],
      }),
    };
    const db = {
      tenantTransaction: vi.fn(
        async (_orgId: string, fn: (c: typeof client) => unknown) => fn(client),
      ),
    } as unknown as DatabaseService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const service = new MaintenanceService(db, audit);

    await expect(
      service.postExpenseToFinance('org-1', 'mnt-1', {
        financeAccountId: 'acc-1',
        amountPaise: 50000,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects invalid transition from closed ticket', async () => {
    const client = {
      query: vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'mnt-1',
            status: 'closed',
            lodge_room_id: null,
            dorm_bed_id: null,
            mark_clean_on_resolve: false,
          },
        ],
      }),
    };
    const db = {
      tenantTransaction: vi.fn(
        async (_orgId: string, fn: (c: typeof client) => unknown) => fn(client),
      ),
    } as unknown as DatabaseService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const service = new MaintenanceService(db, audit);

    await expect(
      service.updateTicket('org-1', 'mnt-1', { status: 'open' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
