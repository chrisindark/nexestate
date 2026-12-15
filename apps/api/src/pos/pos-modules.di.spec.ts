import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { AuditModule } from '../audit/audit.module.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelModule } from '../funnel/funnel.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PosModule } from './pos.module.js';
import { PosCashiersService } from './pos-cashiers.service.js';
import { PosService } from './pos.service.js';

/**
 * Wiring guard: PosService and InventoryService depend on PosCashiersService
 * and AuditService as required (non-optional) providers. If a future module
 * refactor drops an export/import, Nest must fail here at boot instead of
 * silently disabling PIN gating/audit at runtime.
 */
describe('Pos/Inventory module DI wiring', () => {
  it('resolves PosCashiersService and AuditService into both services', async () => {
    const dbMock = {
      tenantTransaction: vi.fn(),
      tenantQuery: vi.fn(),
      userContextQuery: vi.fn(),
    };
    const configMock = {
      get: vi.fn((key: string) =>
        key === 'app.cookieSecret' ? 'di-spec-cookie-secret' : undefined,
      ),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        FunnelModule,
        AuditModule,
        PosModule,
        InventoryModule,
      ],
    })
      .overrideProvider(DatabaseService)
      .useValue(dbMock)
      .overrideProvider(AppConfigService)
      .useValue(configMock)
      .compile();

    const posService = moduleRef.get(PosService);
    const inventoryService = moduleRef.get(InventoryService);
    const cashiersService = moduleRef.get(PosCashiersService);

    expect(cashiersService).toBeDefined();
    expect((posService as unknown as Record<string, unknown>).cashiers).toBe(
      cashiersService,
    );
    expect(
      (posService as unknown as Record<string, unknown>).audit,
    ).toBeDefined();
    expect(
      (inventoryService as unknown as Record<string, unknown>).cashiers,
    ).toBe(cashiersService);
    expect(
      (inventoryService as unknown as Record<string, unknown>).audit,
    ).toBeDefined();

    await moduleRef.close();
  });
});
