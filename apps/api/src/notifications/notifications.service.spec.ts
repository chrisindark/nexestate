import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import type { JobRunnerService } from '../jobs/job-runner.service.js';
import type { MailService } from '../mail/mail.service.js';
import {
  NOTIFICATIONS_SWEEP_JOB,
  NotificationsService,
} from './notifications.service.js';

const ownerUser: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-1',
  email: 'owner@example.in',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup(options?: { mailConfigured?: boolean }) {
  const client = {
    query: vi.fn().mockResolvedValue({ rows: [] }),
  };
  const db = {
    tenantQuery: vi.fn().mockResolvedValue({ rows: [] }),
    userContextQuery: vi.fn().mockResolvedValue({ rows: [] }),
    withSessionAdvisoryLock: vi.fn(
      async <T>(_key: number, fn: () => Promise<T>): Promise<T | null> => fn(),
    ),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const mail = {
    isConfigured: vi.fn().mockReturnValue(options?.mailConfigured ?? true),
    sendTransactional: vi
      .fn()
      .mockResolvedValue({ delivered: true, messageId: 'msg-1' }),
  };
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  };
  const registerJob = vi.fn();
  const jobRunner = {
    registerJob,
  };

  const service = new NotificationsService(
    db as unknown as DatabaseService,
    mail as unknown as MailService,
    audit as unknown as AuditService,
    jobRunner as unknown as JobRunnerService,
  );
  return { service, db, client, mail, audit, registerJob };
}

