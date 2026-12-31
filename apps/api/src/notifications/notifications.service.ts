import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import {
  assertEntityScope,
  getAllowedScopeIds,
  isModuleEnabledForUser,
  isOrganizationOwner,
} from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  addDaysYmd,
  getTodayKolkata,
  toYmdString,
} from '../common/date.util.js';
import { executePaginatedQuery } from '../common/pagination.util.js';
import type { AppModuleKey, PaginatedResult } from '../common/types.js';
import { DatabaseService } from '../database/database.service.js';
import { JobRunnerService } from '../jobs/job-runner.service.js';
import { MailService } from '../mail/mail.service.js';
import type {
  ListNotificationLogsQueryDto,
  SendNotificationDto,
  UpdateNotificationSettingsDto,
} from './dto/notifications.dto.js';
import {
  buildWhatsAppUrl,
  renderCreditReminderMessage,
  renderDormFeeReminderMessage,
  renderDormStayEndReminderMessage,
  renderLeaseExpiryMessage,
  renderLodgeCheckoutReminderMessage,
  renderLodgeConfirmationMessage,
  renderRentDueMessage,
  renderRentReceiptMessage,
} from './notification-templates.util.js';
import type {
  NotificationLogEntry,
  NotificationRecipientType,
  NotificationSettings,
  NotificationStatus,
  NotificationSweepResult,
  NotificationTriggerType,
} from './notifications.types.js';

export const NOTIFICATIONS_SWEEP_JOB = 'notifications-sweep';

interface RawSettingsRow {
  organizationId: string;
  emailEnabled: boolean;
  whatsappLinksEnabled: boolean;
  rentDueReminderEnabled: boolean;
  rentDueDaysBefore: number;
  rentOverdueReminderEnabled: boolean;
  rentReceiptEmailEnabled: boolean;
  leaseExpiryAlertEnabled: boolean;
  leaseExpiryDaysBefore: number;
  lodgeConfirmationEnabled: boolean;
  lodgeCheckoutReminderEnabled: boolean;
  lodgeCheckoutDaysBefore: number;
  dormFeeReminderEnabled: boolean;
  dormStayEndReminderEnabled: boolean;
  dormStayEndDaysBefore: number;
  creditReminderEnabled: boolean;
  updatedAt: Date | string | null;
}

interface RawLogRow {
  id: string;
  organizationId: string;
  triggerType: NotificationTriggerType;
  channel: 'email' | 'whatsapp_link';
  recipientType: NotificationRecipientType;
  recipientId: string;
  recipientName: string;
  recipientContact: string | null;
  entityType: string;
  entityId: string;
  subject: string | null;
  messagePreview: string;
  whatsappUrl: string | null;
  status: NotificationStatus;
  idempotencyKey: string;
  errorMessage: string | null;
  triggeredBy: string | null;
  sentAt: Date | string | null;
  createdAt: Date | string;
}

interface ResolvedNotificationPayload {
  recipientType: NotificationRecipientType;
  recipientId: string;
  recipientName: string;
  recipientEmail: string | null;
  recipientPhone: string | null;
  entityType: string;
  entityId: string;
  propertyId?: string | null;
  businessId?: string | null;
  subject: string;
  text: string;
  whatsappUrl: string | null;
}

const LOG_COLUMNS = `
  id,
  organization_id AS "organizationId",
  trigger_type AS "triggerType",
  channel,
  recipient_type AS "recipientType",
  recipient_id AS "recipientId",
  recipient_name AS "recipientName",
  recipient_contact AS "recipientContact",
  entity_type AS "entityType",
  entity_id AS "entityId",
  subject,
  message_preview AS "messagePreview",
  whatsapp_url AS "whatsappUrl",
  status,
  idempotency_key AS "idempotencyKey",
  error_message AS "errorMessage",
  triggered_by AS "triggeredBy",
  sent_at AS "sentAt",
  created_at AS "createdAt"`;

const LODGE_ROOM_SCOPE_JOIN = `
  LEFT JOIN public.spaces sp ON sp.id = rm.space_id
  LEFT JOIN public.floors f ON f.id = sp.floor_id
  LEFT JOIN public.buildings bld ON bld.id = f.building_id
  LEFT JOIN public.properties p ON p.id = bld.property_id`;

const PROPERTY_ID_SUBQUERY = (alias: string, leaseIdCol: string) => `
  (
    SELECT b.property_id
    FROM public.lease_spaces ls
    JOIN public.spaces sp ON sp.id = ls.space_id
    JOIN public.floors f ON f.id = sp.floor_id
    JOIN public.buildings b ON b.id = f.building_id
    WHERE ls.organization_id = ${alias}.organization_id
      AND ls.lease_id = ${alias}.${leaseIdCol}
    LIMIT 1
  )`;

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function defaultSettings(organizationId: string): NotificationSettings {
  return {
    organizationId,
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
    lodgeCheckoutDaysBefore: 1,
    dormFeeReminderEnabled: true,
    dormStayEndReminderEnabled: true,
    dormStayEndDaysBefore: 3,
    creditReminderEnabled: true,
    updatedAt: null,
  };
}

function mapSettings(row: RawSettingsRow): NotificationSettings {
  return {
    organizationId: row.organizationId,
    emailEnabled: Boolean(row.emailEnabled),
    whatsappLinksEnabled: Boolean(row.whatsappLinksEnabled),
    rentDueReminderEnabled: Boolean(row.rentDueReminderEnabled),
    rentDueDaysBefore: Number(row.rentDueDaysBefore ?? 3),
    rentOverdueReminderEnabled: Boolean(row.rentOverdueReminderEnabled),
    rentReceiptEmailEnabled: Boolean(row.rentReceiptEmailEnabled),
    leaseExpiryAlertEnabled: Boolean(row.leaseExpiryAlertEnabled),
    leaseExpiryDaysBefore: Number(row.leaseExpiryDaysBefore ?? 30),
    lodgeConfirmationEnabled: Boolean(row.lodgeConfirmationEnabled),
    lodgeCheckoutReminderEnabled: row.lodgeCheckoutReminderEnabled !== false,
    lodgeCheckoutDaysBefore: Number(row.lodgeCheckoutDaysBefore ?? 1),
    dormFeeReminderEnabled: Boolean(row.dormFeeReminderEnabled),
    dormStayEndReminderEnabled: row.dormStayEndReminderEnabled !== false,
    dormStayEndDaysBefore: Number(row.dormStayEndDaysBefore ?? 3),
    creditReminderEnabled: Boolean(row.creditReminderEnabled),
    updatedAt: toIso(row.updatedAt),
  };
}

