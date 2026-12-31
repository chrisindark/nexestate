import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { DormitoryService } from '../dormitory/dormitory.service.js';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import type { LodgeService } from '../lodge/lodge.service.js';
import type { RentService } from '../rent/rent.service.js';
import { PaymentLinksService } from './payment-links.service.js';

type Row = Record<string, unknown>;

function baseLink(overrides: Row = {}): Row {
  return {
    id: 'plink-1',
    organizationId: 'org-a',
    tokenPrefix: 'toktok12',
    linkCode: 'PL-20261220-ABCDEF',
    provider: 'upi_manual',
    providerLinkId: null,
    providerPaymentUrl: null,
    targetType: 'rent_charge',
    targetId: 'chg-1',
    payerType: 'tenant',
    payerId: 'ten-1',
    payerName: 'Tenant One',
    payerPhone: null,
    payerEmail: null,
    title: 'Rent Charge CHG-1',
    description: null,
    currency: 'INR',
    amountPaise: 5900000,
    upiId: null,
    upiPayeeName: null,
    upiIntentUrl: null,
    status: 'active',
    referenceNumber: null,
    recordedPaymentId: null,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    paidAt: null,
    cancelledAt: null,
    createdBy: 'user-owner',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

interface HarnessOptions {
  links?: Row[];
  settingsRow?: Row | null;
  orgRow?: Row | null;
  rentCharge?: Row | null;
  lodgeReservation?: Row | null;
  dormCharge?: Row | null;
  flagEnabled?: boolean;
  rentRecordPayment?: () => Promise<{ id: string }>;
  lockImpl?: <T>(fn: () => Promise<T>) => Promise<T | null>;
  tenantQueryOverride?: (sql: string, params: unknown[]) => unknown;
  userContextOverride?: (sql: string, params: unknown[]) => unknown;
}

function setup(options: HarnessOptions = {}) {
  const links = new Map<string, Row>();
  for (const l of options.links ?? [baseLink()]) links.set(l.id as string, l);
  const webhookEvents = new Map<string, Row>(); // provider:eventId
  const eventsById = new Map<string, Row>();
  let lockResultOverride:
    ((fn: () => Promise<unknown>) => Promise<unknown>) | null = null;

  const rentRecordPayment = vi.fn(
    options.rentRecordPayment ?? (async () => ({ id: 'pay-1' })),
  );
  const lodgeRecordPayment = vi.fn(async () => ({ id: 'lpay-1' }));
  const dormRecordPayment = vi.fn(async () => ({ id: 'dpay-1' }));

  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, params: unknown[] = []) => {
      if (options.tenantQueryOverride) {
        const override = options.tenantQueryOverride(sql, params);
        if (override !== undefined) return override;
      }
      if (sql.includes('FROM public.organization_payment_settings')) {
        return { rows: options.settingsRow ? [options.settingsRow] : [] };
      }
      if (sql.includes('INSERT INTO public.organization_payment_settings')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM public.organizations')) {
        return { rows: options.orgRow ? [options.orgRow] : [] };
      }
      if (sql.includes('FROM public.rent_charges')) {
        return { rows: options.rentCharge ? [options.rentCharge] : [] };
      }
      if (sql.includes('FROM public.lodge_reservations r')) {
        if (sql.includes('INSERT')) return { rows: [], rowCount: 1 };
        return {
          rows: options.lodgeReservation ? [options.lodgeReservation] : [],
        };
      }
      if (sql.includes('FROM public.dorm_fee_charges')) {
        if (sql.includes('INSERT')) return { rows: [], rowCount: 1 };
        if (sql.includes('SELECT allocation_id')) {
          return {
            rows: options.dormCharge
              ? [{ allocation_id: options.dormCharge.allocation_id }]
              : [],
          };
        }
        return {
          rows: options.dormCharge ? [options.dormCharge] : [],
        };
      }
      if (sql.includes('INSERT INTO public.payment_links')) {
        const p = params;
        const row = baseLink({
          id: p[0],
          organizationId: p[1],
          tokenPrefix: p[3],
          linkCode: p[4],
          provider: p[5],
          targetType: p[6],
          targetId: p[7],
          payerType: p[8],
          payerId: p[9],
          payerName: p[10],
          payerPhone: p[11],
          payerEmail: p[12],
          title: p[13],
          description: p[14],
          currency: p[15],
          amountPaise: p[16],
          upiId: p[17],
          upiPayeeName: p[18],
          upiIntentUrl: p[19],
          expiresAt: p[20],
          createdBy: p[21],
        });
        links.set(row.id as string, row);
        return { rows: [], rowCount: 1 };
      }
      if (
        sql.includes('UPDATE public.payment_links') &&
        sql.includes("SET status = 'paid'")
      ) {
        const [ref, orgId, id] = params;
        const link = links.get(id as string);
        if (link && link.organizationId === orgId && link.status === 'active') {
          link.status = 'paid';
          link.referenceNumber = ref;
          return { rows: [{ id }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("SET status = 'active'")) {
        const link = links.get(params[1] as string);
        if (link && !link.recordedPaymentId) {
          link.status = 'active';
          link.referenceNumber = null;
        }
        return { rows: [], rowCount: link ? 1 : 0 };
      }
      if (
        sql.includes('UPDATE public.payment_links') &&
        sql.includes("SET status = 'cancelled'")
      ) {
        const link = links.get(params[1] as string);
        if (link && link.status === 'active') {
          link.status = 'cancelled';
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SET recorded_payment_id')) {
        const link = links.get(params[2] as string);
        if (link) link.recordedPaymentId = params[0];
        return { rows: [], rowCount: link ? 1 : 0 };
      }
      if (sql.includes('FROM public.lodge_payments')) {
        return { rows: [{ id: 'lpay-1' }] };
      }
      if (sql.includes('FROM public.dorm_payments')) {
        return { rows: [{ id: 'dpay-1' }] };
      }
      if (
        sql.includes('FROM public.payment_links') &&
        sql.includes('WHERE organization_id = $1 AND id = $2')
      ) {
        const link = links.get(params[1] as string);
        return { rows: link ? [{ ...link }] : [] };
      }
      if (sql.includes('FROM public.payment_links')) {
        const rows = [...links.values()].filter((l) => {
          if (l.organizationId !== params[0]) return false;
          let idx = 1;
          if (sql.includes('status = $')) {
            if (l.status !== params[idx]) return false;
            idx += 1;
          }
          if (sql.includes('target_type = $')) {
            if (l.targetType !== params[idx]) return false;
            idx += 1;
          }
          if (sql.includes('target_id = $')) {
            if (l.targetId !== params[idx]) return false;
            idx += 1;
          }
          return true;
        });
        return { rows };
      }
      if (sql.includes('SELECT amount_paise AS "amountPaise"')) {
        const link = links.get(params[1] as string);
        return {
          rows: link ? [{ amountPaise: link.amountPaise }] : [],
        };
      }
      if (sql.includes('INSERT INTO public.payment_webhook_events')) {
        const [id, provider, eventId, eventType, orgId, linkId, sha] = params;
        const key = `${provider}:${eventId}`;
        if (webhookEvents.has(key)) {
          throw Object.assign(new Error('duplicate key'), { code: '23505' });
        }
        const row = {
          id,
          provider,
          eventId,
          eventType,
          organizationId: orgId,
          paymentLinkId: linkId,
          payloadSha256: sha,
          status: 'received',
          errorMessage: null,
        };
        webhookEvents.set(key as string, row);
        eventsById.set(id as string, row);
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM public.payment_webhook_events')) {
        const [provider, eventId] = params;
        const row = webhookEvents.get(`${provider}:${eventId}`);
        return { rows: row ? [{ ...row }] : [] };
      }
      if (sql.includes("SET status = 'received'")) {
        const row = eventsById.get(params[0] as string);
        if (row) row.status = 'received';
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      if (sql.includes("SET status = 'processed'")) {
        const row = eventsById.get(params[0] as string);
        if (row) row.status = 'processed';
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      if (sql.includes("SET status = 'ignored'")) {
        const row = eventsById.get(params[0] as string);
        if (row) row.status = 'ignored';
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      if (sql.includes("SET status = 'failed'")) {
        const row = eventsById.get(params[1] as string);
        if (row) {
          row.status = 'failed';
          row.errorMessage = params[0];
        }
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  );

  const userContextQuery = vi.fn(
    async (_ctx: unknown, sql: string, params: unknown[] = []) => {
      if (options.userContextOverride) {
        const override = options.userContextOverride(sql, params);
        if (override !== undefined) return override;
      }
      if (sql.includes('lookup_public_payment_link($1)')) {
        const link = links.get('plink-1');
        return {
          rows: link
            ? [
                {
                  organizationId: link.organizationId,
                  linkCode: link.linkCode,
                  organizationName: 'Org A',
                  provider: link.provider,
                  providerPaymentUrl: link.providerPaymentUrl,
                  targetType: link.targetType,
                  payerName: link.payerName,
                  title: link.title,
                  description: null,
                  currency: link.currency,
                  amountPaise: link.amountPaise,
                  upiId: link.upiId,
                  upiPayeeName: link.upiPayeeName,
                  upiIntentUrl: link.upiIntentUrl,
                  status: link.status,
                  referenceNumber: link.referenceNumber,
                  expiresAt: link.expiresAt,
                  paidAt: link.paidAt,
                },
              ]
            : [],
        };
      }
      if (sql.includes('lookup_payment_link_by_provider_ref')) {
        const link = [...links.values()].find(
          (l) => l.providerLinkId === params[1],
        );
        return {
          rows: link
            ? [
                {
                  id: link.id,
                  organization_id: link.organizationId,
                  status: link.status,
                },
              ]
            : [],
        };
      }
      return { rows: [] };
    },
  );

  const db = {
    withSessionAdvisoryLock: vi.fn(
      async <T>(_key: number, fn: () => Promise<T>): Promise<T | null> => {
        if (lockResultOverride)
          return lockResultOverride(fn) as Promise<T | null>;
        return fn();
      },
    ),
    tenantQuery,
    userContextQuery,
  };
  const audit = { record: vi.fn(async () => undefined) };
  const config = {
    get: vi.fn(() => 'https://app.example/'),
  };
  const featureFlags = {
    isEnabled: vi.fn().mockResolvedValue(options.flagEnabled ?? true),
  };
  const service = new PaymentLinksService(
    db as unknown as DatabaseService,
    config as unknown as AppConfigService,
    audit as unknown as AuditService,
    { recordPayment: rentRecordPayment } as unknown as RentService,
    { recordPayment: lodgeRecordPayment } as unknown as LodgeService,
    { recordPayment: dormRecordPayment } as unknown as DormitoryService,
    featureFlags as unknown as FeatureFlagsService,
  );
  return {
    service,
    db,
    audit,
    config,
    featureFlags,
    links,
    webhookEvents,
    eventsById,
    rentRecordPayment,
    lodgeRecordPayment,
    dormRecordPayment,
    tenantQuery,
    userContextQuery,
    setLockImpl: (
      fn: ((fn: () => Promise<unknown>) => Promise<unknown>) | null,
    ) => {
      lockResultOverride = fn;
    },
  };
}

function razorpayWebhook(
  secret = 'whsec-test',
  amount: number | null = 5900000,
) {
  const payment: Record<string, unknown> = { id: 'pay_9' };
  if (amount !== null) payment.amount = amount;
  const body = {
    event: 'payment_link.paid',
    payload: {
      payment_link: { entity: { id: 'plink_123' } },
      payment: { entity: payment },
    },
  };
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
  return {
    body,
    rawBody,
    headers: {
      'x-razorpay-signature': signature,
      'x-razorpay-event-id': 'evt_1',
    },
  };
}

describe('PaymentLinksService settings and listing', () => {
  it('returns defaults when no settings row exists', async () => {
    const { service } = setup();
    const settings = await service.getSettings('org-a');
    expect(settings).toMatchObject({
      organizationId: 'org-a',
      upiId: null,
      defaultProvider: 'upi_manual',
      defaultExpiryHours: 168,
    });
  });

  it('returns persisted settings values', async () => {
    const { service } = setup({
      settingsRow: {
        upiId: 'merchant@okaxis',
        upiPayeeName: 'Merchant',
        defaultProvider: 'razorpay',
        defaultExpiryHours: 24,
      },
    });
    const settings = await service.getSettings('org-a');
    expect(settings).toMatchObject({
      upiId: 'merchant@okaxis',
      upiPayeeName: 'Merchant',
      defaultProvider: 'razorpay',
      defaultExpiryHours: 24,
    });
  });

  it('validates and persists updated settings', async () => {
    const { service, tenantQuery } = setup();
    await expect(
      service.updateSettings('org-a', { upiId: 'not-a-vpa' } as never),
    ).rejects.toThrow(BadRequestException);

    await service.updateSettings(
      'org-a',
      {
        upiId: '  merchant@okaxis ',
        upiPayeeName: '  ',
        defaultProvider: 'upi_manual',
        defaultExpiryHours: 48,
      } as never,
      'user-1',
    );
    const insert = tenantQuery.mock.calls.find((call) =>
      String(call[1]).includes(
        'INSERT INTO public.organization_payment_settings',
      ),
    );
    expect(insert?.[2]).toEqual([
      'org-a',
      'merchant@okaxis',
      null,
      'upi_manual',
      48,
      'user-1',
    ]);

    await service.updateSettings('org-a', { upiId: '  ' } as never);
    const clear = tenantQuery.mock.calls
      .filter((call) =>
        String(call[1]).includes(
          'INSERT INTO public.organization_payment_settings',
        ),
      )
      .at(-1);
    expect(clear?.[2]?.[1]).toBeNull();
    expect(clear?.[2]?.[5]).toBeNull();
  });

  it('lists links with every optional filter and maps expired links', async () => {
    const expired = new Date(Date.now() - 60_000).toISOString();
    const { service, tenantQuery } = setup({
      links: [
        baseLink({ id: 'plink-1', status: 'active', expiresAt: expired }),
        baseLink({
          id: 'plink-2',
          status: 'paid',
          targetType: 'lodge_reservation',
          targetId: 'rsv-1',
        }),
      ],
    });

    const filtered = await service.listLinks('org-a', {
      status: 'active',
      targetType: 'rent_charge',
      targetId: 'chg-1',
    } as never);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].status).toBe('expired');
    const call = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('ORDER BY created_at DESC LIMIT 200'),
    );
    expect(call?.[1]).toContain('status = $2');
    expect(call?.[2]).toEqual(['org-a', 'active', 'rent_charge', 'chg-1']);

    const all = await service.listLinks('org-a', {} as never);
    expect(all).toHaveLength(2);
  });

  it('gets a link by id and rejects missing links', async () => {
    const { service } = setup();
    const link = await service.getLinkById('org-a', 'plink-1');
    expect(link.amountPaise).toBe(5900000);

    await expect(service.getLinkById('org-a', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('PaymentLinksService createLink', () => {
  const rentCharge = {
    id: 'chg-1',
    lease_id: 'lse-1',
    tenant_id: 'ten-1',
    charge_number: 'CHG-1',
    net_amount_paise: '100000',
    paid_amount_paise: '40000',
    status: 'posted',
    tenant_name: 'Asha',
    phone: '999',
    email: 'a@b.c',
  };
  const lodgeReservation = {
    id: 'rsv-1',
    guest_id: 'guest-1',
    reservation_number: 'RSV-1',
    status: 'checked_in',
    guest_name: 'Guest',
    phone: null,
    email: null,
    total_charges: '80000',
    total_payments: '0',
  };
  const dormCharge = {
    id: 'dchg-1',
    allocation_id: 'alloc-1',
    resident_id: 'res-1',
    charge_number: 'DCHG-1',
    net_amount_paise: '50000',
    paid_amount_paise: '50000',
    status: 'posted',
    resident_name: 'Res',
    phone: null,
    email: null,
  };

  it('creates a rent_charge link with UPI intent and returns a public URL', async () => {
    const { service, links, audit, config } = setup({
      rentCharge,
      settingsRow: {
        upiId: 'merchant@okaxis',
        upiPayeeName: 'Merchant',
        defaultProvider: 'upi_manual',
        defaultExpiryHours: 24,
      },
      orgRow: { name: 'Org A', default_currency: 'INR' },
    });

    const res = await service.createLink(
      'org-a',
      {
        targetType: 'rent_charge',
        targetId: 'chg-1',
        provider: 'upi_manual',
        description: '  pay now ',
      } as never,
      'user-1',
    );

    expect(res.publicUrl).toMatch(/^https:\/\/app\.example\/pay\//);
    expect(res.rawToken.length).toBeGreaterThan(20);
    const stored = links.get(res.link.id);
    expect(stored).toMatchObject({
      targetType: 'rent_charge',
      payerType: 'tenant',
      payerName: 'Asha',
      amountPaise: 60000,
      description: 'pay now',
      title: 'Rent Charge CHG-1',
    });
    expect(String(stored?.upiIntentUrl)).toContain('upi://pay?');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment_link.created' }),
    );
    expect(config.get).toHaveBeenCalledWith('app.appUrl', { infer: true });
  });

  it('creates lodge and dorm links with explicit amounts and fallback payee name', async () => {
    const lodge = setup({
      lodgeReservation,
      orgRow: { name: 'Fallback Org', default_currency: 'INR' },
    });
    const lodgeRes = await lodge.service.createLink('org-a', {
      targetType: 'lodge_reservation',
      targetId: 'rsv-1',
      amountPaise: 50000,
      title: '  Stay  ',
    } as never);
    expect(lodgeRes.link.title).toBe('Stay');
    expect(lodgeRes.link.payerType).toBe('lodge_guest');
    expect(lodgeRes.link.upiPayeeName).toBe('Fallback Org');

    const dorm = setup({ dormCharge });
    const dormRes = await dorm.service.createLink('org-a', {
      targetType: 'dorm_fee',
      targetId: 'dchg-1',
      amountPaise: 12345,
    } as never);
    expect(dormRes.link.payerType).toBe('dorm_resident');
    expect(dormRes.link.upiPayeeName).toBe('Nexestate');
    expect(dormRes.link.upiIntentUrl).toBeNull();
  });

  it('rejects missing or settled targets and zero amounts', async () => {
    const missingRent = setup({ rentCharge: null });
    await expect(
      missingRent.service.createLink('org-a', {
        targetType: 'rent_charge',
        targetId: 'missing',
      } as never),
    ).rejects.toThrow(/Rent charge 'missing' not found/);

    for (const status of ['void', 'waived']) {
      const voided = setup({ rentCharge: { ...rentCharge, status } });
      await expect(
        voided.service.createLink('org-a', {
          targetType: 'rent_charge',
          targetId: 'chg-1',
        } as never),
      ).rejects.toThrow(ConflictException);
    }

    const missingLodge = setup({ lodgeReservation: null });
    await expect(
      missingLodge.service.createLink('org-a', {
        targetType: 'lodge_reservation',
        targetId: 'missing',
      } as never),
    ).rejects.toThrow(/Lodge reservation 'missing' not found/);

    for (const status of ['cancelled', 'no_show']) {
      const cancelled = setup({
        lodgeReservation: { ...lodgeReservation, status },
      });
      await expect(
        cancelled.service.createLink('org-a', {
          targetType: 'lodge_reservation',
          targetId: 'rsv-1',
        } as never),
      ).rejects.toThrow(ConflictException);
    }

    const missingDorm = setup({ dormCharge: null });
    await expect(
      missingDorm.service.createLink('org-a', {
        targetType: 'dorm_fee',
        targetId: 'missing',
      } as never),
    ).rejects.toThrow(/Dorm fee charge 'missing' not found/);

    for (const status of ['void', 'waived']) {
      const voided = setup({ dormCharge: { ...dormCharge, status } });
      await expect(
        voided.service.createLink('org-a', {
          targetType: 'dorm_fee',
          targetId: 'dchg-1',
          amountPaise: 100,
        } as never),
      ).rejects.toThrow(ConflictException);
    }

    const zeroDue = setup({
      rentCharge: { ...rentCharge, paid_amount_paise: '100000' },
    });
    await expect(
      zeroDue.service.createLink('org-a', {
        targetType: 'rent_charge',
        targetId: 'chg-1',
      } as never),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects non-upi_manual providers', async () => {
    const { service } = setup();
    await expect(
      service.createLink('org-a', {
        targetType: 'rent_charge',
        targetId: 'chg-1',
        provider: 'cashfree',
      } as never),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});

describe('PaymentLinksService public link view', () => {
  it('returns the public view for an active link', async () => {
    const { service } = setup();
    const view = await service.getPublicLink('raw-token');
    expect(view).toMatchObject({
      linkCode: 'PL-20261220-ABCDEF',
      organizationName: 'Org A',
      status: 'active',
      amountPaise: 5900000,
    });
  });

  it('marks expired active links as expired', async () => {
    const { service } = setup({
      links: [
        baseLink({
          expiresAt: new Date(Date.now() - 60_000).toISOString(),
        }),
      ],
    });
    const view = await service.getPublicLink('raw-token');
    expect(view.status).toBe('expired');
  });

  it('rejects unknown links and disabled workspaces', async () => {
    const { service, links } = setup();
    links.clear();
    await expect(service.getPublicLink('raw-token')).rejects.toThrow(
      NotFoundException,
    );

    const disabled = setup({ flagEnabled: false });
    await expect(disabled.service.getPublicLink('raw-token')).rejects.toThrow(
      ForbiddenException,
    );
  });
});

describe('PaymentLinksService reconcileLink', () => {
  const rentCharge = {
    lease_id: 'lse-1',
    tenant_id: 'ten-1',
  };
  const dormCharge = { allocation_id: 'alloc-1' };

  it('reconciles a rent charge with explicit details', async () => {
    const { service, links, audit, rentRecordPayment } = setup({ rentCharge });
    const res = await service.reconcileLink(
      'org-a',
      'plink-1',
      {
        paymentMethod: 'CARD',
        referenceNumber: '  REF-9 ',
        paymentDate: '2026-02-02',
        notes: '  manual ',
      } as never,
      'user-1',
    );
    expect(rentRecordPayment).toHaveBeenCalledWith(
      'org-a',
      expect.objectContaining({
        tenantId: 'ten-1',
        leaseId: 'lse-1',
        amountPaise: 5900000,
        paymentMethod: 'CARD',
        paymentDate: '2026-02-02',
        referenceNumber: 'REF-9',
        notes: 'manual',
      }),
      'user-1',
    );
    expect(res.status).toBe('paid');
    expect(res.recordedPaymentId).toBe('pay-1');
    expect(links.get('plink-1')?.referenceNumber).toBe('REF-9');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment_link.reconciled' }),
    );
  });

  it('uses defaults when reconcile details are omitted', async () => {
    const { service, rentRecordPayment } = setup({ rentCharge });
    await service.reconcileLink('org-a', 'plink-1', {} as never);
    expect(rentRecordPayment).toHaveBeenCalledWith(
      'org-a',
      expect.objectContaining({
        paymentMethod: 'UPI',
        referenceNumber: 'PL-20261220-ABCDEF',
        notes: 'Settled via payment link PL-20261220-ABCDEF',
      }),
      undefined,
    );
  });

  it('reconciles a lodge reservation and a dorm fee charge', async () => {
    const lodge = setup({
      links: [baseLink({ targetType: 'lodge_reservation', targetId: 'rsv-1' })],
    });
    const lodgeRes = await lodge.service.reconcileLink('org-a', 'plink-1', {
      financeAccountId: 'acc-1',
    } as never);
    expect(lodge.lodgeRecordPayment).toHaveBeenCalledWith(
      'org-a',
      'rsv-1',
      expect.objectContaining({ financeAccountId: 'acc-1' }),
      undefined,
    );
    expect(lodgeRes.recordedPaymentId).toBe('lpay-1');

    const dorm = setup({
      links: [baseLink({ targetType: 'dorm_fee', targetId: 'dchg-1' })],
      dormCharge,
    });
    const dormRes = await dorm.service.reconcileLink('org-a', 'plink-1', {
      financeAccountId: 'acc-2',
    } as never);
    expect(dorm.dormRecordPayment).toHaveBeenCalledWith(
      'org-a',
      'alloc-1',
      expect.objectContaining({ financeAccountId: 'acc-2' }),
      undefined,
    );
    expect(dormRes.recordedPaymentId).toBe('dpay-1');
  });

  it('rejects already-paid, cancelled, or concurrently-locked links', async () => {
    const paid = setup({ links: [baseLink({ status: 'paid' })] });
    await expect(
      paid.service.reconcileLink('org-a', 'plink-1', {} as never),
    ).rejects.toThrow(/already been paid/);

    const cancelled = setup({ links: [baseLink({ status: 'cancelled' })] });
    await expect(
      cancelled.service.reconcileLink('org-a', 'plink-1', {} as never),
    ).rejects.toThrow(/cancelled link/);

    const locked = setup({ rentCharge });
    locked.setLockImpl(async () => null);
    await expect(
      locked.service.reconcileLink('org-a', 'plink-1', {} as never),
    ).rejects.toThrow(/currently being reconciled/);

    const race = setup({ rentCharge });
    race.setLockImpl(async (fn) => fn());
    race.links.set('plink-1', baseLink({ status: 'paid' }));
    await expect(
      race.service.reconcileLink('org-a', 'plink-1', {} as never),
    ).rejects.toThrow(/already been paid/);
  });

  it('rejects links whose target disappeared', async () => {
    const missingRent = setup({ rentCharge: null });
    await expect(
      missingRent.service.reconcileLink('org-a', 'plink-1', {} as never),
    ).rejects.toThrow(/Linked rent charge no longer exists/);

    const missingDorm = setup({
      links: [baseLink({ targetType: 'dorm_fee', targetId: 'dchg-1' })],
      dormCharge: null,
    });
    await expect(
      missingDorm.service.reconcileLink('org-a', 'plink-1', {} as never),
    ).rejects.toThrow(/Linked dormitory charge no longer exists/);
  });

  it('reverts the paid claim when recording the payment fails for dorm', async () => {
    const { service, links, dormRecordPayment } = setup({
      dormCharge,
      links: [baseLink({ targetType: 'dorm_fee', targetId: 'dchg-1' })],
    });
    dormRecordPayment.mockRejectedValueOnce(new Error('dorm down'));
    await expect(
      service.reconcileLink('org-a', 'plink-1', {} as never),
    ).rejects.toThrow('dorm down');
    expect(links.get('plink-1')?.status).toBe('active');
  });
});

describe('PaymentLinksService cancelLink', () => {
  it('cancels an active link and audits it', async () => {
    const { service, audit } = setup();
    const res = await service.cancelLink('org-a', 'plink-1', 'user-1');
    expect(res.status).toBe('cancelled');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment_link.cancelled' }),
    );
  });

  it('rejects cancelling non-active links and unknown links', async () => {
    const paid = setup({ links: [baseLink({ status: 'paid' })] });
    await expect(paid.service.cancelLink('org-a', 'plink-1')).rejects.toThrow(
      /Only active payment links/,
    );

    const missing = setup();
    missing.links.clear();
    await expect(
      missing.service.cancelLink('org-a', 'missing'),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('PaymentLinksService handleWebhook', () => {
  it('rejects missing secrets, missing raw body, and invalid signatures', async () => {
    const prev = process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    try {
      const { service } = setup();
      await expect(
        service.handleWebhook('razorpay', Buffer.from('{}'), {}, {}),
      ).rejects.toThrow(ServiceUnavailableException);
    } finally {
      if (prev === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
      else process.env.RAZORPAY_WEBHOOK_SECRET = prev;
    }

    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service } = setup();
    await expect(
      service.handleWebhook('razorpay', undefined, {}, {}),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.handleWebhook('razorpay', Buffer.from('{}'), {}, {}),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('ignores unparseable payloads and events without a provider link id', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service } = setup();

    const empty = { event: 'payment_link.paid' };
    const rawEmpty = Buffer.from(JSON.stringify(empty));
    const headers = {
      'x-razorpay-signature': crypto
        .createHmac('sha256', 'whsec-test')
        .update(rawEmpty)
        .digest('hex'),
    };
    await expect(
      service.handleWebhook('razorpay', rawEmpty, headers, empty),
    ).resolves.toEqual({ status: 'ignored' });

    const noLink = {
      event: 'payment_link.paid',
      payload: { payment_link: { entity: {} } },
    };
    const rawNoLink = Buffer.from(JSON.stringify(noLink));
    const res = await service.handleWebhook(
      'razorpay',
      rawNoLink,
      {
        'x-razorpay-signature': [
          crypto
            .createHmac('sha256', 'whsec-test')
            .update(rawNoLink)
            .digest('hex'),
        ],
        'x-razorpay-event-id': ['evt_2'],
      },
      noLink,
    );
    expect(res).toEqual({ status: 'ignored', eventId: 'evt_2' });
  });

  it('ignores webhooks for unknown provider links', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service } = setup({
      links: [baseLink({ providerLinkId: 'other' })],
    });
    const { body, rawBody, headers } = razorpayWebhook();
    await expect(
      service.handleWebhook('razorpay', rawBody, headers, body),
    ).resolves.toEqual({ status: 'ignored', eventId: 'evt_1' });
  });

  it('treats non-paid events as ignored and records the event', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service, webhookEvents } = setup({
      links: [baseLink({ providerLinkId: 'plink_123' })],
    });
    const body = {
      event: 'payment_link.expired',
      payload: { payment_link: { entity: { id: 'plink_123' } } },
    };
    const rawBody = Buffer.from(JSON.stringify(body));
    const headers = {
      'x-razorpay-signature': crypto
        .createHmac('sha256', 'whsec-test')
        .update(rawBody)
        .digest('hex'),
      'x-razorpay-event-id': 'evt_expired',
    };
    await expect(
      service.handleWebhook('razorpay', rawBody, headers, body),
    ).resolves.toEqual({
      status: 'ignored',
      eventId: 'evt_expired',
      linkId: 'plink-1',
    });
    expect(webhookEvents.get('razorpay:evt_expired')?.status).toBe('ignored');

    // duplicate processed delivery is dropped
    await expect(
      service.handleWebhook('razorpay', rawBody, headers, body),
    ).resolves.toEqual({
      status: 'duplicate',
      eventId: 'evt_expired',
      linkId: 'plink-1',
    });
  });

  it('reprocesses failed duplicate deliveries', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service, webhookEvents, eventsById, rentRecordPayment } = setup({
      links: [baseLink({ providerLinkId: 'plink_123' })],
      rentCharge: {
        lease_id: 'lse-1',
        tenant_id: 'ten-1',
      },
    });
    const failed = {
      id: 'pwe-old',
      provider: 'razorpay',
      eventId: 'evt_1',
      status: 'failed',
      organizationId: 'org-a',
      paymentLinkId: 'plink-1',
    };
    webhookEvents.set('razorpay:evt_1', failed);
    eventsById.set('pwe-old', failed);
    const { body, rawBody, headers } = razorpayWebhook();
    await expect(
      service.handleWebhook('razorpay', rawBody, headers, body),
    ).resolves.toMatchObject({ status: 'processed' });
    expect(rentRecordPayment).toHaveBeenCalled();
  });

  it('reconciles when the gateway omits the paid amount', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service, rentRecordPayment } = setup({
      links: [baseLink({ providerLinkId: 'plink_123' })],
      rentCharge: { lease_id: 'lse-1', tenant_id: 'ten-1' },
    });
    const { body, rawBody, headers } = razorpayWebhook('whsec-test', null);
    const res = await service.handleWebhook('razorpay', rawBody, headers, body);
    expect(res.status).toBe('processed');
    expect(rentRecordPayment).toHaveBeenCalledTimes(1);
  });

  it('fails the event and rethrows when reconciliation throws', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service, webhookEvents } = setup({
      links: [baseLink({ providerLinkId: 'plink_123' })],
      rentCharge: { lease_id: 'lse-1', tenant_id: 'ten-1' },
      rentRecordPayment: async () => {
        throw new Error('ledger unavailable');
      },
    });
    const { body, rawBody, headers } = razorpayWebhook();
    await expect(
      service.handleWebhook('razorpay', rawBody, headers, body),
    ).rejects.toThrow('ledger unavailable');
    expect(webhookEvents.get('razorpay:evt_1')?.status).toBe('failed');
  });

  it('propagates non-duplicate insert errors and handles cashfree webhooks', async () => {
    process.env.CASHFREE_WEBHOOK_SECRET = 'cf-secret';
    const { service, rentRecordPayment, tenantQuery } = setup({
      links: [baseLink({ providerLinkId: 'link_cf_1' })],
      rentCharge: { lease_id: 'lse-1', tenant_id: 'ten-1' },
    });
    const body = {
      type: 'PAYMENT_LINK_EVENT',
      data: {
        link_id: 'link_cf_1',
        order: { order_id: 'order_1', order_amount: '59000.00' },
        payment: { cf_payment_id: 42, payment_amount: '59000.00' },
        payment_status: 'SUCCESS',
      },
    };
    const rawBody = Buffer.from(JSON.stringify(body));
    const ts = '1700000000';
    const sig = crypto
      .createHmac('sha256', 'cf-secret')
      .update(ts)
      .update(rawBody)
      .digest('base64');
    const res = await service.handleWebhook(
      'cashfree',
      rawBody,
      { 'x-webhook-timestamp': ts, 'x-webhook-signature': sig },
      body,
    );
    expect(res.status).toBe('processed');
    expect(rentRecordPayment).toHaveBeenCalled();

    const boom = setup({
      links: [baseLink({ providerLinkId: 'link_cf_1' })],
      tenantQueryOverride: (sql) => {
        if (sql.includes('INSERT INTO public.payment_webhook_events')) {
          throw Object.assign(new Error('boom'), { code: '99999' });
        }
        return undefined;
      },
    });
    await expect(
      boom.service.handleWebhook(
        'cashfree',
        rawBody,
        { 'x-webhook-timestamp': ts, 'x-webhook-signature': sig },
        body,
      ),
    ).rejects.toThrow('boom');
    expect(tenantQuery).toBeDefined();
  });
});
