import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import type { MailService } from '../mail/mail.service.js';
import type { MaintenanceService } from '../maintenance/maintenance.service.js';
import { PortalService } from './portal.service.js';

describe('PortalService', () => {
  it('rejects revoked portal tokens', async () => {
    const db = {
      userContextQuery: vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'ptok-1',
            organizationId: 'org-1',
            organizationName: 'Acme',
            defaultCurrency: 'INR',
            timezone: 'Asia/Kolkata',
            locale: 'en-IN',
            subjectType: 'tenant',
            subjectId: 'ten-1',
            subjectName: 'Ravi',
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            revokedAt: new Date().toISOString(),
          },
        ],
      }),
    } as unknown as DatabaseService;

    const service = new PortalService(
      db,
      {
        get: vi.fn().mockReturnValue('https://app.example.com'),
      } as unknown as AppConfigService,
      { sendTransactional: vi.fn() } as unknown as MailService,
      { record: vi.fn() } as unknown as AuditService,
      { createTicket: vi.fn() } as unknown as MaintenanceService,
      {
        isEnabled: vi.fn().mockResolvedValue(true),
      } as unknown as FeatureFlagsService,
    );

    await expect(
      service.getPublicPortalSummary('abcdefghijklmnopqrstuvwx'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects expired portal tokens', async () => {
    const db = {
      userContextQuery: vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'ptok-2',
            organizationId: 'org-1',
            organizationName: 'Acme',
            defaultCurrency: 'INR',
            timezone: 'Asia/Kolkata',
            locale: 'en-IN',
            subjectType: 'tenant',
            subjectId: 'ten-1',
            subjectName: 'Ravi',
            expiresAt: new Date(Date.now() - 60_000).toISOString(),
            revokedAt: null,
          },
        ],
      }),
    } as unknown as DatabaseService;

    const service = new PortalService(
      db,
      {
        get: vi.fn().mockReturnValue('https://app.example.com'),
      } as unknown as AppConfigService,
      { sendTransactional: vi.fn() } as unknown as MailService,
      { record: vi.fn() } as unknown as AuditService,
      { createTicket: vi.fn() } as unknown as MaintenanceService,
      {
        isEnabled: vi.fn().mockResolvedValue(true),
      } as unknown as FeatureFlagsService,
    );

    await expect(
      service.getPublicPortalSummary('abcdefghijklmnopqrstuvwx'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
