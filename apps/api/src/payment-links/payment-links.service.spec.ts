import crypto from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import { DormitoryService } from '../dormitory/dormitory.service.js';
import { LodgeService } from '../lodge/lodge.service.js';
import { RentService } from '../rent/rent.service.js';
import { PaymentLinksService } from './payment-links.service.js';

type LinkRow = Record<string, unknown>;
type EventRow = Record<string, unknown>;

function makeLink(overrides: LinkRow = {}): LinkRow {
  return {
    id: 'plink-1',
    organizationId: 'org-a',
    tokenPrefix: 'toktok12',
    linkCode: 'PL-20261220-ABCDEF',
    provider: 'razorpay',
    providerLinkId: 'plink_123',
    providerPaymentUrl: 'https://rzp.io/abc',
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

function setup(
  options: { recordPaymentImpl?: () => Promise<{ id: string }> } = {},
) {
  const links = new Map<string, LinkRow>();
  const events = new Map<string, EventRow>(); // key: provider:eventId
  const eventsById = new Map<string, EventRow>();
  links.set('plink-1', makeLink());

  const recordPayment = vi.fn(
    options.recordPaymentImpl ?? (async () => ({ id: 'pay-1' })),
  );

  const db = {
    withSessionAdvisoryLock: vi.fn(
      async <T>(_key: number, fn: () => Promise<T>): Promise<T | null> => fn(),
    ),
    userContextQuery: vi
      .fn()
      .mockImplementation(
        async (_ctx: unknown, sql: string, params: unknown[] = []) => {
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
              rowCount: link ? 1 : 0,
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
              rowCount: link ? 1 : 0,
            };
          }
          return { rows: [], rowCount: 0 };
        },
      ),
    tenantQuery: vi
      .fn()
      .mockImplementation(
        async (_orgId: string, sql: string, params: unknown[] = []) => {
          if (sql.includes('INSERT INTO public.payment_webhook_events')) {
            const [id, provider, eventId, eventType, orgId, linkId, sha] =
              params as [
                string,
                string,
                string,
                string,
                string,
                string,
                string,
              ];
            const key = `${provider}:${eventId}`;
            if (events.has(key)) {
              throw Object.assign(new Error('duplicate key'), {
                code: '23505',
              });
            }
            const row: EventRow = {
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
            events.set(key, row);
            eventsById.set(id, row);
            return { rows: [], rowCount: 1 };
          }
          if (sql.includes('FROM public.payment_webhook_events')) {
            const [provider, eventId] = params as [string, string];
            const row = events.get(`${provider}:${eventId}`);
            return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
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
          if (sql.includes("SET status = 'failed'")) {
            const row = eventsById.get(params[1] as string);
            if (row) row.status = 'failed';
            return { rows: [], rowCount: row ? 1 : 0 };
          }
          if (
            sql.includes('UPDATE public.payment_links') &&
            sql.includes("SET status = 'paid'")
          ) {
            const [ref, orgId, id] = params as [string, string, string];
            const link = links.get(id);
            if (
              link &&
              link.organizationId === orgId &&
              link.status === 'active'
            ) {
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
          if (sql.includes('SET recorded_payment_id')) {
            const link = links.get(params[2] as string);
            if (link) link.recordedPaymentId = params[0];
            return { rows: [], rowCount: link ? 1 : 0 };
          }
          if (sql.includes('FROM public.payment_links')) {
            const link = links.get(params[1] as string);
            return { rows: link ? [{ ...link }] : [], rowCount: link ? 1 : 0 };
          }
          if (sql.includes('FROM public.organization_payment_settings')) {
            return { rows: [], rowCount: 0 };
          }
          if (sql.includes('FROM public.rent_charges')) {
            return {
              rows: [{ lease_id: 'lse-1', tenant_id: 'ten-1' }],
              rowCount: 1,
            };
          }
          return { rows: [], rowCount: 0 };
        },
      ),
  };

  const config = {
    get: vi.fn((key: string) =>
      key === 'app.appUrl' ? 'https://app.example' : undefined,
    ),
  };

  const featureFlags = {
    isEnabled: vi.fn().mockResolvedValue(true),
  };

  const service = new PaymentLinksService(
    db as unknown as DatabaseService,
    config as unknown as AppConfigService,
    { record: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService,
    { recordPayment } as unknown as RentService,
    {} as LodgeService,
    {} as DormitoryService,
    featureFlags as never,
  );

  return { service, links, events, eventsById, recordPayment, featureFlags };
}

function razorpayWebhook(secret = 'whsec-test', amount = 5900000) {
  const body = {
    event: 'payment_link.paid',
    payload: {
      payment_link: { entity: { id: 'plink_123', amount } },
      payment: { entity: { id: 'pay_9', amount } },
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

describe('PaymentLinksService', () => {
  it('rejects gateway-provider link creation until gateway creation is wired', async () => {
    const { service } = setup();
    await expect(
      service.createLink(
        'org-a',
        {
          targetType: 'rent_charge',
          targetId: 'chg-1',
          provider: 'razorpay',
        } as never,
        'user-owner',
      ),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('reconciles a paid webhook end to end', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service, links, events, recordPayment } = setup();
    const { body, rawBody, headers } = razorpayWebhook();

    const res = await service.handleWebhook('razorpay', rawBody, headers, body);

    expect(res.status).toBe('processed');
    expect(recordPayment).toHaveBeenCalledTimes(1);
    expect(links.get('plink-1')?.status).toBe('paid');
    expect(links.get('plink-1')?.recordedPaymentId).toBe('pay-1');
    expect(events.get('razorpay:evt_1')?.status).toBe('processed');
  });

  it('reprocesses a previously failed webhook delivery instead of dropping it as duplicate', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service, links, events, eventsById, recordPayment } = setup();
    const failedEvent: EventRow = {
      id: 'pwe-old',
      provider: 'razorpay',
      eventId: 'evt_1',
      status: 'failed',
      organizationId: 'org-a',
      paymentLinkId: 'plink-1',
    };
    events.set('razorpay:evt_1', failedEvent);
    eventsById.set('pwe-old', failedEvent);
    const { body, rawBody, headers } = razorpayWebhook();

    const res = await service.handleWebhook('razorpay', rawBody, headers, body);

    expect(res.status).toBe('processed');
    expect(recordPayment).toHaveBeenCalledTimes(1);
    expect(links.get('plink-1')?.status).toBe('paid');
    expect(events.get('razorpay:evt_1')?.status).toBe('processed');
  });

  it('fails the webhook event without reconciling on paid-amount mismatch', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec-test';
    const { service, links, events, recordPayment } = setup();
    const { body, rawBody, headers } = razorpayWebhook('whsec-test', 100);

    const res = await service.handleWebhook('razorpay', rawBody, headers, body);

    expect(res.status).toBe('failed');
    expect(recordPayment).not.toHaveBeenCalled();
    expect(links.get('plink-1')?.status).toBe('active');
    expect(events.get('razorpay:evt_1')?.status).toBe('failed');
  });

  it('blocks the public link view when the payment_links flag is disabled', async () => {
    const { service, featureFlags } = setup();
    featureFlags.isEnabled.mockResolvedValueOnce(false);
    await expect(service.getPublicLink('any-token')).rejects.toThrow(
      /currently disabled/,
    );
  });

  it('reverts the paid claim when recording the payment fails', async () => {
    const { service, links } = setup({
      recordPaymentImpl: async () => {
        throw new Error('rent ledger unavailable');
      },
    });

    await expect(
      service.reconcileLink('org-a', 'plink-1', {
        paymentMethod: 'UPI',
      } as never),
    ).rejects.toThrow('rent ledger unavailable');
    expect(links.get('plink-1')?.status).toBe('active');
    expect(links.get('plink-1')?.recordedPaymentId).toBeNull();
  });
});
