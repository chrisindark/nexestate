import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import type { QuotasService } from '../quotas/quotas.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PosCashiersService } from './pos-cashiers.service.js';
import { PosService } from './pos.service.js';

const OWNER_USER: AuthenticatedUser = {
  userId: 'user-owner-1',
  email: 'owner@shop.in',
  organizationId: 'org-1',
  memberRole: 'owner',
  enabledModules: ['pos'],
  scopes: [],
};

function makeScrypt(pin: string, salt = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4') {
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
  return { salt, hash };
}

const TEST_COOKIE_SECRET = 'unit-test-cookie-secret-12345';

function fingerprintFor(pin: string): string {
  const key = crypto
    .createHash('sha256')
    .update(`${TEST_COOKIE_SECRET}:pos-cashier-pin-fingerprint-v1`)
    .digest();
  return crypto
    .createHmac('sha256', key)
    .update(`org-1:biz-1:${pin}`)
    .digest('hex');
}

function createHarness(opts?: {
  requireCashierPin?: boolean;
  cashierDiscountLimitBps?: number;
  cashiers?: Array<{
    id: string;
    display_name: string;
    role: 'cashier' | 'manager';
    pin: string;
    is_active?: boolean;
    hide_cost_profit?: boolean;
    failed_attempts?: number;
    locked_until?: string | null;
  }>;
}) {
  const cashiersState = (opts?.cashiers ?? []).map((c) => {
    const { salt, hash } = makeScrypt(c.pin);
    return {
      id: c.id,
      organization_id: 'org-1',
      business_id: 'biz-1',
      display_name: c.display_name,
      role: c.role,
      pin_hash: hash,
      pin_salt: salt,
      pin_fingerprint: fingerprintFor(c.pin),
      is_active: c.is_active ?? true,
      hide_cost_profit: c.hide_cost_profit ?? false,
      failed_attempts: c.failed_attempts ?? 0,
      locked_until: c.locked_until ?? null,
      last_used_at: null,
      token_version: 0,
      created_at: '2026-12-15T10:00:00.000Z',
    };
  });

  const bizSettings = {
    id: 'biz-1',
    name: 'Indiranagar Mart',
    require_cashier_pin: opts?.requireCashierPin ?? false,
    cashier_discount_limit_bps: opts?.cashierDiscountLimitBps ?? 1000,
  };

  let insertedOrderRow: Record<string, unknown> | null = null;

  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT id, require_cashier_pin')) {
        return { rows: [bizSettings] };
      }
      if (
        normalized.startsWith('SELECT id, name') &&
        normalized.includes('FROM businesses')
      ) {
        return { rows: [{ id: bizSettings.id, name: bizSettings.name }] };
      }
      if (normalized.includes('COUNT(*)')) {
        let rows = cashiersState.filter((c) => c.is_active);
        if (normalized.includes("role = 'manager'")) {
          rows = rows.filter((c) => c.role === 'manager');
        }
        if (normalized.includes('id != $3')) {
          const excludeId = String(params[2]);
          rows = rows.filter((c) => c.id !== excludeId);
        }
        return { rows: [{ cnt: rows.length }] };
      }
      if (
        normalized.includes('FROM pos_cashiers') &&
        normalized.includes("role = 'manager'")
      ) {
        return {
          rows: cashiersState.filter(
            (c) => c.is_active && c.role === 'manager',
          ),
        };
      }
      if (
        normalized.includes('FROM pos_cashiers') &&
        normalized.includes(
          'WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE AND LOWER',
        )
      ) {
        const lower = String(params[2]).toLowerCase();
        const excludeId = normalized.includes('id != $4')
          ? String(params[3])
          : null;
        return {
          rows: cashiersState.filter(
            (c) =>
              c.is_active &&
              c.display_name.toLowerCase() === lower &&
              (!excludeId || c.id !== excludeId),
          ),
        };
      }
      if (
        normalized.includes('FROM pos_cashiers') &&
        normalized.includes('AND id = $3')
      ) {
        const cid = String(params[2]);
        const activeFilter = normalized.includes('is_active = TRUE');
        return {
          rows: cashiersState.filter(
            (c) => c.id === cid && (!activeFilter || c.is_active),
          ),
        };
      }
      if (
        normalized.includes('FROM pos_cashiers') &&
        normalized.includes('pin_fingerprint = $3')
      ) {
        const fp = String(params[2]);
        const excludeId =
          typeof params[3] === 'string' && params[3] ? params[3] : null;
        return {
          rows: cashiersState.filter(
            (c) =>
              c.is_active &&
              c.pin_fingerprint === fp &&
              (!excludeId || c.id !== excludeId),
          ),
        };
      }
      if (normalized.includes('FROM pos_cashiers')) {
        return {
          rows: cashiersState.filter((c) =>
            normalized.includes('is_active = TRUE') ? c.is_active : true,
          ),
        };
      }
      if (normalized.startsWith('INSERT INTO pos_cashiers')) {
        const row = {
          id: String(params[0]),
          organization_id: String(params[1]),
          business_id: String(params[2]),
          display_name: String(params[3]),
          role: params[4] as 'cashier' | 'manager',
          hide_cost_profit: Boolean(params[5]),
          pin_hash: String(params[6]),
          pin_salt: String(params[7]),
          pin_fingerprint: String(params[8]),
          is_active: true,
          failed_attempts: 0,
          locked_until: null,
          last_used_at: null,
          token_version: 0,
          created_at: '2026-12-15T10:00:00.000Z',
        };
        cashiersState.push(row);
        return { rows: [row] };
      }
      if (normalized.startsWith('UPDATE pos_cashiers SET display_name')) {
        const target = cashiersState.find((c) => c.id === String(params[8]));
        if (target) {
          target.display_name = String(params[0]);
          target.role = params[1] as 'cashier' | 'manager';
          target.is_active = Boolean(params[2]);
          if (typeof params[3] === 'string' && params[3]) {
            target.pin_hash = params[3];
            target.pin_salt = String(params[4]);
          }
          if (typeof params[9] === 'string' && params[9]) {
            target.pin_fingerprint = params[9];
          }
          if (params[5]) {
            target.failed_attempts = 0;
            target.locked_until = null;
          }
          if (params[10]) {
            target.token_version += 1;
          }
          if (typeof params[11] === 'boolean') {
            target.hide_cost_profit = params[11];
          }
        }
        return { rows: target ? [target] : [] };
      }
      if (normalized.includes('token_version = token_version + 1')) {
        const target = cashiersState.find((c) => c.id === String(params[2]));
        if (target) target.token_version += 1;
        return { rows: [] };
      }
      if (
        normalized.startsWith('UPDATE pos_cashiers SET failed_attempts = $1')
      ) {
        const targetId = String(params[3]);
        const target = cashiersState.find((c) => c.id === targetId);
        if (target) {
          target.failed_attempts = Number(params[0]);
          target.locked_until = (params[1] as string | null) ?? null;
        }
        return { rows: target ? [target] : [] };
      }
      if (
        normalized.startsWith('UPDATE pos_cashiers SET failed_attempts = 0')
      ) {
        const targetId = String(params[1]);
        const target = cashiersState.find((c) => c.id === targetId);
        if (target) {
          target.failed_attempts = 0;
          target.locked_until = null;
          target.last_used_at = '2026-12-15T10:05:00.000Z' as never;
        }
        return { rows: target ? [target] : [] };
      }
      if (normalized.includes('pos_invoice_sequences')) {
        return { rows: [{ last_number: 1 }] };
      }
      if (normalized.includes('FROM products WHERE organization_id')) {
        return {
          rows: [
            {
              id: 'prod-1',
              name: 'Filter Coffee',
              barcode: null,
              mrp_paise: null,
              selling_price_paise: 10000,
              hsn_sac_code: '0901',
              gst_rate_bps: 500,
              tax_inclusive: true,
              current_stock: 50,
              unit: 'pc',
            },
          ],
        };
      }
      if (normalized.startsWith('UPDATE products')) {
        return {
          rows: [
            {
              id: 'prod-1',
              name: 'Filter Coffee',
              barcode: null,
              mrp_paise: null,
              selling_price_paise: 10000,
              hsn_sac_code: '0901',
              gst_rate_bps: 500,
              tax_inclusive: true,
              current_stock: Number(params[0]),
              unit: 'pc',
            },
          ],
        };
      }
      if (normalized.startsWith('INSERT INTO inventory_transactions')) {
        return {
          rows: [
            {
              id: String(params[0]),
              business_id: String(params[1]),
              product_id: String(params[2]),
              type: String(params[3]),
              quantity: Number(params[4]),
              balance_after: Number(params[5]),
              reference_id: params[6],
              supplier_name: params[7],
              unit_cost_paise: params[8],
              notes: params[9],
              created_at: String(params[10]),
            },
          ],
        };
      }
      if (normalized.startsWith('INSERT INTO sales_orders')) {
        insertedOrderRow = {
          id: params[0],
          business_id: params[1],
          organization_id: params[2],
          order_number: params[3],
          invoice_number: params[4],
          subtotal_paise: params[5],
          tax_paise: params[6],
          discount_paise: params[7],
          total_paise: params[8],
          payment_method: params[9],
          cash_tendered_paise: params[10],
          change_returned_paise: params[11],
          status: 'COMPLETED',
          voided_at: null,
          void_reason: null,
          finance_transaction_id: null,
          customer_notes: params[12],
          cashier_id: params[13],
          cashier_name: params[14],
          override_by_cashier_id: params[15],
          override_by_cashier_name: params[16],
          created_at: params[17],
        };
        return { rows: [] };
      }
      if (
        normalized.includes('FROM sales_orders') &&
        normalized.includes('FOR UPDATE')
      ) {
        return {
          rows: insertedOrderRow ? [insertedOrderRow] : [],
        };
      }
      if (normalized.includes('FROM sales_orders WHERE organization_id')) {
        return {
          rows: insertedOrderRow ? [insertedOrderRow] : [],
        };
      }
      if (normalized.startsWith('UPDATE sales_orders SET status = ')) {
        if (insertedOrderRow) {
          insertedOrderRow.status = 'VOIDED';
          insertedOrderRow.void_reason = params[0];
        }
        return { rows: [] };
      }
      if (normalized.includes('FROM sales_order_items')) {
        return { rows: [] };
      }
      if (normalized.includes('FROM inventory_transactions')) {
        return { rows: [] };
      }
      return { rows: [] };
    }),
  };

  const db = {
    tenantQuery: vi.fn(
      async (orgId: string, sql: string, params: unknown[] = []) =>
        client.query(sql, params),
    ),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };

  const config = {
    get: vi.fn((key: string) => {
      if (key === 'app.cookieSecret') return 'unit-test-cookie-secret-12345';
      return undefined;
    }),
  } as unknown as AppConfigService;

  const auditRecord = vi.fn().mockResolvedValue(undefined);
  const audit = { record: auditRecord } as unknown as AuditService;
  const quotas = {
    lockQuotaSlot: vi.fn().mockResolvedValue(undefined),
    assertCanCreate: vi.fn().mockResolvedValue(undefined),
  } as unknown as QuotasService;
  const funnel = {
    recordMilestone: vi.fn().mockResolvedValue(undefined),
  } as unknown as FunnelService;

  const cashiersService = new PosCashiersService(db as never, config, audit);
  const posService = new PosService(
    db as never,
    quotas,
    funnel,
    cashiersService,
    audit,
  );
  const inventoryService = new InventoryService(
    db as never,
    funnel,
    cashiersService,
    audit,
  );

  return {
    cashiersService,
    posService,
    inventoryService,
    auditRecord,
    cashiersState,
  };
}

