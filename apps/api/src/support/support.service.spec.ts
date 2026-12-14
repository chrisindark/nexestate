import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { requestContextStorage } from '../common/request-context.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { MailService } from '../mail/mail.service.js';
import { SupportService } from './support.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
};

function setup(mailConfig: Record<string, unknown> = {}) {
  const createdAt = new Date('2026-12-13T10:00:00.000Z');
  const db = {
    tenantQuery: vi.fn().mockImplementation(async (_orgId, _sql, params) => ({
      rows: [
        {
          id: params[0],
          organizationId: params[1],
          userId: params[2],
          email: params[3],
          subject: params[4],
          message: params[5],
          status: 'open',
          route: params[6],
          appVersion: params[7],
          correlationId: params[8],
          consentSupportAccess: params[9],
          createdAt,
          updatedAt: createdAt,
        },
      ],
    })),
    userContextQuery: vi.fn().mockResolvedValue({ rows: [] }),
  };

  const mail = {
    sendTransactional: vi
      .fn()
      .mockResolvedValue({ delivered: true, messageId: 'msg-1' }),
  };

  const config = {
    get: vi.fn((key: string) => {
      if (key === 'mail') {
        return {
          brevoApiKey: 'key',
          fromEmail: 'noreply@example.com',
          fromName: 'Nexestate',
          replyToEmail: 'support@example.com',
          ...mailConfig,
        };
      }
      return undefined;
    }),
  };

  const service = new SupportService(
    db as unknown as DatabaseService,
    mail as unknown as MailService,
    config as unknown as AppConfigService,
  );

  return { service, db, mail, config };
}

describe('SupportService', () => {
  it('attaches server diagnostics and emails support inbox with Reply-To customer email', async () => {
    const { service, db, mail } = setup();

    const ticket = await requestContextStorage.run(
      {
        correlationId: 'cid-support-123',
        method: 'POST',
        path: '/api/v1/support',
        startedAt: Date.now(),
      },
      () =>
        service.create(user, {
          subject: 'Cannot download invoice',
          message: 'Clicking PDF does nothing on mobile.',
          route: '/pos?tab=orders#top',
          consentSupportAccess: true,
        }),
    );

    expect(ticket).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      email: 'owner@example.com',
      subject: 'Cannot download invoice',
      status: 'open',
      route: '/pos',
      correlationId: 'cid-support-123',
      consentSupportAccess: true,
    });
    expect(ticket.appVersion).toBeTruthy();

    expect(db.tenantQuery).toHaveBeenCalledWith(
      'org-1',
      expect.stringContaining('INSERT INTO public.support_tickets'),
      expect.arrayContaining([
        ticket.id,
        'org-1',
        'user-1',
        'owner@example.com',
        'Cannot download invoice',
        'Clicking PDF does nothing on mobile.',
        '/pos',
        ticket.appVersion,
        'cid-support-123',
        true,
      ]),
    );

    expect(mail.sendTransactional).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'support@example.com',
        replyTo: 'owner@example.com',
        tags: ['support-ticket'],
        text: expect.stringContaining(
          'Temporary Support Access Consent: Granted',
        ),
      }),
    );
  });

  it('falls back to MAIL_FROM_EMAIL when MAIL_REPLY_TO_EMAIL is unset', async () => {
    const { service, mail } = setup({ replyToEmail: undefined });
    await service.create(user, {
      subject: 'Help',
      message: 'Need assistance.',
    });

    expect(mail.sendTransactional).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'noreply@example.com',
        replyTo: 'owner@example.com',
      }),
    );
  });

  it('still creates the ticket when mail delivery fails or throws', async () => {
    const { service, mail } = setup();
    mail.sendTransactional.mockResolvedValueOnce({
      delivered: false,
      error: 'Brevo HTTP 500',
    });

    const first = await service.create(user, {
      subject: 'Mail returned error',
      message: 'Should still succeed.',
    });
    expect(first.status).toBe('open');

    mail.sendTransactional.mockRejectedValueOnce(new Error('network down'));
    const second = await service.create(user, {
      subject: 'Mail threw',
      message: 'Should still succeed too.',
    });
    expect(second.status).toBe('open');
  });

  it('lists tickets strictly inside caller organization', async () => {
    const { service, db } = setup();
    db.tenantQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 't-1',
          organizationId: 'org-1',
          userId: 'user-1',
          email: 'owner@example.com',
          subject: 'Issue',
          message: 'Details',
          status: 'open',
          route: '/help',
          appVersion: '0.1.0',
          correlationId: 'cid-1',
          consentSupportAccess: false,
          createdAt: '2026-12-13T10:00:00.000Z',
          updatedAt: '2026-12-13T10:00:00.000Z',
        },
      ],
    });

    const items = await service.listForOrganization('org-1');
    expect(items).toHaveLength(1);
    expect(db.tenantQuery).toHaveBeenCalledWith(
      'org-1',
      expect.stringContaining('FROM public.support_tickets'),
      ['org-1'],
    );
  });

  it('updates ticket status under platformAdmin context and throws NotFound when missing', async () => {
    const { service, db } = setup();
    db.userContextQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 't-1',
          organizationId: 'org-1',
          userId: 'user-1',
          email: 'owner@example.com',
          subject: 'Issue',
          message: 'Details',
          status: 'in_progress',
          route: '/help',
          appVersion: '0.1.0',
          correlationId: 'cid-1',
          consentSupportAccess: true,
          createdAt: '2026-12-13T10:00:00.000Z',
          updatedAt: '2026-12-13T10:05:00.000Z',
        },
      ],
    });

    const updated = await service.updateStatus('t-1', 'in_progress');
    expect(updated.status).toBe('in_progress');
    expect(db.userContextQuery).toHaveBeenCalledWith(
      { platformAdmin: true },
      expect.stringContaining('UPDATE public.support_tickets'),
      ['t-1', 'in_progress'],
    );

    db.userContextQuery.mockResolvedValueOnce({ rows: [] });
    await expect(service.updateStatus('missing', 'closed')).rejects.toThrow(
      NotFoundException,
    );
  });
});