describe('NotificationsService', () => {
  it('registers the notifications-sweep job on module init', () => {
    const { service, registerJob } = setup();
    service.onModuleInit();
    expect(registerJob).toHaveBeenCalledWith(
      NOTIFICATIONS_SWEEP_JOB,
      expect.any(Function),
    );
  });

  it('prepares wa.me WhatsApp links and logs prepared notifications', async () => {
    const { service, db, audit } = setup();
    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM public.notification_settings')) {
        return { rows: [] };
      }
      if (sql.includes('FROM public.organizations')) {
        return { rows: [{ name: 'Sunrise Residency' }] };
      }
      if (sql.includes('FROM public.rent_charges')) {
        return {
          rows: [
            {
              id: 'chg-1',
              chargeNumber: 'CHG-2026-01',
              dueDate: '2026-12-20',
              netAmountPaise: 1500000,
              paidAmountPaise: 0,
              leaseNumber: 'LSE-1',
              tenantId: 'ten-1',
              tenantName: 'Meera Nair',
              tenantEmail: 'meera@example.in',
              tenantPhone: '9876543210',
              propertyId: 'prop-1',
            },
          ],
        };
      }
      return {
        rows: [
          {
            id: 'ntf-1',
            organizationId: 'org-1',
            triggerType: 'rent_due',
            channel: 'whatsapp_link',
            recipientType: 'tenant',
            recipientId: 'ten-1',
            recipientName: 'Meera Nair',
            recipientContact: '9876543210',
            entityType: 'rent_charge',
            entityId: 'chg-1',
            subject: 'Rent Due Reminder',
            messagePreview: 'Hi Meera Nair',
            whatsappUrl: 'https://wa.me/919876543210?text=...',
            status: 'prepared',
            idempotencyKey: 'manual:1',
            errorMessage: null,
            triggeredBy: 'user-owner',
            sentAt: '2026-12-17T10:00:00.000Z',
            createdAt: '2026-12-17T10:00:00.000Z',
          },
        ],
      };
    });

    const result = await service.sendManualNotification(
      'org-1',
      {
        triggerType: 'rent_due',
        channel: 'whatsapp_link',
        entityId: 'chg-1',
      },
      ownerUser,
    );

    expect(result.whatsappUrl).toContain('https://wa.me/919876543210?text=');
    expect(result.log.status).toBe('prepared');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'notification',
        action: 'notification.whatsapp_prepared',
      }),
    );
  });

  it.each(['lodge_confirmation', 'lodge_checkout_reminder'] as const)(
    'resolves lodge notification scope through the room space without querying a nonexistent rm.property_id column (%s)',
    async (triggerType) => {
      const { service, db, audit } = setup();
      db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
        if (sql.includes('FROM public.notification_settings')) {
          return { rows: [] };
        }
        if (sql.includes('FROM public.organizations')) {
          return { rows: [{ name: 'Sunrise Lodge' }] };
        }
        // Mirrors PostgreSQL failing with "column rm.property_id does not exist".
        if (sql.includes('rm.property_id')) {
          throw new Error('column rm.property_id does not exist');
        }
        if (sql.includes('FROM public.lodge_reservations')) {
          if (sql.includes('g.id AS "guestId"')) {
            return {
              rows: [
                {
                  id: 'res-1',
                  reservationNumber: 'RES-2026-01',
                  checkInDate: '2026-12-30',
                  checkOutDate: '2027-01-02',
                  nightlyRatePaise: 250000,
                  status: 'checked_in',
                  roomNumber: '101',
                  businessId: 'biz-1',
                  propertyId: 'prop-1',
                  guestId: 'guest-1',
                  guestName: 'Arjun Rao',
                  guestEmail: 'arjun@example.in',
                  guestPhone: '9876543210',
                },
              ],
            };
          }
          return {
            rows: [{ propertyId: 'prop-1', businessId: 'biz-1' }],
          };
        }
        if (sql.includes('INSERT INTO public.notification_logs')) {
          return {
            rows: [
              {
                id: 'ntf-1',
                organizationId: 'org-1',
                triggerType,
                channel: 'whatsapp_link',
                recipientType: 'lodge_guest',
                recipientId: 'guest-1',
                recipientName: 'Arjun Rao',
                recipientContact: '9876543210',
                entityType: 'lodge_reservation',
                entityId: 'res-1',
                subject: 'Lodge notice',
                messagePreview: 'Hi Arjun Rao',
                whatsappUrl: 'https://wa.me/919876543210?text=...',
                status: 'prepared',
                idempotencyKey: 'manual:lodge:1',
                errorMessage: null,
                triggeredBy: 'user-owner',
                sentAt: '2026-12-31T10:00:00.000Z',
                createdAt: '2026-12-31T10:00:00.000Z',
              },
            ],
          };
        }
        return { rows: [] };
      });

      const result = await service.sendManualNotification(
        'org-1',
        { triggerType, channel: 'whatsapp_link', entityId: 'res-1' },
        ownerUser,
      );

      expect(result.whatsappUrl).toContain('https://wa.me/919876543210?text=');
      expect(result.log.status).toBe('prepared');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'notification.whatsapp_prepared',
          resourceType: 'lodge_reservation',
          resourceId: 'res-1',
        }),
      );
    },
  );

  it('rejects email send when disabled in settings or recipient lacks an email', async () => {
    const { service, db } = setup();
    db.tenantQuery.mockResolvedValueOnce({
      rows: [
        {
          organizationId: 'org-1',
          emailEnabled: false,
          whatsappLinksEnabled: true,
          rentDueReminderEnabled: true,
          rentDueDaysBefore: 3,
          rentOverdueReminderEnabled: true,
          rentReceiptEmailEnabled: true,
          leaseExpiryAlertEnabled: true,
          leaseExpiryDaysBefore: 30,
          lodgeConfirmationEnabled: true,
          dormFeeReminderEnabled: true,
          creditReminderEnabled: true,
          updatedAt: null,
        },
      ],
    });

    await expect(
      service.sendManualNotification(
        'org-1',
        { triggerType: 'rent_due', channel: 'email', entityId: 'chg-1' },
        ownerUser,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM public.notification_settings'))
        return { rows: [] };
      if (sql.includes('FROM public.organizations')) {
        return { rows: [{ name: 'Sunrise' }] };
      }
      if (sql.includes('FROM public.pos_customers')) {
        if (
          sql.includes('AS "propertyId"') ||
          sql.includes('AS "businessId"')
        ) {
          return { rows: [{ businessId: 'biz-1' }] };
        }
        return {
          rows: [
            {
              id: 'cust-1',
              name: 'Walk-in',
              email: null,
              phone: '9876543210',
              outstandingCreditPaise: 50000,
              businessId: 'biz-1',
              businessName: 'Corner Shop',
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(
      service.sendManualNotification(
        'org-1',
        {
          triggerType: 'credit_reminder',
          channel: 'email',
          entityId: 'cust-1',
        },
        ownerUser,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('skips scheduled sweep cleanly when mail is unconfigured and deduplicates via ON CONFLICT', async () => {
    const unconfigured = setup({ mailConfigured: false });
    await expect(unconfigured.service.runScheduledSweep()).resolves.toEqual({
      mailConfigured: false,
      organizationsScanned: 0,
      sent: 0,
      skipped: 0,
      failed: 0,
    });

    const { service, db, mail } = setup({ mailConfigured: true });
    db.userContextQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'org-1',
          name: 'Sunrise',
          enabledModules: ['tenancy'],
          emailEnabled: true,
          rentDueReminderEnabled: true,
          rentDueDaysBefore: 3,
          rentOverdueReminderEnabled: false,
          leaseExpiryAlertEnabled: false,
          leaseExpiryDaysBefore: 30,
          lodgeConfirmationEnabled: false,
          dormFeeReminderEnabled: false,
        },
      ],
    });
    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM public.rent_charges')) {
        return {
          rows: [
            {
              id: 'chg-1',
              chargeNumber: 'CHG-1',
              dueDate: '2026-12-18',
              netAmountPaise: 100000,
              paidAmountPaise: 0,
              leaseNumber: 'LSE-1',
              tenantId: 'ten-1',
              tenantName: 'Arjun',
              tenantEmail: 'arjun@example.in',
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO public.notification_logs')) {
        // First run already claimed the idempotency slot
        return { rows: [] };
      }
      if (sql.includes('SELECT id, status, created_at AS "createdAt"')) {
        return {
          rows: [
            {
              id: 'log-1',
              status: 'sent',
              createdAt: '2026-12-19T00:00:00.000Z',
            },
          ],
        };
      }
      return { rows: [] };
    });

    const sweep = await service.runScheduledSweep();
    expect(sweep).toEqual({
      mailConfigured: true,
      organizationsScanned: 1,
      sent: 0,
      skipped: 1,
      failed: 0,
    });
    expect(mail.sendTransactional).not.toHaveBeenCalled();
  });

  it('retries a previously failed scheduled notification log row', async () => {
    const { service, db, mail } = setup({ mailConfigured: true });
    db.userContextQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'org-1',
          name: 'Sunrise',
          enabledModules: ['tenancy'],
          emailEnabled: true,
          rentDueReminderEnabled: true,
          rentDueDaysBefore: 3,
          rentOverdueReminderEnabled: false,
          leaseExpiryAlertEnabled: false,
          leaseExpiryDaysBefore: 30,
          lodgeConfirmationEnabled: false,
          dormFeeReminderEnabled: false,
        },
      ],
    });
    db.tenantQuery.mockImplementation(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM public.rent_charges')) {
        return {
          rows: [
            {
              id: 'chg-1',
              chargeNumber: 'CHG-1',
              dueDate: '2026-12-18',
              netAmountPaise: 100000,
              paidAmountPaise: 0,
              leaseNumber: 'LSE-1',
              tenantId: 'ten-1',
              tenantName: 'Arjun',
              tenantEmail: 'arjun@example.in',
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO public.notification_logs')) {
        return { rows: [] };
      }
      if (sql.includes('SELECT id, status, created_at AS "createdAt"')) {
        return {
          rows: [
            {
              id: 'log-failed-1',
              status: 'failed',
              createdAt: '2026-12-19T00:00:00.000Z',
            },
          ],
        };
      }
      if (sql.includes("SET status = 'pending'")) {
        return { rows: [{ id: 'log-failed-1' }] };
      }
      if (sql.includes('UPDATE public.notification_logs')) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    const sweep = await service.runScheduledSweep();
    expect(sweep).toEqual({
      mailConfigured: true,
      organizationsScanned: 1,
      sent: 1,
      skipped: 0,
      failed: 0,
    });
    expect(mail.sendTransactional).toHaveBeenCalledTimes(1);
  });

  it('persists all notification settings columns with the new reminder fields', async () => {
    const { service, client } = setup();
    client.query.mockResolvedValue({
      rows: [
        {
          organizationId: 'org-1',
          emailEnabled: true,
          whatsappLinksEnabled: true,
          rentDueReminderEnabled: true,
          rentDueDaysBefore: 3,
          rentOverdueReminderEnabled: true,
          rentReceiptEmailEnabled: true,
          leaseExpiryAlertEnabled: true,
          leaseExpiryDaysBefore: 30,
          lodgeConfirmationEnabled: true,
          lodgeCheckoutReminderEnabled: true,
          lodgeCheckoutDaysBefore: 2,
          dormFeeReminderEnabled: true,
          dormStayEndReminderEnabled: true,
          dormStayEndDaysBefore: 4,
          creditReminderEnabled: true,
          updatedAt: null,
        },
      ],
    });

    await service.updateSettings(
      'org-1',
      { lodgeCheckoutDaysBefore: 2, dormStayEndDaysBefore: 4 },
      ownerUser,
    );

    const updateCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO public.notification_settings'),
    );
    expect(updateCall).toBeTruthy();
    expect(updateCall?.[1]).toEqual([
      'org-1',
      true,
      true,
      true,
      3,
      true,
      true,
      true,
      30,
      true,
      true,
      2,
      true,
      true,
      4,
      true,
      'user-owner',
    ]);
  });
});
