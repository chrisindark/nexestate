import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import type { JobRunnerService } from '../jobs/job-runner.service.js';
import type { MailService } from '../mail/mail.service.js';
import {
  DigestsService,
  formatDigestMoney,
  renderDigestHtml,
} from './digests.service.js';

describe('digests rendering', () => {
  it('formats owner digest money using workspace currency and locale', () => {
    expect(formatDigestMoney(125_000, 'USD', 'en-US')).toContain('$1,250.00');
    expect(formatDigestMoney(125_000, 'INR', 'en-IN')).toContain('1,250.00');
  });

  it('renders digest text and HTML with optional sections toggled', () => {
    const out = renderDigestHtml(
      'Grand Heights',
      {
        periodStart: '2026-12-01',
        periodEnd: '2026-12-07',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        rentCollectedPaise: 5_000_000,
        lodgeCollectedPaise: 1_000_000,
        dormCollectedPaise: 500_000,
        posRevenuePaise: 250_000,
        totalCollectedPaise: 6_750_000,
        pendingDuesPaise: 800_000,
        occupancyPercent: 85,
        totalSpaces: 20,
        occupiedSpaces: 17,
        openMaintenanceTickets: 3,
        urgentMaintenanceTickets: 1,
        totalExpensesPaise: 120_000,
        topExpenses: [{ category: 'SUPPLIES', amountPaise: 120_000 }],
      },
      'en-IN',
      {
        includePosRevenue: true,
        includeMaintenance: true,
        includeExpenses: false,
      },
    );

    expect(out.subject).toContain('Grand Heights');
    expect(out.text).toContain('POS / Cafe Revenue');
    expect(out.text).toContain('Open Maintenance Tickets: 3 (1 urgent)');
    expect(out.text).not.toContain('Total Expenses');
    expect(out.html).not.toContain('Top Expense Categories');
  });
});

describe('DigestsService send idempotency', () => {
  it('claims the period slot before dispatch so a repeat send does not re-email', async () => {
    type LogRow = Record<string, unknown>;
    const logsByKey = new Map<string, LogRow>();
    const logsById = new Map<string, LogRow>();

    const db = {
      tenantQuery: vi
        .fn()
        .mockImplementation(
          async (_orgId: string, sql: string, params: unknown[] = []) => {
            if (sql.includes('INSERT INTO public.owner_digest_logs')) {
              const [
                id,
                orgId,
                periodType,
                start,
                end,
                recipients,
                subject,
                summaryJson,
                key,
                actor,
              ] = params as [
                string,
                string,
                string,
                string,
                string,
                string[],
                string,
                string,
                string,
                string | null,
              ];
              if (logsByKey.has(key)) return { rows: [], rowCount: 0 };
              const row: LogRow = {
                id,
                organizationId: orgId,
                periodType,
                periodStart: start,
                periodEnd: end,
                recipientEmails: recipients,
                subject,
                summaryJson: JSON.parse(summaryJson) as unknown,
                status: 'failed',
                errorMessage: 'Dispatch in progress.',
                triggeredBy: actor,
                sentAt: null,
                createdAt: new Date('2026-12-20T00:00:00.000Z'),
              };
              logsByKey.set(key, row);
              logsById.set(id, row);
              return { rows: [{ id }], rowCount: 1 };
            }
            if (
              sql.includes('FROM public.owner_digest_logs') &&
              sql.includes('idempotency_key = $2')
            ) {
              const row = logsByKey.get(params[1] as string);
              return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
            }
            if (sql.includes('UPDATE public.owner_digest_logs')) {
              const row = logsById.get(params[0] as string);
              if (row) {
                row.status = params[1];
                row.errorMessage = params[2];
                row.sentAt = params[3];
              }
              return { rows: [], rowCount: row ? 1 : 0 };
            }
            if (sql.includes('FROM public.owner_digest_settings')) {
              return {
                rows: [
                  {
                    enabled: true,
                    frequency: 'weekly',
                    dayOfWeek: 1,
                    dayOfMonth: 1,
                    sendHourLocal: 8,
                    recipientEmails: ['owner@x.com'],
                    includePosRevenue: true,
                    includeMaintenance: true,
                    includeExpenses: true,
                    lastSentAt: null,
                  },
                ],
                rowCount: 1,
              };
            }
            return { rows: [], rowCount: 0 };
          },
        ),
    };

    const mail = {
      sendTransactional: vi
        .fn()
        .mockResolvedValue({ delivered: true, skipped: false, error: null }),
    };

    const service = new DigestsService(
      db as unknown as DatabaseService,
      mail as unknown as MailService,
      {
        record: vi.fn().mockResolvedValue(undefined),
      } as unknown as AuditService,
      { registerJob: vi.fn() } as unknown as JobRunnerService,
      {
        isEnabled: vi.fn().mockResolvedValue(true),
      } as unknown as FeatureFlagsService,
    );

    const first = await service.sendDigestForOrg(
      'org-1',
      'weekly',
      '2026-12-14',
      '2026-12-20',
      'user-1',
    );
    expect(first.status).toBe('sent');

    const second = await service.sendDigestForOrg(
      'org-1',
      'weekly',
      '2026-12-14',
      '2026-12-20',
      'user-1',
    );
    expect(second.id).toBe(first.id);
    expect(second.status).toBe('sent');
    expect(mail.sendTransactional).toHaveBeenCalledTimes(1);
  });
});
