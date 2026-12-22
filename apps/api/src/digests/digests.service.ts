import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { addDaysYmd, getTodayKolkata } from '../common/date.util.js';
import type {
  OwnerDigestFrequency,
  OwnerDigestLog,
  OwnerDigestSettings,
  OwnerDigestSummary,
} from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service.js';
import { JobRunnerService } from '../jobs/job-runner.service.js';
import { MailService } from '../mail/mail.service.js';
import type { UpdateDigestSettingsDto } from './dto/digests.dto.js';

export const OWNER_DIGEST_JOB = 'owner-digest';

function toIso(val: Date | string | null): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

export function formatDigestMoney(
  paise: number,
  currency: string,
  locale: string,
): string {
  try {
    return new Intl.NumberFormat(locale || 'en-IN', {
      style: 'currency',
      currency: currency || 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format((paise || 0) / 100);
  } catch {
    return `${currency || 'INR'} ${((paise || 0) / 100).toFixed(2)}`;
  }
}

export function renderDigestHtml(
  orgName: string,
  summary: OwnerDigestSummary,
  locale: string,
  options: {
    includePosRevenue: boolean;
    includeMaintenance: boolean;
    includeExpenses: boolean;
  },
): { subject: string; text: string; html: string } {
  const fmt = (p: number) => formatDigestMoney(p, summary.currency, locale);
  const subject = `${orgName} Owner Digest (${summary.periodStart} to ${summary.periodEnd})`;

  const lines: string[] = [
    subject,
    '',
    `Total Collected: ${fmt(summary.totalCollectedPaise)}`,
    `  - Rent: ${fmt(summary.rentCollectedPaise)}`,
    `  - Lodge: ${fmt(summary.lodgeCollectedPaise)}`,
    `  - Dormitory: ${fmt(summary.dormCollectedPaise)}`,
  ];
  if (options.includePosRevenue) {
    lines.push(`  - POS / Cafe Revenue: ${fmt(summary.posRevenuePaise)}`);
  }
  lines.push(
    `Pending Dues: ${fmt(summary.pendingDuesPaise)}`,
    `Occupancy: ${summary.occupancyPercent}% (${summary.occupiedSpaces}/${summary.totalSpaces} spaces)`,
  );
  if (options.includeMaintenance) {
    lines.push(
      `Open Maintenance Tickets: ${summary.openMaintenanceTickets} (${summary.urgentMaintenanceTickets} urgent)`,
    );
  }
  if (options.includeExpenses) {
    lines.push(`Total Expenses: ${fmt(summary.totalExpensesPaise)}`);
    if (summary.topExpenses.length > 0) {
      lines.push('Top Expense Categories:');
      for (const e of summary.topExpenses) {
        lines.push(`  - ${e.category}: ${fmt(e.amountPaise)}`);
      }
    }
  }

  const rows: string[] = [
    `<tr><td style="padding:6px 0;color:#475569">Rent Collected</td><td style="padding:6px 0;text-align:right;font-weight:600">${fmt(summary.rentCollectedPaise)}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#475569">Lodge Collected</td><td style="padding:6px 0;text-align:right;font-weight:600">${fmt(summary.lodgeCollectedPaise)}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#475569">Dormitory Collected</td><td style="padding:6px 0;text-align:right;font-weight:600">${fmt(summary.dormCollectedPaise)}</td></tr>`,
  ];
  if (options.includePosRevenue) {
    rows.push(
      `<tr><td style="padding:6px 0;color:#475569">POS / Cafe Revenue</td><td style="padding:6px 0;text-align:right;font-weight:600">${fmt(summary.posRevenuePaise)}</td></tr>`,
    );
  }
  rows.push(
    `<tr style="border-top:1px solid #e2e8f0"><td style="padding:8px 0;font-weight:700">Total Collected</td><td style="padding:8px 0;text-align:right;font-weight:700">${fmt(summary.totalCollectedPaise)}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#b45309">Pending Dues</td><td style="padding:6px 0;text-align:right;font-weight:600;color:#b45309">${fmt(summary.pendingDuesPaise)}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#475569">Occupancy</td><td style="padding:6px 0;text-align:right;font-weight:600">${summary.occupancyPercent}% (${summary.occupiedSpaces}/${summary.totalSpaces})</td></tr>`,
  );
  if (options.includeMaintenance) {
    rows.push(
      `<tr><td style="padding:6px 0;color:#475569">Open Maintenance Tickets</td><td style="padding:6px 0;text-align:right;font-weight:600">${summary.openMaintenanceTickets} (${summary.urgentMaintenanceTickets} urgent)</td></tr>`,
    );
  }
  if (options.includeExpenses) {
    rows.push(
      `<tr><td style="padding:6px 0;color:#dc2626">Total Expenses</td><td style="padding:6px 0;text-align:right;font-weight:600;color:#dc2626">${fmt(summary.totalExpensesPaise)}</td></tr>`,
    );
  }

  const topExpenseHtml =
    options.includeExpenses && summary.topExpenses.length > 0
      ? `<h3 style="margin:16px 0 8px;font-size:14px">Top Expense Categories</h3><ul>${summary.topExpenses
          .map(
            (e) =>
              `<li>${e.category}: <strong>${fmt(e.amountPaise)}</strong></li>`,
          )
          .join('')}</ul>`
      : '';

  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
      <h2 style="margin-bottom:4px">${orgName}</h2>
      <p style="margin-top:0;color:#64748b;font-size:13px">Owner Performance Digest &middot; ${summary.periodStart} to ${summary.periodEnd}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">${rows.join('')}</table>
      ${topExpenseHtml}
    </div>
  `.trim();

  return { subject, text: lines.join('\n'), html };
}

@Injectable()
export class DigestsService implements OnModuleInit {
  private readonly logger = new Logger(DigestsService.name);
  private jobRegistered = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly jobRunner: JobRunnerService,
    private readonly featureFlags: FeatureFlagsService,
  ) {}

  onModuleInit(): void {
    if (this.jobRegistered) return;
    this.jobRunner.registerJob(OWNER_DIGEST_JOB, () =>
      this.runScheduledSweep(),
    );
    this.jobRegistered = true;
  }

  async getSettings(orgId: string): Promise<OwnerDigestSettings> {
    const res = await this.db.tenantQuery<{
      enabled: boolean;
      frequency: OwnerDigestFrequency;
      dayOfWeek: number;
      dayOfMonth: number;
      sendHourLocal: number;
      recipientEmails: string[];
      includePosRevenue: boolean;
      includeMaintenance: boolean;
      includeExpenses: boolean;
      lastSentAt: Date | string | null;
    }>(
      orgId,
      `SELECT
         enabled,
         frequency,
         day_of_week AS "dayOfWeek",
         day_of_month AS "dayOfMonth",
         send_hour_local AS "sendHourLocal",
         recipient_emails AS "recipientEmails",
         include_pos_revenue AS "includePosRevenue",
         include_maintenance AS "includeMaintenance",
         include_expenses AS "includeExpenses",
         last_sent_at AS "lastSentAt"
       FROM public.owner_digest_settings
       WHERE organization_id = $1
       LIMIT 1;`,
      [orgId],
    );
    const row = res.rows[0];
    return {
      organizationId: orgId,
      enabled: Boolean(row?.enabled ?? false),
      frequency: row?.frequency ?? 'weekly',
      dayOfWeek: Number(row?.dayOfWeek ?? 1),
      dayOfMonth: Number(row?.dayOfMonth ?? 1),
      sendHourLocal: Number(row?.sendHourLocal ?? 8),
      recipientEmails: Array.isArray(row?.recipientEmails)
        ? row.recipientEmails
        : [],
      includePosRevenue: Boolean(row?.includePosRevenue ?? true),
      includeMaintenance: Boolean(row?.includeMaintenance ?? true),
      includeExpenses: Boolean(row?.includeExpenses ?? true),
      lastSentAt: toIso(row?.lastSentAt ?? null),
    };
  }

  async updateSettings(
    orgId: string,
    dto: UpdateDigestSettingsDto,
    actorId?: string,
  ): Promise<OwnerDigestSettings> {
    const current = await this.getSettings(orgId);
    const nextRecipients =
      dto.recipientEmails !== undefined
        ? Array.from(
            new Set(dto.recipientEmails.map((e) => e.trim().toLowerCase())),
          )
        : current.recipientEmails;

    await this.db.tenantQuery(
      orgId,
      `INSERT INTO public.owner_digest_settings (
         organization_id, enabled, frequency, day_of_week, day_of_month,
         send_hour_local, recipient_emails,
         include_pos_revenue, include_maintenance, include_expenses,
         updated_by, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,CURRENT_TIMESTAMP)
       ON CONFLICT (organization_id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         frequency = EXCLUDED.frequency,
         day_of_week = EXCLUDED.day_of_week,
         day_of_month = EXCLUDED.day_of_month,
         send_hour_local = EXCLUDED.send_hour_local,
         recipient_emails = EXCLUDED.recipient_emails,
         include_pos_revenue = EXCLUDED.include_pos_revenue,
         include_maintenance = EXCLUDED.include_maintenance,
         include_expenses = EXCLUDED.include_expenses,
         updated_by = EXCLUDED.updated_by,
         updated_at = CURRENT_TIMESTAMP;`,
      [
        orgId,
        dto.enabled ?? current.enabled,
        dto.frequency ?? current.frequency,
        dto.dayOfWeek ?? current.dayOfWeek,
        dto.dayOfMonth ?? current.dayOfMonth,
        dto.sendHourLocal ?? current.sendHourLocal,
        nextRecipients,
        dto.includePosRevenue ?? current.includePosRevenue,
        dto.includeMaintenance ?? current.includeMaintenance,
        dto.includeExpenses ?? current.includeExpenses,
        actorId ?? null,
      ],
    );
    return this.getSettings(orgId);
  }

  async listLogs(orgId: string): Promise<OwnerDigestLog[]> {
    const res = await this.db.tenantQuery<{
      id: string;
      organizationId: string;
      periodType: 'weekly' | 'monthly' | 'manual';
      periodStart: string;
      periodEnd: string;
      recipientEmails: string[];
      subject: string;
      summaryJson: OwnerDigestSummary;
      status: 'sent' | 'skipped' | 'failed';
      errorMessage: string | null;
      triggeredBy: string | null;
      sentAt: Date | string | null;
      createdAt: Date | string;
    }>(
      orgId,
      `SELECT
         id,
         organization_id AS "organizationId",
         period_type AS "periodType",
         period_start AS "periodStart",
         period_end AS "periodEnd",
         recipient_emails AS "recipientEmails",
         subject,
         summary_json AS "summaryJson",
         status,
         error_message AS "errorMessage",
         triggered_by AS "triggeredBy",
         sent_at AS "sentAt",
         created_at AS "createdAt"
       FROM public.owner_digest_logs
       WHERE organization_id = $1
       ORDER BY created_at DESC
       LIMIT 50;`,
      [orgId],
    );
    return res.rows.map((r) => ({
      ...r,
      sentAt: toIso(r.sentAt),
      createdAt: toIso(r.createdAt) ?? '',
    }));
  }

  async computeSummary(
    orgId: string,
    periodStart: string,
    periodEnd: string,
  ): Promise<{
    orgName: string;
    locale: string;
    summary: OwnerDigestSummary;
  }> {
    const [
      orgRes,
      rentRes,
      lodgeRes,
      dormRes,
      posRes,
      duesRes,
      spaceRes,
      mntRes,
      expRes,
    ] = await Promise.all([
      this.db.tenantQuery<{
        name: string;
        default_currency: string;
        timezone: string;
        locale: string;
      }>(
        orgId,
        `SELECT name, default_currency, timezone, locale FROM public.organizations WHERE id = $1 LIMIT 1;`,
        [orgId],
      ),
      this.db.tenantQuery<{ total: string | number }>(
        orgId,
        `SELECT COALESCE(SUM(amount_paise), 0) AS total
           FROM public.rent_payments
           WHERE organization_id = $1 AND status = 'posted'
             AND payment_date BETWEEN $2::date AND $3::date;`,
        [orgId, periodStart, periodEnd],
      ),
      this.db.tenantQuery<{ total: string | number }>(
        orgId,
        `SELECT COALESCE(SUM(amount_paise), 0) AS total
           FROM public.lodge_payments
           WHERE organization_id = $1 AND status = 'posted'
             AND payment_date BETWEEN $2::date AND $3::date;`,
        [orgId, periodStart, periodEnd],
      ),
      this.db.tenantQuery<{ total: string | number }>(
        orgId,
        `SELECT COALESCE(SUM(amount_paise), 0) AS total
           FROM public.dorm_payments
           WHERE organization_id = $1 AND status = 'posted'
             AND payment_date BETWEEN $2::date AND $3::date;`,
        [orgId, periodStart, periodEnd],
      ),
      this.db.tenantQuery<{ total: string | number }>(
        orgId,
        `SELECT COALESCE(SUM(total_paise), 0) AS total
           FROM public.sales_orders
           WHERE organization_id = $1 AND status = 'COMPLETED'
             AND created_at::date BETWEEN $2::date AND $3::date;`,
        [orgId, periodStart, periodEnd],
      ),
      this.db.tenantQuery<{ total: string | number }>(
        orgId,
        `SELECT
             COALESCE((SELECT SUM(net_amount_paise - paid_amount_paise) FROM public.rent_charges
                       WHERE organization_id = $1 AND status IN ('pending', 'partially_paid')), 0)
             + COALESCE((SELECT SUM(net_amount_paise - paid_amount_paise) FROM public.dorm_fee_charges
                         WHERE organization_id = $1 AND status IN ('pending', 'partially_paid')), 0) AS total;`,
        [orgId],
      ),
      this.db.tenantQuery<{ total: number; occupied: number }>(
        orgId,
        `SELECT
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE status = 'occupied')::int AS occupied
           FROM public.spaces
           WHERE organization_id = $1 AND status != 'inactive';`,
        [orgId],
      ),
      this.db.tenantQuery<{ open_cnt: number; urgent_cnt: number }>(
        orgId,
        `SELECT
             COUNT(*) FILTER (WHERE status IN ('open', 'assigned', 'in_progress'))::int AS open_cnt,
             COUNT(*) FILTER (WHERE status IN ('open', 'assigned', 'in_progress') AND priority = 'urgent')::int AS urgent_cnt
           FROM public.maintenance_tickets
           WHERE organization_id = $1;`,
        [orgId],
      ),
      this.db.tenantQuery<{ category: string; amount: string | number }>(
        orgId,
        `SELECT category, SUM(amount_paise) AS amount
           FROM public.shop_expenses
           WHERE organization_id = $1
             AND expense_date BETWEEN $2::date AND $3::date
           GROUP BY category
           ORDER BY amount DESC
           LIMIT 5;`,
        [orgId, periodStart, periodEnd],
      ),
    ]);

    const org = orgRes.rows[0];
    const rentCollectedPaise = Number(rentRes.rows[0]?.total ?? 0);
    const lodgeCollectedPaise = Number(lodgeRes.rows[0]?.total ?? 0);
    const dormCollectedPaise = Number(dormRes.rows[0]?.total ?? 0);
    const posRevenuePaise = Number(posRes.rows[0]?.total ?? 0);
    const totalSpaces = Number(spaceRes.rows[0]?.total ?? 0);
    const occupiedSpaces = Number(spaceRes.rows[0]?.occupied ?? 0);
    const occupancyPercent =
      totalSpaces > 0 ? Math.round((occupiedSpaces * 100) / totalSpaces) : 0;

    const topExpenses = expRes.rows.map((r) => ({
      category: r.category,
      amountPaise: Number(r.amount),
    }));
    const finExpRes = await this.db.tenantQuery<{ total: string | number }>(
      orgId,
      `SELECT COALESCE(SUM(amount_paise), 0) AS total
       FROM public.finance_transactions
       WHERE organization_id = $1
         AND transaction_type = 'expense'
         AND status = 'posted'
         AND source_type != 'shop_expense'
         AND transaction_date BETWEEN $2::date AND $3::date;`,
      [orgId, periodStart, periodEnd],
    );
    const shopTotal = topExpenses.reduce((acc, r) => acc + r.amountPaise, 0);
    const financeOtherExp = Number(finExpRes.rows[0]?.total ?? 0);

    return {
      orgName: org?.name ?? 'Workspace',
      locale: org?.locale ?? 'en-IN',
      summary: {
        periodStart,
        periodEnd,
        currency: org?.default_currency ?? 'INR',
        timezone: org?.timezone ?? 'Asia/Kolkata',
        rentCollectedPaise,
        lodgeCollectedPaise,
        dormCollectedPaise,
        posRevenuePaise,
        totalCollectedPaise:
          rentCollectedPaise +
          lodgeCollectedPaise +
          dormCollectedPaise +
          posRevenuePaise,
        pendingDuesPaise: Number(duesRes.rows[0]?.total ?? 0),
        occupancyPercent,
        totalSpaces,
        occupiedSpaces,
        openMaintenanceTickets: Number(mntRes.rows[0]?.open_cnt ?? 0),
        urgentMaintenanceTickets: Number(mntRes.rows[0]?.urgent_cnt ?? 0),
        totalExpensesPaise: shopTotal + financeOtherExp,
        topExpenses,
      },
    };
  }

  async sendDigestForOrg(
    orgId: string,
    periodType: 'weekly' | 'monthly' | 'manual',
    periodStart?: string,
    periodEnd?: string,
    actorId?: string,
    explicitIdempotencyKey?: string,
  ): Promise<OwnerDigestLog> {
    const today = getTodayKolkata();
    const end = periodEnd ?? today;
    const start =
      periodStart ?? addDaysYmd(end, periodType === 'monthly' ? -29 : -6);

    const settings = await this.getSettings(orgId);
    const recipients = [...settings.recipientEmails];
    if (recipients.length === 0) {
      const ownerRes = await this.db.tenantQuery<{ email: string }>(
        orgId,
        `SELECT email FROM public.organization_members
         WHERE organization_id = $1 AND role = 'owner' AND status = 'active' AND email IS NOT NULL
         ORDER BY is_primary_owner DESC LIMIT 3;`,
        [orgId],
      );
      for (const r of ownerRes.rows) {
        if (r.email) recipients.push(r.email);
      }
    }

    const { orgName, locale, summary } = await this.computeSummary(
      orgId,
      start,
      end,
    );
    const rendered = renderDigestHtml(orgName, summary, locale, {
      includePosRevenue: settings.includePosRevenue,
      includeMaintenance: settings.includeMaintenance,
      includeExpenses: settings.includeExpenses,
    });

    const idempotencyKey =
      explicitIdempotencyKey ??
      `${periodType}:${start}:${end}:${periodType === 'manual' ? crypto.randomUUID().slice(0, 8) : 'auto'}`;

    const logId = `dig-${crypto.randomUUID().slice(0, 12)}`;
    // Claim the idempotency slot BEFORE dispatch so concurrent runs cannot
    // duplicate-send; the outcome is updated onto this row after sending.
    const claimRes = await this.db.tenantQuery<{ id: string }>(
      orgId,
      `INSERT INTO public.owner_digest_logs (
         id, organization_id, period_type, period_start, period_end,
         recipient_emails, subject, summary_json, status, idempotency_key,
         error_message, triggered_by, sent_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,'failed',$9,'Dispatch in progress.',$10,NULL)
       ON CONFLICT (organization_id, idempotency_key) DO NOTHING
       RETURNING id;`,
      [
        logId,
        orgId,
        periodType,
        start,
        end,
        recipients,
        rendered.subject,
        JSON.stringify(summary),
        idempotencyKey,
        actorId ?? null,
      ],
    );
    if (!claimRes.rows[0]) {
      const existingRes = await this.db.tenantQuery<{
        id: string;
        periodType: 'weekly' | 'monthly' | 'manual';
        periodStart: Date | string;
        periodEnd: Date | string;
        recipientEmails: string[];
        subject: string;
        summaryJson: OwnerDigestSummary;
        status: 'sent' | 'skipped' | 'failed';
        errorMessage: string | null;
        triggeredBy: string | null;
        sentAt: Date | string | null;
        createdAt: Date | string;
      }>(
        orgId,
        `SELECT id, period_type AS "periodType",
                period_start AS "periodStart", period_end AS "periodEnd",
                recipient_emails AS "recipientEmails", subject,
                summary_json AS "summaryJson", status,
                error_message AS "errorMessage", triggered_by AS "triggeredBy",
                sent_at AS "sentAt", created_at AS "createdAt"
         FROM public.owner_digest_logs
         WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`,
        [orgId, idempotencyKey],
      );
      const ex = existingRes.rows[0];
      if (ex) {
        return {
          id: ex.id,
          organizationId: orgId,
          periodType: ex.periodType,
          periodStart: String(ex.periodStart).slice(0, 10),
          periodEnd: String(ex.periodEnd).slice(0, 10),
          recipientEmails: ex.recipientEmails ?? [],
          subject: ex.subject,
          summaryJson: ex.summaryJson ?? {},
          status: ex.status,
          errorMessage: ex.errorMessage,
          triggeredBy: ex.triggeredBy,
          sentAt: ex.sentAt ? String(ex.sentAt) : null,
          createdAt: String(ex.createdAt),
        };
      }
    }

    let status: 'sent' | 'skipped' | 'failed' = 'skipped';
    let errorMessage: string | null = null;
    let sentAt: string | null = null;

    if (recipients.length === 0) {
      status = 'skipped';
      errorMessage = 'No recipient emails configured.';
    } else {
      let anyDelivered = false;
      let anyFailed = false;
      const errors: string[] = [];
      for (const to of recipients) {
        const res = await this.mail.sendTransactional({
          to,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          tags: ['owner_digest', periodType],
        });
        if (res.delivered) {
          anyDelivered = true;
        } else if (!res.skipped) {
          anyFailed = true;
          if (res.error) errors.push(res.error);
        }
      }
      if (anyDelivered) {
        status = 'sent';
        sentAt = new Date().toISOString();
      } else if (anyFailed) {
        status = 'failed';
        errorMessage = errors.join('; ').slice(0, 500) || 'Mail send failed.';
      } else {
        status = 'skipped';
        errorMessage = 'Email provider not configured.';
      }
    }

    await this.db.tenantQuery(
      orgId,
      `UPDATE public.owner_digest_logs
       SET status = $2, error_message = $3, sent_at = $4
       WHERE id = $1;`,
      [logId, status, errorMessage, sentAt],
    );

    if (status === 'sent') {
      await this.db.tenantQuery(
        orgId,
        `UPDATE public.owner_digest_settings
         SET last_sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1;`,
        [orgId],
      );
    }

    await this.audit.record({
      category: 'notification',
      action: 'owner_digest.sent',
      organizationId: orgId,
      actorUserId: actorId ?? null,
      resourceType: 'owner_digest_log',
      resourceId: logId,
      metadata: {
        periodType,
        periodStart: start,
        periodEnd: end,
        status,
        recipientCount: recipients.length,
      },
    });

    return {
      id: logId,
      organizationId: orgId,
      periodType,
      periodStart: start,
      periodEnd: end,
      recipientEmails: recipients,
      subject: rendered.subject,
      summaryJson: summary,
      status,
      errorMessage,
      triggeredBy: actorId ?? null,
      sentAt,
      createdAt: new Date().toISOString(),
    };
  }

  async runScheduledSweep(): Promise<{
    scanned: number;
    sent: number;
    skipped: number;
    failed: number;
  }> {
    const today = getTodayKolkata();
    const res = await this.db.userContextQuery<{
      organization_id: string;
      frequency: OwnerDigestFrequency;
      day_of_week: number;
      day_of_month: number;
    }>(
      { platformAdmin: true },
      `SELECT organization_id, frequency, day_of_week, day_of_month
       FROM public.owner_digest_settings
       WHERE enabled = TRUE;`,
    );

    const nowDate = new Date(`${today}T00:00:00+05:30`);
    const weekday = nowDate.getUTCDay();
    const dayOfMonth = Number(today.slice(8, 10));

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const row of res.rows) {
      try {
        const flagOn = await this.featureFlags.isEnabled(
          row.organization_id,
          'owner_digests',
        );
        if (!flagOn) {
          skipped++;
          continue;
        }
        const dueWeekly =
          row.frequency === 'weekly' && weekday === Number(row.day_of_week);
        const dueMonthly =
          row.frequency === 'monthly' &&
          dayOfMonth === Number(row.day_of_month);
        if (!dueWeekly && !dueMonthly) {
          skipped++;
          continue;
        }

        const key = `${row.frequency}:${today}`;
        const log = await this.sendDigestForOrg(
          row.organization_id,
          row.frequency,
          undefined,
          today,
          'job:owner-digest',
          key,
        );
        if (log.status === 'sent') sent++;
        else if (log.status === 'failed') failed++;
        else skipped++;
      } catch (err: unknown) {
        failed++;
        this.logger.error(
          `Owner digest failed for ${row.organization_id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return { scanned: res.rows.length, sent, skipped, failed };
  }
}