function mapLog(row: RawLogRow): NotificationLogEntry {
  return {
    ...row,
    sentAt: toIso(row.sentAt),
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function daysBetweenYmd(earlierYmd: string, laterYmd: string): number {
  const a = new Date(`${earlierYmd.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterYmd.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export function moduleForTrigger(
  triggerType: NotificationTriggerType,
): AppModuleKey {
  switch (triggerType) {
    case 'rent_due':
    case 'rent_overdue':
    case 'rent_receipt':
    case 'lease_expiry':
      return 'tenancy';
    case 'lodge_confirmation':
    case 'lodge_checkout_reminder':
      return 'lodge';
    case 'dorm_fee_due':
    case 'dorm_stay_end_reminder':
      return 'dormitory';
    case 'credit_reminder':
      return 'pos';
  }
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);
  private sweepJobRegistered = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly jobRunner: JobRunnerService,
  ) {}

  onModuleInit(): void {
    if (this.sweepJobRegistered) return;
    this.jobRunner.registerJob(NOTIFICATIONS_SWEEP_JOB, () =>
      this.runScheduledSweep(),
    );
    this.sweepJobRegistered = true;
  }

  async getSettings(orgId: string): Promise<NotificationSettings> {
    const res = await this.db.tenantQuery<RawSettingsRow>(
      orgId,
      `SELECT
         organization_id AS "organizationId",
         email_enabled AS "emailEnabled",
         whatsapp_links_enabled AS "whatsappLinksEnabled",
         rent_due_reminder_enabled AS "rentDueReminderEnabled",
         rent_due_days_before AS "rentDueDaysBefore",
         rent_overdue_reminder_enabled AS "rentOverdueReminderEnabled",
         rent_receipt_email_enabled AS "rentReceiptEmailEnabled",
         lease_expiry_alert_enabled AS "leaseExpiryAlertEnabled",
         lease_expiry_days_before AS "leaseExpiryDaysBefore",
         lodge_confirmation_enabled AS "lodgeConfirmationEnabled",
         lodge_checkout_reminder_enabled AS "lodgeCheckoutReminderEnabled",
         lodge_checkout_days_before AS "lodgeCheckoutDaysBefore",
         dorm_fee_reminder_enabled AS "dormFeeReminderEnabled",
         dorm_stay_end_reminder_enabled AS "dormStayEndReminderEnabled",
         dorm_stay_end_days_before AS "dormStayEndDaysBefore",
         credit_reminder_enabled AS "creditReminderEnabled",
         updated_at AS "updatedAt"
       FROM public.notification_settings
       WHERE organization_id = $1
       LIMIT 1;`,
      [orgId],
    );
    return res.rows[0] ? mapSettings(res.rows[0]) : defaultSettings(orgId);
  }

  async updateSettings(
    orgId: string,
    dto: UpdateNotificationSettingsDto,
    user?: AuthenticatedUser,
  ): Promise<NotificationSettings> {
    const current = await this.getSettings(orgId);
    const next: NotificationSettings = {
      organizationId: orgId,
      emailEnabled: dto.emailEnabled ?? current.emailEnabled,
      whatsappLinksEnabled:
        dto.whatsappLinksEnabled ?? current.whatsappLinksEnabled,
      rentDueReminderEnabled:
        dto.rentDueReminderEnabled ?? current.rentDueReminderEnabled,
      rentDueDaysBefore: dto.rentDueDaysBefore ?? current.rentDueDaysBefore,
      rentOverdueReminderEnabled:
        dto.rentOverdueReminderEnabled ?? current.rentOverdueReminderEnabled,
      rentReceiptEmailEnabled:
        dto.rentReceiptEmailEnabled ?? current.rentReceiptEmailEnabled,
      leaseExpiryAlertEnabled:
        dto.leaseExpiryAlertEnabled ?? current.leaseExpiryAlertEnabled,
      leaseExpiryDaysBefore:
        dto.leaseExpiryDaysBefore ?? current.leaseExpiryDaysBefore,
      lodgeConfirmationEnabled:
        dto.lodgeConfirmationEnabled ?? current.lodgeConfirmationEnabled,
      lodgeCheckoutReminderEnabled:
        dto.lodgeCheckoutReminderEnabled ??
        current.lodgeCheckoutReminderEnabled,
      lodgeCheckoutDaysBefore:
        dto.lodgeCheckoutDaysBefore ?? current.lodgeCheckoutDaysBefore,
      dormFeeReminderEnabled:
        dto.dormFeeReminderEnabled ?? current.dormFeeReminderEnabled,
      dormStayEndReminderEnabled:
        dto.dormStayEndReminderEnabled ?? current.dormStayEndReminderEnabled,
      dormStayEndDaysBefore:
        dto.dormStayEndDaysBefore ?? current.dormStayEndDaysBefore,
      creditReminderEnabled:
        dto.creditReminderEnabled ?? current.creditReminderEnabled,
      updatedAt: current.updatedAt,
    };

    const updated = await this.db.tenantTransaction(orgId, async (client) => {
      const res = await client.query<RawSettingsRow>(
        `INSERT INTO public.notification_settings (
           organization_id,
           email_enabled,
           whatsapp_links_enabled,
           rent_due_reminder_enabled,
           rent_due_days_before,
           rent_overdue_reminder_enabled,
           rent_receipt_email_enabled,
           lease_expiry_alert_enabled,
           lease_expiry_days_before,
           lodge_confirmation_enabled,
           lodge_checkout_reminder_enabled,
           lodge_checkout_days_before,
           dorm_fee_reminder_enabled,
           dorm_stay_end_reminder_enabled,
           dorm_stay_end_days_before,
           credit_reminder_enabled,
           updated_by,
           updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, CURRENT_TIMESTAMP)
         ON CONFLICT (organization_id) DO UPDATE SET
           email_enabled = EXCLUDED.email_enabled,
           whatsapp_links_enabled = EXCLUDED.whatsapp_links_enabled,
           rent_due_reminder_enabled = EXCLUDED.rent_due_reminder_enabled,
           rent_due_days_before = EXCLUDED.rent_due_days_before,
           rent_overdue_reminder_enabled = EXCLUDED.rent_overdue_reminder_enabled,
           rent_receipt_email_enabled = EXCLUDED.rent_receipt_email_enabled,
           lease_expiry_alert_enabled = EXCLUDED.lease_expiry_alert_enabled,
           lease_expiry_days_before = EXCLUDED.lease_expiry_days_before,
           lodge_confirmation_enabled = EXCLUDED.lodge_confirmation_enabled,
           lodge_checkout_reminder_enabled = EXCLUDED.lodge_checkout_reminder_enabled,
           lodge_checkout_days_before = EXCLUDED.lodge_checkout_days_before,
           dorm_fee_reminder_enabled = EXCLUDED.dorm_fee_reminder_enabled,
           dorm_stay_end_reminder_enabled = EXCLUDED.dorm_stay_end_reminder_enabled,
           dorm_stay_end_days_before = EXCLUDED.dorm_stay_end_days_before,
           credit_reminder_enabled = EXCLUDED.credit_reminder_enabled,
           updated_by = EXCLUDED.updated_by,
           updated_at = CURRENT_TIMESTAMP
         RETURNING
           organization_id AS "organizationId",
           email_enabled AS "emailEnabled",
           whatsapp_links_enabled AS "whatsappLinksEnabled",
           rent_due_reminder_enabled AS "rentDueReminderEnabled",
           rent_due_days_before AS "rentDueDaysBefore",
           rent_overdue_reminder_enabled AS "rentOverdueReminderEnabled",
           rent_receipt_email_enabled AS "rentReceiptEmailEnabled",
           lease_expiry_alert_enabled AS "leaseExpiryAlertEnabled",
           lease_expiry_days_before AS "leaseExpiryDaysBefore",
           lodge_confirmation_enabled AS "lodgeConfirmationEnabled",
           lodge_checkout_reminder_enabled AS "lodgeCheckoutReminderEnabled",
           lodge_checkout_days_before AS "lodgeCheckoutDaysBefore",
           dorm_fee_reminder_enabled AS "dormFeeReminderEnabled",
           dorm_stay_end_reminder_enabled AS "dormStayEndReminderEnabled",
           dorm_stay_end_days_before AS "dormStayEndDaysBefore",
           credit_reminder_enabled AS "creditReminderEnabled",
           updated_at AS "updatedAt";`,
        [
          orgId,
          next.emailEnabled,
          next.whatsappLinksEnabled,
          next.rentDueReminderEnabled,
          next.rentDueDaysBefore,
          next.rentOverdueReminderEnabled,
          next.rentReceiptEmailEnabled,
          next.leaseExpiryAlertEnabled,
          next.leaseExpiryDaysBefore,
          next.lodgeConfirmationEnabled,
          next.lodgeCheckoutReminderEnabled,
          next.lodgeCheckoutDaysBefore,
          next.dormFeeReminderEnabled,
          next.dormStayEndReminderEnabled,
          next.dormStayEndDaysBefore,
          next.creditReminderEnabled,
          user?.userId ?? null,
        ],
      );

      await this.audit.record({
        client,
        category: 'notification',
        action: 'notification.settings_updated',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'notification_settings',
        resourceId: orgId,
        metadata: {
          emailEnabled: next.emailEnabled,
          whatsappLinksEnabled: next.whatsappLinksEnabled,
          rentDueDaysBefore: next.rentDueDaysBefore,
          leaseExpiryDaysBefore: next.leaseExpiryDaysBefore,
        },
      });

      return mapSettings(res.rows[0]!);
    });

    return updated;
  }

  async listLogs(
    orgId: string,
    query: ListNotificationLogsQueryDto,
  ): Promise<PaginatedResult<NotificationLogEntry>> {
    const params: unknown[] = [orgId];
    const clauses: string[] = ['organization_id = $1'];

    if (query.triggerType) {
      params.push(query.triggerType);
      clauses.push(`trigger_type = $${params.length}`);
    }
    if (query.channel) {
      params.push(query.channel);
      clauses.push(`channel = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      clauses.push(`status = $${params.length}`);
    }
    if (query.search) {
      params.push(`${query.search}%`);
      const p = `$${params.length}`;
      clauses.push(
        `(recipient_name ILIKE ${p} OR COALESCE(recipient_contact, '') ILIKE ${p} OR COALESCE(subject, '') ILIKE ${p} OR entity_id ILIKE ${p})`,
      );
    }

    const whereSql = clauses.join(' AND ');
    return executePaginatedQuery<RawLogRow, NotificationLogEntry>({
      db: this.db,
      orgId,
      page: query.page ?? 1,
      limit: query.limit ?? 25,
      params,
      countSql: `SELECT COUNT(*)::int AS total FROM public.notification_logs WHERE ${whereSql};`,
      buildItemsSql: (limitParam, offsetParam) => `
        SELECT ${LOG_COLUMNS}
        FROM public.notification_logs
        WHERE ${whereSql}
        ORDER BY created_at DESC, id DESC
        LIMIT ${limitParam} OFFSET ${offsetParam};`,
      mapRow: mapLog,
    });
  }

  private isTriggerEnabled(
    settings: NotificationSettings,
    triggerType: NotificationTriggerType,
  ): boolean {
    switch (triggerType) {
      case 'rent_due':
        return settings.rentDueReminderEnabled;
      case 'rent_overdue':
        return settings.rentOverdueReminderEnabled;
      case 'rent_receipt':
        return settings.rentReceiptEmailEnabled;
      case 'lease_expiry':
        return settings.leaseExpiryAlertEnabled;
      case 'lodge_confirmation':
        return settings.lodgeConfirmationEnabled;
      case 'lodge_checkout_reminder':
        return settings.lodgeCheckoutReminderEnabled;
      case 'dorm_fee_due':
        return settings.dormFeeReminderEnabled;
      case 'dorm_stay_end_reminder':
        return settings.dormStayEndReminderEnabled;
      case 'credit_reminder':
        return settings.creditReminderEnabled;
    }
  }

  private async resolveEntityMetadata(
    orgId: string,
    triggerType: NotificationTriggerType,
    entityId: string,
  ): Promise<{
    propertyId: string | null;
    businessId: string | null;
    found: boolean;
  }> {
    if (
      triggerType === 'rent_due' ||
      triggerType === 'rent_overdue' ||
      triggerType === 'rent_receipt'
    ) {
      const table =
        triggerType === 'rent_receipt'
          ? 'public.rent_payments'
          : 'public.rent_charges';
      const res = await this.db.tenantQuery<{ propertyId: string | null }>(
        orgId,
        `SELECT (
           SELECT b.property_id
           FROM public.lease_spaces ls
           JOIN public.spaces sp ON sp.id = ls.space_id
           JOIN public.floors f ON f.id = sp.floor_id
           JOIN public.buildings b ON b.id = f.building_id
           WHERE ls.organization_id = row_entity.organization_id
             AND ls.lease_id = row_entity.lease_id
           LIMIT 1
         ) AS "propertyId"
         FROM ${table} row_entity
         WHERE row_entity.organization_id = $1
           AND row_entity.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      if (res.rows.length === 0) {
        return { propertyId: null, businessId: null, found: false };
      }
      return {
        propertyId: res.rows[0]?.propertyId ?? null,
        businessId: null,
        found: true,
      };
    }

    if (triggerType === 'lease_expiry') {
      const res = await this.db.tenantQuery<{ propertyId: string | null }>(
        orgId,
        `SELECT (
           SELECT b.property_id
           FROM public.lease_spaces ls
           JOIN public.spaces sp ON sp.id = ls.space_id
           JOIN public.floors f ON f.id = sp.floor_id
           JOIN public.buildings b ON b.id = f.building_id
           WHERE ls.organization_id = $1 AND ls.lease_id = l.id
           LIMIT 1
         ) AS "propertyId"
         FROM public.leases l
         WHERE l.organization_id = $1 AND l.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      if (res.rows.length === 0) {
        return { propertyId: null, businessId: null, found: false };
      }
      return {
        propertyId: res.rows[0]?.propertyId ?? null,
        businessId: null,
        found: true,
      };
    }

    if (
      triggerType === 'lodge_confirmation' ||
      triggerType === 'lodge_checkout_reminder'
    ) {
      const res = await this.db.tenantQuery<{
        propertyId: string | null;
        businessId: string | null;
      }>(
        orgId,
        `SELECT rm.business_id AS "businessId", p.id AS "propertyId"
         FROM public.lodge_reservations r
         JOIN public.lodge_rooms rm ON rm.id = r.room_id
         ${LODGE_ROOM_SCOPE_JOIN}
         WHERE r.organization_id = $1 AND r.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      if (res.rows.length === 0) {
        return { propertyId: null, businessId: null, found: false };
      }
      return {
        propertyId: res.rows[0]?.propertyId ?? null,
        businessId: res.rows[0]?.businessId ?? null,
        found: true,
      };
    }

    if (triggerType === 'dorm_stay_end_reminder') {
      const res = await this.db.tenantQuery<{ propertyId: string | null }>(
        orgId,
        `SELECT p.id AS "propertyId"
         FROM public.dorm_allocations a
         LEFT JOIN public.dorm_beds b ON b.id = a.bed_id
         LEFT JOIN public.dorm_rooms dr ON dr.id = b.dorm_room_id
         LEFT JOIN public.spaces sp ON sp.id = dr.space_id
         LEFT JOIN public.floors f ON f.id = sp.floor_id
         LEFT JOIN public.buildings bld ON bld.id = f.building_id
         LEFT JOIN public.properties p ON p.id = bld.property_id
         WHERE a.organization_id = $1 AND a.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      if (res.rows.length === 0) {
        return { propertyId: null, businessId: null, found: false };
      }
      return {
        propertyId: res.rows[0]?.propertyId ?? null,
        businessId: null,
        found: true,
      };
    }

    if (triggerType === 'dorm_fee_due') {
      const res = await this.db.tenantQuery<{ propertyId: string | null }>(
        orgId,
        `SELECT p.id AS "propertyId"
         FROM public.dorm_fee_charges c
         JOIN public.dorm_allocations a ON a.id = c.allocation_id
         LEFT JOIN public.dorm_beds b ON b.id = a.bed_id
         LEFT JOIN public.dorm_rooms dr ON dr.id = b.dorm_room_id
         LEFT JOIN public.spaces sp ON sp.id = dr.space_id
         LEFT JOIN public.floors f ON f.id = sp.floor_id
         LEFT JOIN public.buildings bld ON bld.id = f.building_id
         LEFT JOIN public.properties p ON p.id = bld.property_id
         WHERE c.organization_id = $1 AND c.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      if (res.rows.length === 0) {
        return { propertyId: null, businessId: null, found: false };
      }
      return {
        propertyId: res.rows[0]?.propertyId ?? null,
        businessId: null,
        found: true,
      };
    }

    // credit_reminder
    const res = await this.db.tenantQuery<{ businessId: string | null }>(
      orgId,
      `SELECT c.business_id AS "businessId"
       FROM public.pos_customers c
       WHERE c.organization_id = $1 AND c.id = $2
       LIMIT 1;`,
      [orgId, entityId],
    );
    if (res.rows.length === 0) {
      return { propertyId: null, businessId: null, found: false };
    }
    return {
      propertyId: null,
      businessId: res.rows[0]?.businessId ?? null,
      found: true,
    };
  }

  private async resolveNotificationPayload(
    orgId: string,
    triggerType: NotificationTriggerType,
    entityId: string,
  ): Promise<ResolvedNotificationPayload> {
    const orgRes = await this.db.tenantQuery<{ name: string }>(
      orgId,
      `SELECT name FROM public.organizations WHERE id = $1 LIMIT 1;`,
      [orgId],
    );
    const orgName = orgRes.rows[0]?.name ?? 'Nexestate';
    const today = getTodayKolkata();

    if (triggerType === 'rent_due' || triggerType === 'rent_overdue') {
      const res = await this.db.tenantQuery<{
        id: string;
        chargeNumber: string;
        dueDate: string;
        netAmountPaise: string | number;
        paidAmountPaise: string | number;
        leaseNumber: string | null;
        tenantId: string;
        tenantName: string;
        tenantEmail: string | null;
        tenantPhone: string | null;
        propertyId: string | null;
      }>(
        orgId,
        `SELECT
           rc.id,
           rc.charge_number AS "chargeNumber",
           rc.due_date AS "dueDate",
           rc.net_amount_paise AS "netAmountPaise",
           rc.paid_amount_paise AS "paidAmountPaise",
           l.lease_number AS "leaseNumber",
           t.id AS "tenantId",
           t.name AS "tenantName",
           t.email AS "tenantEmail",
           t.phone AS "tenantPhone",
             ${PROPERTY_ID_SUBQUERY('rc', 'lease_id')}
          FROM public.rent_charges rc
         JOIN public.tenants t ON t.id = rc.tenant_id
         LEFT JOIN public.leases l ON l.id = rc.lease_id
         WHERE rc.organization_id = $1 AND rc.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(`Rent charge '${entityId}' not found.`);
      }
      const balancePaise = Math.max(
        0,
        Number(row.netAmountPaise) - Number(row.paidAmountPaise),
      );
      const overdueDays = daysBetweenYmd(row.dueDate, today);
      const isOverdue = triggerType === 'rent_overdue' || row.dueDate < today;
      const rendered = renderRentDueMessage({
        orgName,
        tenantName: row.tenantName,
        chargeNumber: row.chargeNumber,
        dueDate: row.dueDate,
        balancePaise,
        leaseNumber: row.leaseNumber,
        isOverdue,
        overdueDays,
      });
      return {
        recipientType: 'tenant',
        recipientId: row.tenantId,
        recipientName: row.tenantName,
        recipientEmail: row.tenantEmail,
        recipientPhone: row.tenantPhone,
        entityType: 'rent_charge',
        entityId: row.id,
        propertyId: row.propertyId,
        subject: rendered.subject,
        text: rendered.text,
        whatsappUrl: buildWhatsAppUrl(row.tenantPhone, rendered.text),
      };
    }

    if (triggerType === 'rent_receipt') {
      const res = await this.db.tenantQuery<{
        id: string;
        receiptNumber: string;
        paymentDate: string;
        amountPaise: string | number;
        paymentMethod: string;
        referenceNumber: string | null;
        tenantId: string;
        tenantName: string;
        tenantEmail: string | null;
        tenantPhone: string | null;
        propertyId: string | null;
      }>(
        orgId,
        `SELECT
           rp.id,
           rp.receipt_number AS "receiptNumber",
           rp.payment_date AS "paymentDate",
           rp.amount_paise AS "amountPaise",
           rp.payment_method AS "paymentMethod",
           rp.reference_number AS "referenceNumber",
           t.id AS "tenantId",
           t.name AS "tenantName",
           t.email AS "tenantEmail",
           t.phone AS "tenantPhone",
             ${PROPERTY_ID_SUBQUERY('rp', 'lease_id')}
          FROM public.rent_payments rp
         JOIN public.tenants t ON t.id = rp.tenant_id
         WHERE rp.organization_id = $1 AND rp.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(`Rent payment '${entityId}' not found.`);
      }
      const rendered = renderRentReceiptMessage({
        orgName,
        tenantName: row.tenantName,
        receiptNumber: row.receiptNumber,
        paymentDate: row.paymentDate,
        amountPaise: Number(row.amountPaise),
        paymentMethod: row.paymentMethod,
        referenceNumber: row.referenceNumber,
      });
      return {
        recipientType: 'tenant',
        recipientId: row.tenantId,
        recipientName: row.tenantName,
        recipientEmail: row.tenantEmail,
        recipientPhone: row.tenantPhone,
        entityType: 'rent_payment',
        entityId: row.id,
        propertyId: row.propertyId,
        subject: rendered.subject,
        text: rendered.text,
        whatsappUrl: buildWhatsAppUrl(row.tenantPhone, rendered.text),
      };
    }

    if (triggerType === 'lease_expiry') {
      const res = await this.db.tenantQuery<{
        id: string;
        leaseNumber: string;
        endDate: string | null;
        tenantId: string;
        tenantName: string;
        tenantEmail: string | null;
        tenantPhone: string | null;
        propertyId: string | null;
        spaceSummary: string | null;
      }>(
        orgId,
        `SELECT
           l.id,
           l.lease_number AS "leaseNumber",
           l.end_date AS "endDate",
           t.id AS "tenantId",
           t.name AS "tenantName",
           t.email AS "tenantEmail",
           t.phone AS "tenantPhone",
           ${PROPERTY_ID_SUBQUERY('l', 'id')},
            (
             SELECT STRING_AGG(sp.identifier, ', ' ORDER BY sp.identifier)
             FROM public.lease_spaces ls
             JOIN public.spaces sp ON sp.id = ls.space_id
             WHERE ls.organization_id = l.organization_id
               AND ls.lease_id = l.id
           ) AS "spaceSummary"
         FROM public.leases l
         JOIN public.tenants t ON t.id = l.tenant_id
         WHERE l.organization_id = $1 AND l.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(`Lease '${entityId}' not found.`);
      }
      if (!row.endDate) {
        throw new BadRequestException(
          'This lease does not have a fixed end date.',
        );
      }
      const rendered = renderLeaseExpiryMessage({
        orgName,
        tenantName: row.tenantName,
        leaseNumber: row.leaseNumber,
        endDate: row.endDate,
        spaceSummary: row.spaceSummary,
      });
      return {
        recipientType: 'tenant',
        recipientId: row.tenantId,
        recipientName: row.tenantName,
        recipientEmail: row.tenantEmail,
        recipientPhone: row.tenantPhone,
        entityType: 'lease',
        entityId: row.id,
        propertyId: row.propertyId,
        subject: rendered.subject,
        text: rendered.text,
        whatsappUrl: buildWhatsAppUrl(row.tenantPhone, rendered.text),
      };
    }

    if (triggerType === 'lodge_checkout_reminder') {
      const res = await this.db.tenantQuery<{
        id: string;
        reservationNumber: string;
        checkOutDate: string;
        roomNumber: string;
        businessId: string | null;
        guestId: string;
        guestName: string;
        guestEmail: string | null;
        guestPhone: string | null;
        propertyId: string | null;
      }>(
        orgId,
        `SELECT
           r.id,
           r.reservation_number AS "reservationNumber",
           r.check_out_date AS "checkOutDate",
           COALESCE(sp.identifier, rm.room_number, rm.room_name, rm.id) AS "roomNumber",
           rm.business_id AS "businessId",
           p.id AS "propertyId",
           g.id AS "guestId",
           g.name AS "guestName",
           g.email AS "guestEmail",
           g.phone AS "guestPhone"
         FROM public.lodge_reservations r
         JOIN public.lodge_rooms rm ON rm.id = r.room_id
         ${LODGE_ROOM_SCOPE_JOIN}
         JOIN public.lodge_guests g ON g.id = r.guest_id
         WHERE r.organization_id = $1 AND r.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(
          `Lodge reservation '${entityId}' not found.`,
        );
      }
      const endDate = toYmdString(row.checkOutDate) ?? today;
      const isOverdue = endDate < today;
      const rendered = renderLodgeCheckoutReminderMessage({
        orgName,
        guestName: row.guestName,
        reservationNumber: row.reservationNumber,
        roomLabel: row.roomNumber,
        checkOutDate: endDate,
        isOverdue,
        overdueDays: isOverdue ? daysBetweenYmd(endDate, today) : undefined,
      });
      return {
        recipientType: 'lodge_guest',
        recipientId: row.guestId,
        recipientName: row.guestName,
        recipientEmail: row.guestEmail,
        recipientPhone: row.guestPhone,
        entityType: 'lodge_reservation',
        entityId: row.id,
        propertyId: row.propertyId,
        businessId: row.businessId,
        subject: rendered.subject,
        text: rendered.text,
        whatsappUrl: buildWhatsAppUrl(row.guestPhone, rendered.text),
      };
    }

    if (triggerType === 'lodge_confirmation') {
      const res = await this.db.tenantQuery<{
        id: string;
        reservationNumber: string;
        checkInDate: string;
        checkOutDate: string;
        nightlyRatePaise: string | number;
        status: string;
        roomNumber: string;
        businessId: string | null;
        guestId: string;
        guestName: string;
        guestEmail: string | null;
        guestPhone: string | null;
        propertyId: string | null;
      }>(
        orgId,
        `SELECT
           r.id,
           r.reservation_number AS "reservationNumber",
           r.check_in_date AS "checkInDate",
           r.check_out_date AS "checkOutDate",
           r.nightly_rate_paise AS "nightlyRatePaise",
           r.status,
           COALESCE(sp.identifier, rm.room_number, rm.room_name, rm.id) AS "roomNumber",
           rm.business_id AS "businessId",
           p.id AS "propertyId",
           g.id AS "guestId",
           g.name AS "guestName",
           g.email AS "guestEmail",
           g.phone AS "guestPhone"
         FROM public.lodge_reservations r
         JOIN public.lodge_rooms rm ON rm.id = r.room_id
         ${LODGE_ROOM_SCOPE_JOIN}
         JOIN public.lodge_guests g ON g.id = r.guest_id
         WHERE r.organization_id = $1 AND r.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(
          `Lodge reservation '${entityId}' not found.`,
        );
      }
      const rendered = renderLodgeConfirmationMessage({
        orgName,
        guestName: row.guestName,
        reservationNumber: row.reservationNumber,
        roomLabel: row.roomNumber,
        checkInDate: row.checkInDate,
        checkOutDate: row.checkOutDate,
        nightlyRatePaise: Number(row.nightlyRatePaise),
        status: row.status,
      });
      return {
        recipientType: 'lodge_guest',
        recipientId: row.guestId,
        recipientName: row.guestName,
        recipientEmail: row.guestEmail,
        recipientPhone: row.guestPhone,
        entityType: 'lodge_reservation',
        entityId: row.id,
        propertyId: row.propertyId,
        businessId: row.businessId,
        subject: rendered.subject,
        text: rendered.text,
        whatsappUrl: buildWhatsAppUrl(row.guestPhone, rendered.text),
      };
    }

    if (triggerType === 'dorm_stay_end_reminder') {
      const res = await this.db.tenantQuery<{
        id: string;
        allocationNumber: string;
        endDate: string;
        bedCode: string | null;
        propertyId: string | null;
        residentId: string;
        residentName: string;
        residentEmail: string | null;
        residentPhone: string | null;
      }>(
        orgId,
        `SELECT
           a.id,
           a.allocation_number AS "allocationNumber",
           a.end_date AS "endDate",
           COALESCE(b.bed_identifier, sp.identifier, b.id) AS "bedCode",
           p.id AS "propertyId",
           r.id AS "residentId",
           r.name AS "residentName",
           r.email AS "residentEmail",
           r.phone AS "residentPhone"
         FROM public.dorm_allocations a
         JOIN public.dorm_residents r ON r.id = a.resident_id
         LEFT JOIN public.dorm_beds b ON b.id = a.bed_id
         LEFT JOIN public.dorm_rooms dr ON dr.id = b.dorm_room_id
         LEFT JOIN public.spaces sp ON sp.id = dr.space_id
         LEFT JOIN public.floors f ON f.id = sp.floor_id
         LEFT JOIN public.buildings bld ON bld.id = f.building_id
         LEFT JOIN public.properties p ON p.id = bld.property_id
         WHERE a.organization_id = $1 AND a.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(
          `Dormitory allocation '${entityId}' not found.`,
        );
      }
      if (!row.endDate) {
        throw new BadRequestException(
          'This allocation is open-ended and has no stay end date.',
        );
      }
      const endDate = toYmdString(row.endDate) ?? today;
      const isOverdue = endDate < today;
      const rendered = renderDormStayEndReminderMessage({
        orgName,
        residentName: row.residentName,
        allocationNumber: row.allocationNumber,
        bedLabel: row.bedCode,
        endDate,
        isOverdue,
        overdueDays: isOverdue ? daysBetweenYmd(endDate, today) : undefined,
      });
      return {
        recipientType: 'dorm_resident',
        recipientId: row.residentId,
        recipientName: row.residentName,
        recipientEmail: row.residentEmail,
        recipientPhone: row.residentPhone,
        entityType: 'dorm_allocation',
        entityId: row.id,
        propertyId: row.propertyId,
        subject: rendered.subject,
        text: rendered.text,
        whatsappUrl: buildWhatsAppUrl(row.residentPhone, rendered.text),
      };
    }

    if (triggerType === 'dorm_fee_due') {
      const res = await this.db.tenantQuery<{
        id: string;
        chargeNumber: string;
        dueDate: string;
        netAmountPaise: string | number;
        paidAmountPaise: string | number;
        bedCode: string | null;
        propertyId: string | null;
        residentId: string;
        residentName: string;
        residentEmail: string | null;
        residentPhone: string | null;
      }>(
        orgId,
        `SELECT
           c.id,
           c.charge_number AS "chargeNumber",
           c.due_date AS "dueDate",
           c.net_amount_paise AS "netAmountPaise",
           c.paid_amount_paise AS "paidAmountPaise",
           COALESCE(b.bed_identifier, sp.identifier, b.id) AS "bedCode",
           p.id AS "propertyId",
           r.id AS "residentId",
           r.name AS "residentName",
           r.email AS "residentEmail",
           r.phone AS "residentPhone"
         FROM public.dorm_fee_charges c
         JOIN public.dorm_residents r ON r.id = c.resident_id
         JOIN public.dorm_allocations a ON a.id = c.allocation_id
         LEFT JOIN public.dorm_beds b ON b.id = a.bed_id
         LEFT JOIN public.dorm_rooms dr ON dr.id = b.dorm_room_id
         LEFT JOIN public.spaces sp ON sp.id = dr.space_id
         LEFT JOIN public.floors f ON f.id = sp.floor_id
         LEFT JOIN public.buildings bld ON bld.id = f.building_id
         LEFT JOIN public.properties p ON p.id = bld.property_id
         WHERE c.organization_id = $1 AND c.id = $2
         LIMIT 1;`,
        [orgId, entityId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundException(
          `Dormitory charge '${entityId}' not found.`,
        );
      }
      const balancePaise = Math.max(
        0,
        Number(row.netAmountPaise) - Number(row.paidAmountPaise),
      );
      const rendered = renderDormFeeReminderMessage({
        orgName,
        residentName: row.residentName,
        chargeNumber: row.chargeNumber,
        dueDate: row.dueDate,
        balancePaise,
        bedLabel: row.bedCode,
      });
      return {
        recipientType: 'dorm_resident',
        recipientId: row.residentId,
        recipientName: row.residentName,
        recipientEmail: row.residentEmail,
        recipientPhone: row.residentPhone,
        entityType: 'dorm_fee_charge',
        entityId: row.id,
        propertyId: row.propertyId,
        subject: rendered.subject,
        text: rendered.text,
        whatsappUrl: buildWhatsAppUrl(row.residentPhone, rendered.text),
      };
    }

    // credit_reminder
    const res = await this.db.tenantQuery<{
      id: string;
      name: string;
      email: string | null;
      phone: string | null;
      outstandingCreditPaise: string | number;
      businessId: string;
      businessName: string;
    }>(
      orgId,
      `SELECT
         c.id,
         c.name,
         c.email,
         c.phone,
         c.outstanding_credit_paise AS "outstandingCreditPaise",
         c.business_id AS "businessId",
         b.name AS "businessName"
       FROM public.pos_customers c
       JOIN public.businesses b ON b.id = c.business_id
       WHERE c.organization_id = $1 AND c.id = $2
       LIMIT 1;`,
      [orgId, entityId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`POS customer '${entityId}' not found.`);
    }
    const rendered = renderCreditReminderMessage({
      orgName,
      businessName: row.businessName,
      customerName: row.name,
      outstandingCreditPaise: Number(row.outstandingCreditPaise),
    });
    return {
      recipientType: 'pos_customer',
      recipientId: row.id,
      recipientName: row.name,
      recipientEmail: row.email,
      recipientPhone: row.phone,
      entityType: 'pos_customer',
      entityId: row.id,
      businessId: row.businessId,
      subject: rendered.subject,
      text: rendered.text,
      whatsappUrl: buildWhatsAppUrl(row.phone, rendered.text),
    };
  }

  private async insertNotificationLog(
    orgId: string,
    triggerType: NotificationTriggerType,
    channel: 'email' | 'whatsapp_link',
    recipientType: NotificationRecipientType,
    recipientId: string,
    recipientName: string,
    recipientContact: string | null,
    entityType: string,
    entityId: string,
    subject: string,
    messagePreview: string,
    whatsappUrl: string | null,
    status: NotificationStatus,
    idempotencyKey: string,
    triggeredBy: string,
    opts?: {
      errorMessage?: string | null;
      sentAt?: Date | null;
      onConflict?: boolean;
      returningColumns?: string;
    },
  ): Promise<{ rows: RawLogRow[] }> {
    const cols = [
      'id',
      'organization_id',
      'trigger_type',
      'channel',
      'recipient_type',
      'recipient_id',
      'recipient_name',
      'recipient_contact',
      'entity_type',
      'entity_id',
      'subject',
      'message_preview',
    ];
    const vals: unknown[] = [
      `ntf-${randomUUID().slice(0, 12)}`,
      orgId,
      triggerType,
      channel,
      recipientType,
      recipientId,
      recipientName,
      recipientContact,
      entityType,
      entityId,
      subject,
      messagePreview,
    ];

    if (whatsappUrl !== null) {
      cols.push('whatsapp_url');
      vals.push(whatsappUrl);
    }
    if (opts?.errorMessage !== undefined) {
      cols.push('error_message');
      vals.push(opts.errorMessage);
    }
    cols.push('status', 'idempotency_key', 'triggered_by', 'sent_at');
    vals.push(status, idempotencyKey, triggeredBy, opts?.sentAt ?? null);

    const sql = `
      INSERT INTO public.notification_logs (
        ${cols.join(',\n          ')}
      )
      VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')})
      ${opts?.onConflict ? 'ON CONFLICT (organization_id, idempotency_key) DO NOTHING' : ''}
      RETURNING ${opts?.returningColumns ?? LOG_COLUMNS};
    `;

    const res = await this.db.tenantQuery<RawLogRow>(orgId, sql, vals);
    return res;
  }

  async sendManualNotification(
    orgId: string,
    dto: SendNotificationDto,
    user?: AuthenticatedUser,
  ): Promise<{
    log: NotificationLogEntry;
    whatsappUrl?: string | null;
    delivered?: boolean;
    skipped?: boolean;
    error?: string;
  }> {
    const requiredModule = moduleForTrigger(dto.triggerType);
    if (user && !isOrganizationOwner(user)) {
      if (!isModuleEnabledForUser(user, requiredModule)) {
        throw new ForbiddenException(
          `Module '${requiredModule}' is not enabled for this workspace.`,
        );
      }
    }

    const settings = await this.getSettings(orgId);
    if (dto.channel === 'email' && !settings.emailEnabled) {
      throw new ConflictException(
        'Email notifications are disabled in workspace notification settings.',
      );
    }
    if (dto.channel === 'whatsapp_link' && !settings.whatsappLinksEnabled) {
      throw new ConflictException(
        'WhatsApp share links are disabled in workspace notification settings.',
      );
    }
    if (!this.isTriggerEnabled(settings, dto.triggerType)) {
      throw new ConflictException(
        `Notifications for '${dto.triggerType}' are disabled in workspace notification settings.`,
      );
    }

    const metadata = await this.resolveEntityMetadata(
      orgId,
      dto.triggerType,
      dto.entityId,
    );
    if (!metadata.found) {
      throw new NotFoundException(
        `Notification target '${dto.entityId}' was not found.`,
      );
    }

    if (user && !isOrganizationOwner(user)) {
      const hasNoResolvedScope = !metadata.propertyId && !metadata.businessId;
      if (hasNoResolvedScope) {
        const businessScope = getAllowedScopeIds(
          user,
          requiredModule,
          'business',
          'operate',
        );
        const propertyScope = getAllowedScopeIds(
          user,
          requiredModule,
          'property',
          'operate',
        );
        const hasOrgScope = businessScope === 'all' && propertyScope === 'all';
        if (!hasOrgScope) {
          throw new ForbiddenException(
            `You do not have organization-wide '${requiredModule}' access for this notification target.`,
          );
        }
      } else {
        assertEntityScope(user, requiredModule, 'operate', {
          propertyId: metadata.propertyId ?? undefined,
          businessId: metadata.businessId ?? undefined,
        });
      }
    }

    const payload = await this.resolveNotificationPayload(
      orgId,
      dto.triggerType,
      dto.entityId,
    );

    if (dto.channel === 'whatsapp_link') {
      if (!payload.whatsappUrl) {
        throw new BadRequestException(
          `${payload.recipientName} does not have a phone number that can be used for WhatsApp.`,
        );
      }
      const idempotencyKey = `manual:${dto.triggerType}:${dto.channel}:${dto.entityId}:${randomUUID()}`;
      const insertRes = await this.insertNotificationLog(
        orgId,
        dto.triggerType,
        'whatsapp_link',
        payload.recipientType,
        payload.recipientId,
        payload.recipientName,
        payload.recipientPhone,
        payload.entityType,
        payload.entityId,
        payload.subject,
        payload.text.slice(0, 1000),
        payload.whatsappUrl,
        'prepared',
        idempotencyKey,
        user?.userId ?? 'manual',
        { sentAt: new Date() },
      );
      await this.audit.record({
        category: 'notification',
        action: 'notification.whatsapp_prepared',
        organizationId: orgId,
        user: user ?? null,
        resourceType: payload.entityType,
        resourceId: payload.entityId,
        metadata: {
          triggerType: dto.triggerType,
          recipientId: payload.recipientId,
        },
      });
      return {
        log: mapLog(insertRes.rows[0]!),
        whatsappUrl: payload.whatsappUrl,
      };
    }

    if (!payload.recipientEmail) {
      throw new BadRequestException(
        `${payload.recipientName} does not have an email address on file.`,
      );
    }

    const idempotencyKey = `manual:${dto.triggerType}:${dto.channel}:${dto.entityId}:${randomUUID()}`;
    const mailRes = await this.mail.sendTransactional({
      to: payload.recipientEmail,
      subject: payload.subject,
      text: payload.text,
      tags: ['notification', dto.triggerType],
    });

    const status: NotificationStatus = mailRes.delivered
      ? 'sent'
      : mailRes.skipped
        ? 'skipped'
        : 'failed';
    const sentAt = status === 'sent' ? new Date() : null;
    const insertRes = await this.insertNotificationLog(
      orgId,
      dto.triggerType,
      'email',
      payload.recipientType,
      payload.recipientId,
      payload.recipientName,
      payload.recipientEmail,
      payload.entityType,
      payload.entityId,
      payload.subject,
      payload.text.slice(0, 1000),
      null,
      status,
      idempotencyKey,
      user?.userId ?? 'manual',
      { errorMessage: mailRes.error ?? null, sentAt },
    );

    await this.audit.record({
      category: 'notification',
      action:
        status === 'sent' ? 'notification.sent' : `notification.${status}`,
      organizationId: orgId,
      user: user ?? null,
      resourceType: payload.entityType,
      resourceId: payload.entityId,
      metadata: {
        triggerType: dto.triggerType,
        channel: 'email',
        recipientId: payload.recipientId,
        status,
      },
    });

    return {
      log: mapLog(insertRes.rows[0]!),
      delivered: mailRes.delivered,
      skipped: mailRes.skipped,
      error: mailRes.error,
    };
  }

  private async dispatchScheduledEmail(input: {
    orgId: string;
    triggerType: NotificationTriggerType;
    recipientType: NotificationRecipientType;
    recipientId: string;
    recipientName: string;
    recipientEmail: string | null;
    entityType: string;
    entityId: string;
    subject: string;
    text: string;
    idempotencyKey: string;
  }): Promise<'sent' | 'skipped' | 'failed'> {
    if (!input.recipientEmail) {
      return 'skipped';
    }

    let logId: string | null = null;
    const claimRes = await this.insertNotificationLog(
      input.orgId,
      input.triggerType,
      'email',
      input.recipientType,
      input.recipientId,
      input.recipientName,
      input.recipientEmail,
      input.entityType,
      input.entityId,
      input.subject,
      input.text.slice(0, 1000),
      null,
      'pending',
      input.idempotencyKey,
      'scheduler',
      { onConflict: true, returningColumns: 'id' },
    );

    if (claimRes.rows.length > 0) {
      logId = claimRes.rows[0]!.id;
    } else {
      const existing = await this.db.tenantQuery<{
        id: string;
        status: NotificationStatus;
        createdAt: Date | string;
      }>(
        input.orgId,
        `SELECT id, status, created_at AS "createdAt"
         FROM public.notification_logs
         WHERE organization_id = $1 AND idempotency_key = $2
         LIMIT 1;`,
        [input.orgId, input.idempotencyKey],
      );
      const row = existing.rows[0];
      if (!row) {
        return 'skipped';
      }
      if (
        row.status === 'sent' ||
        row.status === 'skipped' ||
        row.status === 'prepared'
      ) {
        return 'skipped';
      }

      const reclaimed = await this.db.tenantQuery<{ id: string }>(
        input.orgId,
        `UPDATE public.notification_logs
         SET status = 'pending',
             error_message = NULL
         WHERE organization_id = $1
           AND id = $2
           AND (
             status = 'failed'
             OR (status = 'pending' AND created_at < CURRENT_TIMESTAMP - interval '15 minutes')
           )
         RETURNING id;`,
        [input.orgId, row.id],
      );
      logId = reclaimed.rows[0]?.id ?? null;
      if (!logId) {
        return 'skipped';
      }
    }

    const mailRes = await this.mail.sendTransactional({
      to: input.recipientEmail,
      subject: input.subject,
      text: input.text,
      tags: ['notification', 'scheduled', input.triggerType],
    });

    const nextStatus: NotificationStatus = mailRes.delivered
      ? 'sent'
      : mailRes.skipped
        ? 'skipped'
        : 'failed';

    await this.db.tenantQuery(
      input.orgId,
      `UPDATE public.notification_logs
       SET status = $1,
           error_message = $2,
           sent_at = CASE WHEN $1 = 'sent' THEN CURRENT_TIMESTAMP ELSE NULL END
       WHERE organization_id = $3 AND id = $4;`,
      [nextStatus, mailRes.error ?? null, input.orgId, logId],
    );

    return nextStatus === 'sent'
      ? 'sent'
      : nextStatus === 'skipped'
        ? 'skipped'
        : 'failed';
  }

  /**
   * Idempotent daily Asia/Kolkata sweep for rent due, overdue rent, lease
   * expiry, lodge check-ins, and dormitory fee reminders.
   */
  async runScheduledSweep(): Promise<NotificationSweepResult> {
    if (!this.mail.isConfigured()) {
      this.logger.log(
        'Notifications sweep skipped: transactional mail (Brevo) is not configured.',
      );
      return {
        mailConfigured: false,
        organizationsScanned: 0,
        sent: 0,
        skipped: 0,
        failed: 0,
      };
    }

    const today = getTodayKolkata();
    const lockKey = Number.parseInt(today.replace(/-/g, ''), 10) || 20261217;
    const run = await this.db.withSessionAdvisoryLock(lockKey, async () => {
      const orgsRes = await this.db.userContextQuery<{
        id: string;
        name: string;
        enabledModules: unknown;
        emailEnabled: boolean | null;
        rentDueReminderEnabled: boolean | null;
        rentDueDaysBefore: number | null;
        rentOverdueReminderEnabled: boolean | null;
        leaseExpiryAlertEnabled: boolean | null;
        leaseExpiryDaysBefore: number | null;
        lodgeConfirmationEnabled: boolean | null;
        lodgeCheckoutReminderEnabled: boolean | null;
        lodgeCheckoutDaysBefore: number | null;
        dormFeeReminderEnabled: boolean | null;
        dormStayEndReminderEnabled: boolean | null;
        dormStayEndDaysBefore: number | null;
        creditReminderEnabled: boolean | null;
      }>(
        { platformAdmin: true },
        `SELECT
         o.id,
         o.name,
         o.enabled_modules AS "enabledModules",
         ns.email_enabled AS "emailEnabled",
         ns.rent_due_reminder_enabled AS "rentDueReminderEnabled",
         ns.rent_due_days_before AS "rentDueDaysBefore",
         ns.rent_overdue_reminder_enabled AS "rentOverdueReminderEnabled",
         ns.lease_expiry_alert_enabled AS "leaseExpiryAlertEnabled",
         ns.lease_expiry_days_before AS "leaseExpiryDaysBefore",
         ns.lodge_confirmation_enabled AS "lodgeConfirmationEnabled",
         ns.lodge_checkout_reminder_enabled AS "lodgeCheckoutReminderEnabled",
         ns.lodge_checkout_days_before AS "lodgeCheckoutDaysBefore",
         ns.dorm_fee_reminder_enabled AS "dormFeeReminderEnabled",
         ns.dorm_stay_end_reminder_enabled AS "dormStayEndReminderEnabled",
         ns.dorm_stay_end_days_before AS "dormStayEndDaysBefore",
         ns.credit_reminder_enabled AS "creditReminderEnabled"
       FROM public.organizations o
       LEFT JOIN public.notification_settings ns
         ON ns.organization_id = o.id
       WHERE COALESCE(ns.email_enabled, TRUE) = TRUE
       LIMIT 200;`,
      );

      let sent = 0;
      let skipped = 0;
      let failed = 0;

      const bump = (outcome: 'sent' | 'skipped' | 'failed') => {
        if (outcome === 'sent') sent += 1;
        else if (outcome === 'failed') failed += 1;
        else skipped += 1;
      };

      for (const org of orgsRes.rows) {
        const modules = Array.isArray(org.enabledModules)
          ? (org.enabledModules as string[])
          : ['tenancy', 'lodge', 'dormitory'];

        if (modules.includes('tenancy')) {
          if (org.rentDueReminderEnabled !== false) {
            const daysBefore = Math.max(0, Number(org.rentDueDaysBefore ?? 3));
            const horizon = addDaysYmd(today, daysBefore);
            const dueCharges = await this.db.tenantQuery<{
              id: string;
              chargeNumber: string;
              dueDate: string;
              netAmountPaise: string | number;
              paidAmountPaise: string | number;
              leaseNumber: string | null;
              tenantId: string;
              tenantName: string;
              tenantEmail: string | null;
            }>(
              org.id,
              `SELECT
                 rc.id,
                 rc.charge_number AS "chargeNumber",
                 rc.due_date AS "dueDate",
                 rc.net_amount_paise AS "netAmountPaise",
                 rc.paid_amount_paise AS "paidAmountPaise",
                 l.lease_number AS "leaseNumber",
                 t.id AS "tenantId",
                 t.name AS "tenantName",
                 t.email AS "tenantEmail"
               FROM public.rent_charges rc
               JOIN public.tenants t ON t.id = rc.tenant_id
               LEFT JOIN public.leases l ON l.id = rc.lease_id
               WHERE rc.organization_id = $1
                 AND rc.status IN ('pending', 'partially_paid')
                 AND rc.due_date >= $2
                 AND rc.due_date <= $3
                 AND t.email IS NOT NULL;`,
              [org.id, today, horizon],
            );

            for (const ch of dueCharges.rows) {
              const balancePaise = Math.max(
                0,
                Number(ch.netAmountPaise) - Number(ch.paidAmountPaise),
              );
              if (balancePaise <= 0) continue;
              const rendered = renderRentDueMessage({
                orgName: org.name,
                tenantName: ch.tenantName,
                chargeNumber: ch.chargeNumber,
                dueDate: ch.dueDate,
                balancePaise,
                leaseNumber: ch.leaseNumber,
                isOverdue: false,
              });
              bump(
                await this.dispatchScheduledEmail({
                  orgId: org.id,
                  triggerType: 'rent_due',
                  recipientType: 'tenant',
                  recipientId: ch.tenantId,
                  recipientName: ch.tenantName,
                  recipientEmail: ch.tenantEmail,
                  entityType: 'rent_charge',
                  entityId: ch.id,
                  subject: rendered.subject,
                  text: rendered.text,
                  idempotencyKey: `rent_due:${ch.id}:${ch.dueDate}`,
                }),
              );
            }
          }

          if (org.rentOverdueReminderEnabled !== false) {
            const overdueCharges = await this.db.tenantQuery<{
              id: string;
              chargeNumber: string;
              dueDate: string;
              netAmountPaise: string | number;
              paidAmountPaise: string | number;
              leaseNumber: string | null;
              tenantId: string;
              tenantName: string;
              tenantEmail: string | null;
            }>(
              org.id,
              `SELECT
                 rc.id,
                 rc.charge_number AS "chargeNumber",
                 rc.due_date AS "dueDate",
                 rc.net_amount_paise AS "netAmountPaise",
                 rc.paid_amount_paise AS "paidAmountPaise",
                 l.lease_number AS "leaseNumber",
                 t.id AS "tenantId",
                 t.name AS "tenantName",
                 t.email AS "tenantEmail"
               FROM public.rent_charges rc
               JOIN public.tenants t ON t.id = rc.tenant_id
               LEFT JOIN public.leases l ON l.id = rc.lease_id
                WHERE rc.organization_id = $1
                  AND rc.status IN ('pending', 'partially_paid')
                  AND rc.due_date < $2
                  AND rc.due_date >= $3
                  AND t.email IS NOT NULL;`,
              [org.id, today, addDaysYmd(today, -90)],
            );

            for (const ch of overdueCharges.rows) {
              const balancePaise = Math.max(
                0,
                Number(ch.netAmountPaise) - Number(ch.paidAmountPaise),
              );
              if (balancePaise <= 0) continue;
              const overdueDays = daysBetweenYmd(ch.dueDate, today);
              const weekBucket = Math.floor(Math.max(0, overdueDays - 1) / 7);
              const rendered = renderRentDueMessage({
                orgName: org.name,
                tenantName: ch.tenantName,
                chargeNumber: ch.chargeNumber,
                dueDate: ch.dueDate,
                balancePaise,
                leaseNumber: ch.leaseNumber,
                isOverdue: true,
                overdueDays,
              });
              bump(
                await this.dispatchScheduledEmail({
                  orgId: org.id,
                  triggerType: 'rent_overdue',
                  recipientType: 'tenant',
                  recipientId: ch.tenantId,
                  recipientName: ch.tenantName,
                  recipientEmail: ch.tenantEmail,
                  entityType: 'rent_charge',
                  entityId: ch.id,
                  subject: rendered.subject,
                  text: rendered.text,
                  idempotencyKey: `rent_overdue:${ch.id}:w${weekBucket}`,
                }),
              );
            }
          }

          if (org.leaseExpiryAlertEnabled !== false) {
            const leadDays = Math.max(
              1,
              Number(org.leaseExpiryDaysBefore ?? 30),
            );
            const expiryHorizon = addDaysYmd(today, leadDays);
            const expiringLeases = await this.db.tenantQuery<{
              id: string;
              leaseNumber: string;
              endDate: string;
              tenantId: string;
              tenantName: string;
              tenantEmail: string | null;
            }>(
              org.id,
              `SELECT
                 l.id,
                 l.lease_number AS "leaseNumber",
                 l.end_date AS "endDate",
                 t.id AS "tenantId",
                 t.name AS "tenantName",
                 t.email AS "tenantEmail"
               FROM public.leases l
               JOIN public.tenants t ON t.id = l.tenant_id
               WHERE l.organization_id = $1
                 AND l.status = 'active'
                 AND l.end_date IS NOT NULL
                 AND l.end_date >= $2
                 AND l.end_date <= $3
                 AND t.email IS NOT NULL;`,
              [org.id, today, expiryHorizon],
            );

            for (const lease of expiringLeases.rows) {
              const rendered = renderLeaseExpiryMessage({
                orgName: org.name,
                tenantName: lease.tenantName,
                leaseNumber: lease.leaseNumber,
                endDate: lease.endDate,
              });
              bump(
                await this.dispatchScheduledEmail({
                  orgId: org.id,
                  triggerType: 'lease_expiry',
                  recipientType: 'tenant',
                  recipientId: lease.tenantId,
                  recipientName: lease.tenantName,
                  recipientEmail: lease.tenantEmail,
                  entityType: 'lease',
                  entityId: lease.id,
                  subject: rendered.subject,
                  text: rendered.text,
                  idempotencyKey: `lease_expiry:${lease.id}:${lease.endDate}`,
                }),
              );
            }
          }
        }

        if (
          modules.includes('lodge') &&
          org.lodgeConfirmationEnabled !== false
        ) {
          const tomorrow = addDaysYmd(today, 1);
          const upcomingStays = await this.db.tenantQuery<{
            id: string;
            reservationNumber: string;
            checkInDate: string;
            checkOutDate: string;
            nightlyRatePaise: string | number;
            status: string;
            roomNumber: string;
            guestId: string;
            guestName: string;
            guestEmail: string | null;
          }>(
            org.id,
            `SELECT
               r.id,
               r.reservation_number AS "reservationNumber",
               r.check_in_date AS "checkInDate",
               r.check_out_date AS "checkOutDate",
               r.nightly_rate_paise AS "nightlyRatePaise",
               r.status,
               rm.room_number AS "roomNumber",
               g.id AS "guestId",
               g.name AS "guestName",
               g.email AS "guestEmail"
             FROM public.lodge_reservations r
             JOIN public.lodge_rooms rm ON rm.id = r.room_id
             JOIN public.lodge_guests g ON g.id = r.guest_id
             WHERE r.organization_id = $1
               AND r.status = 'confirmed'
               AND r.check_in_date IN ($2, $3)
               AND g.email IS NOT NULL;`,
            [org.id, today, tomorrow],
          );

          for (const stay of upcomingStays.rows) {
            const rendered = renderLodgeConfirmationMessage({
              orgName: org.name,
              guestName: stay.guestName,
              reservationNumber: stay.reservationNumber,
              roomLabel: stay.roomNumber,
              checkInDate: stay.checkInDate,
              checkOutDate: stay.checkOutDate,
              nightlyRatePaise: Number(stay.nightlyRatePaise),
              status: stay.status,
            });
            bump(
              await this.dispatchScheduledEmail({
                orgId: org.id,
                triggerType: 'lodge_confirmation',
                recipientType: 'lodge_guest',
                recipientId: stay.guestId,
                recipientName: stay.guestName,
                recipientEmail: stay.guestEmail,
                entityType: 'lodge_reservation',
                entityId: stay.id,
                subject: rendered.subject,
                text: rendered.text,
                idempotencyKey: `lodge_checkin:${stay.id}:${stay.checkInDate}`,
              }),
            );
          }
        }

        if (
          modules.includes('lodge') &&
          org.lodgeCheckoutReminderEnabled !== false
        ) {
          const leadDays = Math.max(
            0,
            Number(org.lodgeCheckoutDaysBefore ?? 1),
          );
          const horizon = addDaysYmd(today, leadDays);
          const lookback = addDaysYmd(today, -90);
          const stayEnds = await this.db.tenantQuery<{
            id: string;
            reservationNumber: string;
            checkOutDate: string;
            roomNumber: string;
            guestId: string;
            guestName: string;
            guestEmail: string | null;
          }>(
            org.id,
            `SELECT
               r.id,
               r.reservation_number AS "reservationNumber",
               r.check_out_date AS "checkOutDate",
               rm.room_number AS "roomNumber",
               g.id AS "guestId",
               g.name AS "guestName",
               g.email AS "guestEmail"
             FROM public.lodge_reservations r
             JOIN public.lodge_rooms rm ON rm.id = r.room_id
             JOIN public.lodge_guests g ON g.id = r.guest_id
             WHERE r.organization_id = $1
               AND r.status = 'checked_in'
               AND r.check_out_date >= $2
               AND r.check_out_date <= $3
               AND g.email IS NOT NULL;`,
            [org.id, lookback, horizon],
          );

          for (const stay of stayEnds.rows) {
            const endDate = toYmdString(stay.checkOutDate) ?? today;
            const isOverdue = endDate < today;
            const overdueDays = isOverdue ? daysBetweenYmd(endDate, today) : 0;
            const weekBucket = Math.floor(Math.max(0, overdueDays - 1) / 7);
            const rendered = renderLodgeCheckoutReminderMessage({
              orgName: org.name,
              guestName: stay.guestName,
              reservationNumber: stay.reservationNumber,
              roomLabel: stay.roomNumber,
              checkOutDate: endDate,
              isOverdue,
              overdueDays: isOverdue ? overdueDays : undefined,
            });
            bump(
              await this.dispatchScheduledEmail({
                orgId: org.id,
                triggerType: 'lodge_checkout_reminder',
                recipientType: 'lodge_guest',
                recipientId: stay.guestId,
                recipientName: stay.guestName,
                recipientEmail: stay.guestEmail,
                entityType: 'lodge_reservation',
                entityId: stay.id,
                subject: rendered.subject,
                text: rendered.text,
                idempotencyKey: isOverdue
                  ? `lodge_checkout:${stay.id}:${endDate}:overstay:w${weekBucket}`
                  : `lodge_checkout:${stay.id}:${endDate}:reminder`,
              }),
            );
          }
        }

        if (
          modules.includes('dormitory') &&
          org.dormStayEndReminderEnabled !== false
        ) {
          const leadDays = Math.max(0, Number(org.dormStayEndDaysBefore ?? 3));
          const horizon = addDaysYmd(today, leadDays);
          const lookback = addDaysYmd(today, -90);
          const stayEnds = await this.db.tenantQuery<{
            id: string;
            allocationNumber: string;
            endDate: string;
            bedCode: string | null;
            residentId: string;
            residentName: string;
            residentEmail: string | null;
          }>(
            org.id,
            `SELECT
               a.id,
               a.allocation_number AS "allocationNumber",
               a.end_date AS "endDate",
               COALESCE(b.bed_identifier, sp.identifier, b.id) AS "bedCode",
               r.id AS "residentId",
               r.name AS "residentName",
               r.email AS "residentEmail"
             FROM public.dorm_allocations a
             JOIN public.dorm_residents r ON r.id = a.resident_id
             LEFT JOIN public.dorm_beds b ON b.id = a.bed_id
             LEFT JOIN public.dorm_rooms dr ON dr.id = b.dorm_room_id
             LEFT JOIN public.spaces sp ON sp.id = dr.space_id
             WHERE a.organization_id = $1
               AND a.status = 'active'
               AND a.end_date IS NOT NULL
               AND a.end_date >= $2
               AND a.end_date <= $3
               AND r.email IS NOT NULL;`,
            [org.id, lookback, horizon],
          );

          for (const stay of stayEnds.rows) {
            const endDate = toYmdString(stay.endDate) ?? today;
            const isOverdue = endDate < today;
            const overdueDays = isOverdue ? daysBetweenYmd(endDate, today) : 0;
            const weekBucket = Math.floor(Math.max(0, overdueDays - 1) / 7);
            const rendered = renderDormStayEndReminderMessage({
              orgName: org.name,
              residentName: stay.residentName,
              allocationNumber: stay.allocationNumber,
              bedLabel: stay.bedCode,
              endDate,
              isOverdue,
              overdueDays: isOverdue ? overdueDays : undefined,
            });
            bump(
              await this.dispatchScheduledEmail({
                orgId: org.id,
                triggerType: 'dorm_stay_end_reminder',
                recipientType: 'dorm_resident',
                recipientId: stay.residentId,
                recipientName: stay.residentName,
                recipientEmail: stay.residentEmail,
                entityType: 'dorm_allocation',
                entityId: stay.id,
                subject: rendered.subject,
                text: rendered.text,
                idempotencyKey: isOverdue
                  ? `dorm_stay_end:${stay.id}:${endDate}:overstay:w${weekBucket}`
                  : `dorm_stay_end:${stay.id}:${endDate}:reminder`,
              }),
            );
          }
        }

        if (
          modules.includes('dormitory') &&
          org.dormFeeReminderEnabled !== false
        ) {
          const dormHorizon = addDaysYmd(today, 3);
          const dormFees = await this.db.tenantQuery<{
            id: string;
            chargeNumber: string;
            dueDate: string;
            netAmountPaise: string | number;
            paidAmountPaise: string | number;
            residentId: string;
            residentName: string;
            residentEmail: string | null;
          }>(
            org.id,
            `SELECT
               c.id,
               c.charge_number AS "chargeNumber",
               c.due_date AS "dueDate",
               c.net_amount_paise AS "netAmountPaise",
               c.paid_amount_paise AS "paidAmountPaise",
               r.id AS "residentId",
               r.name AS "residentName",
               r.email AS "residentEmail"
             FROM public.dorm_fee_charges c
             JOIN public.dorm_residents r ON r.id = c.resident_id
              WHERE c.organization_id = $1
                AND c.status IN ('pending', 'partially_paid')
                AND c.due_date <= $2
                AND c.due_date >= $3
                AND r.email IS NOT NULL;`,
            [org.id, dormHorizon, addDaysYmd(today, -90)],
          );

          for (const fee of dormFees.rows) {
            const balancePaise = Math.max(
              0,
              Number(fee.netAmountPaise) - Number(fee.paidAmountPaise),
            );
            if (balancePaise <= 0) continue;
            const rendered = renderDormFeeReminderMessage({
              orgName: org.name,
              residentName: fee.residentName,
              chargeNumber: fee.chargeNumber,
              dueDate: fee.dueDate,
              balancePaise,
            });
            bump(
              await this.dispatchScheduledEmail({
                orgId: org.id,
                triggerType: 'dorm_fee_due',
                recipientType: 'dorm_resident',
                recipientId: fee.residentId,
                recipientName: fee.residentName,
                recipientEmail: fee.residentEmail,
                entityType: 'dorm_fee_charge',
                entityId: fee.id,
                subject: rendered.subject,
                text: rendered.text,
                idempotencyKey: `dorm_fee:${fee.id}:${fee.dueDate}`,
              }),
            );
          }
        }

        if (modules.includes('pos') && org.creditReminderEnabled !== false) {
          const creditCustomers = await this.db.tenantQuery<{
            id: string;
            name: string;
            email: string | null;
            phone: string | null;
            outstandingCreditPaise: number;
            businessName: string | null;
          }>(
            org.id,
            `SELECT
               c.id,
               c.name,
               c.email,
               c.phone,
               c.outstanding_credit_paise AS "outstandingCreditPaise",
               b.name AS "businessName"
             FROM public.pos_customers c
             LEFT JOIN public.businesses b ON b.id = c.business_id
             WHERE c.organization_id = $1
               AND c.outstanding_credit_paise > 0
               AND c.email IS NOT NULL;`,
          );

          for (const cust of creditCustomers.rows) {
            const rendered = renderCreditReminderMessage({
              orgName: org.name,
              businessName: cust.businessName ?? org.name,
              customerName: cust.name,
              outstandingCreditPaise: cust.outstandingCreditPaise,
            });
            bump(
              await this.dispatchScheduledEmail({
                orgId: org.id,
                triggerType: 'credit_reminder',
                recipientType: 'pos_customer',
                recipientId: cust.id,
                recipientName: cust.name,
                recipientEmail: cust.email,
                entityType: 'pos_customer',
                entityId: cust.id,
                subject: rendered.subject,
                text: rendered.text,
                idempotencyKey: `credit_reminder:${cust.id}:${today}`,
              }),
            );
          }
        }
      }

      return {
        mailConfigured: true,
        organizationsScanned: orgsRes.rows.length,
        sent,
        skipped,
        failed,
      };
    });

    if (!run) {
      this.logger.log(
        'Notifications sweep skipped: another instance already holds the daily lock.',
      );
      return {
        mailConfigured: true,
        organizationsScanned: 0,
        sent: 0,
        skipped: 0,
        failed: 0,
      };
    }
    return run;
  }
}