describe('PosCashiersService & PIN-gated audit attribution', () => {
  it('enforces unique PINs per shop without storing plaintext and audits cashier creation', async () => {
    const { cashiersService, auditRecord, cashiersState } = createHarness({
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });

    await expect(
      cashiersService.createCashier(
        'org-1',
        'biz-1',
        { displayName: 'Arjun', role: 'cashier', pin: '1234' },
        OWNER_USER,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    const created = await cashiersService.createCashier(
      'org-1',
      'biz-1',
      { displayName: 'Arjun', role: 'cashier', pin: '5678' },
      OWNER_USER,
    );

    expect(created.displayName).toBe('Arjun');
    expect(
      (created as unknown as Record<string, unknown>).pinHash,
    ).toBeUndefined();
    expect(cashiersState).toHaveLength(2);
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'pos',
        action: 'pos.cashier.created',
        resourceId: created.id,
      }),
    );
  });

  it('locks targeted cashier after 5 failed PIN attempts and audits failures and logins', async () => {
    const { cashiersService, auditRecord } = createHarness({
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });

    for (let i = 0; i < 5; i += 1) {
      await expect(
        cashiersService.verifyPin(
          'org-1',
          'biz-1',
          { cashierId: 'csh-1', pin: '9999' },
          OWNER_USER,
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }

    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'pos',
        action: 'pos.cashier.pin_failed',
      }),
    );

    await expect(
      cashiersService.verifyPin(
        'org-1',
        'biz-1',
        { cashierId: 'csh-1', pin: '1234' },
        OWNER_USER,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires cashier PIN for checkout when enabled, stamps order, and rejects cross-shop tokens', async () => {
    const { cashiersService, posService, auditRecord } = createHarness({
      requireCashierPin: true,
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });

    await expect(
      posService.checkout(
        'org-1',
        'biz-1',
        {
          paymentMethod: 'CASH',
          cashTenderedPaise: 10000,
          postToLedger: false,
          items: [{ productId: 'prod-1', quantity: 1 }],
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const session = await cashiersService.verifyPin(
      'org-1',
      'biz-1',
      { cashierId: 'csh-1', pin: '1234' },
      OWNER_USER,
    );

    await expect(
      cashiersService.resolveOptionalCashier(
        'org-1',
        'biz-other',
        session.token,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const order = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        cashTenderedPaise: 10000,
        postToLedger: false,
        items: [{ productId: 'prod-1', quantity: 1 }],
      },
      OWNER_USER.userId,
      { cashierToken: session.token, user: OWNER_USER },
    );

    expect(order.cashierId).toBe('csh-1');
    expect(order.cashierName).toBe('Priya');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'pos',
        action: 'pos.checkout.completed',
        metadata: expect.objectContaining({
          cashierId: 'csh-1',
          cashierName: 'Priya',
        }),
      }),
    );
  });

  it('requires Manager PIN override for discounts above limit and voids, recording override audit identity', async () => {
    const { cashiersService, posService, auditRecord } = createHarness({
      requireCashierPin: true,
      cashierDiscountLimitBps: 500, // 5%
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
        { id: 'mgr-1', display_name: 'Ramesh', role: 'manager', pin: '9988' },
      ],
    });

    const cashierSession = await cashiersService.verifyPin(
      'org-1',
      'biz-1',
      { cashierId: 'csh-1', pin: '1234' },
      OWNER_USER,
    );

    // 20% discount exceeds 5% limit -> blocked for cashier without manager PIN
    await expect(
      posService.checkout(
        'org-1',
        'biz-1',
        {
          paymentMethod: 'UPI',
          discountPaise: 2000,
          postToLedger: false,
          items: [{ productId: 'prod-1', quantity: 1 }],
        },
        OWNER_USER.userId,
        { cashierToken: cashierSession.token, user: OWNER_USER },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'pos',
        action: 'pos.manager_override.rejected',
      }),
    );

    // Approved with valid manager override PIN
    const discountedOrder = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'UPI',
        discountPaise: 2000,
        managerOverrideCashierId: 'mgr-1',
        managerOverridePin: '9988',
        postToLedger: false,
        items: [{ productId: 'prod-1', quantity: 1 }],
      },
      OWNER_USER.userId,
      { cashierToken: cashierSession.token, user: OWNER_USER },
    );

    expect(discountedOrder.cashierName).toBe('Priya');
    expect(discountedOrder.overrideByCashierId).toBe('mgr-1');
    expect(discountedOrder.overrideByCashierName).toBe('Ramesh');

    // Void blocked without manager PIN, allowed with manager PIN
    await expect(
      posService.voidOrder(
        'org-1',
        discountedOrder.id,
        { reason: 'Customer changed mind' },
        OWNER_USER.userId,
        { cashierToken: cashierSession.token, user: OWNER_USER },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const voided = await posService.voidOrder(
      'org-1',
      discountedOrder.id,
      {
        reason: 'Customer changed mind',
        managerOverrideCashierId: 'mgr-1',
        managerOverridePin: '9988',
      },
      OWNER_USER.userId,
      { cashierToken: cashierSession.token, user: OWNER_USER },
    );

    expect(voided.status).toBe('VOIDED');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'pos',
        action: 'pos.order.voided',
        metadata: expect.objectContaining({
          cashierName: 'Priya',
          voidOverrideByCashierName: 'Ramesh',
        }),
      }),
    );
  });

  it('rejects PIN unlock without a cashierId (no anonymous auto-match)', async () => {
    const { cashiersService } = createHarness({
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });

    await expect(
      cashiersService.verifyPin(
        'org-1',
        'biz-1',
        { pin: '1234' } as never,
        OWNER_USER,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('locks a manager profile after 5 bad override PINs and then rejects even the correct PIN', async () => {
    const { cashiersService, posService, auditRecord, cashiersState } =
      createHarness({
        requireCashierPin: true,
        cashierDiscountLimitBps: 500,
        cashiers: [
          { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
          { id: 'mgr-1', display_name: 'Ramesh', role: 'manager', pin: '9988' },
        ],
      });

    const session = await cashiersService.verifyPin(
      'org-1',
      'biz-1',
      { cashierId: 'csh-1', pin: '1234' },
      OWNER_USER,
    );

    for (let i = 0; i < 5; i += 1) {
      await expect(
        posService.checkout(
          'org-1',
          'biz-1',
          {
            paymentMethod: 'UPI',
            discountPaise: 2000,
            managerOverrideCashierId: 'mgr-1',
            managerOverridePin: '0000',
            postToLedger: false,
            items: [{ productId: 'prod-1', quantity: 1 }],
          },
          OWNER_USER.userId,
          { cashierToken: session.token, user: OWNER_USER },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }

    const mgr = cashiersState.find((c) => c.id === 'mgr-1');
    expect(mgr?.failed_attempts).toBe(5);
    expect(mgr?.locked_until).toBeTruthy();
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'pos',
        action: 'pos.manager_override.rejected',
        metadata: expect.objectContaining({ failureKind: 'bad_pin' }),
      }),
    );

    await expect(
      posService.checkout(
        'org-1',
        'biz-1',
        {
          paymentMethod: 'UPI',
          discountPaise: 2000,
          managerOverrideCashierId: 'mgr-1',
          managerOverridePin: '9988',
          postToLedger: false,
          items: [{ productId: 'prod-1', quantity: 1 }],
        },
        OWNER_USER.userId,
        { cashierToken: session.token, user: OWNER_USER },
      ),
    ).rejects.toThrow(/temporarily locked/);
  });

  it('enforces the discount limit whenever a manager exists, even without a cashier token', async () => {
    const { posService } = createHarness({
      requireCashierPin: false,
      cashierDiscountLimitBps: 500,
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
        { id: 'mgr-1', display_name: 'Ramesh', role: 'manager', pin: '9988' },
      ],
    });

    await expect(
      posService.checkout(
        'org-1',
        'biz-1',
        {
          paymentMethod: 'UPI',
          discountPaise: 2000,
          postToLedger: false,
          items: [{ productId: 'prod-1', quantity: 1 }],
        },
        OWNER_USER.userId,
        { user: OWNER_USER },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const order = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'UPI',
        discountPaise: 2000,
        managerOverrideCashierId: 'mgr-1',
        managerOverridePin: '9988',
        postToLedger: false,
        items: [{ productId: 'prod-1', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(order.cashierId).toBeNull();
    expect(order.overrideByCashierName).toBe('Ramesh');
  });

  it('allows voids without a manager PIN when no manager profile exists', async () => {
    const { posService } = createHarness({
      requireCashierPin: false,
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });

    const order = await posService.checkout(
      'org-1',
      'biz-1',
      {
        paymentMethod: 'CASH',
        cashTenderedPaise: 10000,
        postToLedger: false,
        items: [{ productId: 'prod-1', quantity: 1 }],
      },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );

    const voided = await posService.voidOrder(
      'org-1',
      order.id,
      { reason: 'Customer changed mind' },
      OWNER_USER.userId,
      { user: OWNER_USER },
    );
    expect(voided.status).toBe('VOIDED');
  });

  it('blocks reactivating a cashier whose PIN was reused while inactive', async () => {
    const { cashiersService } = createHarness({
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });

    await cashiersService.updateCashier(
      'org-1',
      'biz-1',
      'csh-1',
      { isActive: false },
      OWNER_USER,
    );
    await cashiersService.createCashier(
      'org-1',
      'biz-1',
      { displayName: 'Arjun', role: 'cashier', pin: '1234' },
      OWNER_USER,
    );

    await expect(
      cashiersService.updateCashier(
        'org-1',
        'biz-1',
        'csh-1',
        { isActive: true },
        OWNER_USER,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('revokes outstanding tokens on lock and on PIN reset', async () => {
    const { cashiersService } = createHarness({
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });

    const first = await cashiersService.verifyPin(
      'org-1',
      'biz-1',
      { cashierId: 'csh-1', pin: '1234' },
      OWNER_USER,
    );
    await expect(
      cashiersService.resolveOptionalCashier('org-1', 'biz-1', first.token),
    ).resolves.toMatchObject({ cashier: { cashierId: 'csh-1' } });

    await cashiersService.lockCashierSession(
      'org-1',
      'biz-1',
      first.token,
      OWNER_USER,
    );
    await expect(
      cashiersService.resolveOptionalCashier('org-1', 'biz-1', first.token),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const second = await cashiersService.verifyPin(
      'org-1',
      'biz-1',
      { cashierId: 'csh-1', pin: '1234' },
      OWNER_USER,
    );
    await cashiersService.updateCashier(
      'org-1',
      'biz-1',
      'csh-1',
      { pin: '4321' },
      OWNER_USER,
    );
    await expect(
      cashiersService.resolveOptionalCashier('org-1', 'biz-1', second.token),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const third = await cashiersService.verifyPin(
      'org-1',
      'biz-1',
      { cashierId: 'csh-1', pin: '4321' },
      OWNER_USER,
    );
    await expect(
      cashiersService.resolveOptionalCashier('org-1', 'biz-1', third.token),
    ).resolves.toMatchObject({ cashier: { cashierId: 'csh-1' } });
  });

  it('guards deactivating the last active cashier/manager while PIN unlock is required', async () => {
    const sole = createHarness({
      requireCashierPin: true,
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });
    await expect(
      sole.cashiersService.updateCashier(
        'org-1',
        'biz-1',
        'csh-1',
        { isActive: false },
        OWNER_USER,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    const withManager = createHarness({
      requireCashierPin: true,
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
        { id: 'mgr-1', display_name: 'Ramesh', role: 'manager', pin: '9988' },
      ],
    });
    await expect(
      withManager.cashiersService.updateCashier(
        'org-1',
        'biz-1',
        'mgr-1',
        { role: 'cashier' },
        OWNER_USER,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('gates stock adjustments behind the cashier PIN and audits the actor', async () => {
    const gated = createHarness({
      requireCashierPin: true,
      cashiers: [
        { id: 'csh-1', display_name: 'Priya', role: 'cashier', pin: '1234' },
      ],
    });
    await expect(
      gated.inventoryService.adjustStock(
        'org-1',
        'biz-1',
        {
          productId: 'prod-1',
          type: 'STOCK_IN',
          quantityDelta: 5,
        } as never,
        { user: OWNER_USER },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const session = await gated.cashiersService.verifyPin(
      'org-1',
      'biz-1',
      { cashierId: 'csh-1', pin: '1234' },
      OWNER_USER,
    );
    const out = await gated.inventoryService.adjustStock(
      'org-1',
      'biz-1',
      {
        productId: 'prod-1',
        type: 'STOCK_IN',
        quantityDelta: 5,
      } as never,
      { cashierToken: session.token, user: OWNER_USER },
    );
    expect(out.product.id).toBe('prod-1');
    expect(gated.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'pos',
        action: 'pos.stock.adjusted',
        metadata: expect.objectContaining({
          cashierId: 'csh-1',
          cashierName: 'Priya',
        }),
      }),
    );
  });
});
