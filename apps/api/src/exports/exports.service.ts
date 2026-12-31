import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { isOrganizationOwner } from '../auth/access-control.util.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getTodayKolkata } from '../common/date.util.js';
import { buildSupabaseAdminHeaders } from '../common/supabase-admin.util.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { JobRunnerService } from '../jobs/job-runner.service.js';
import { PlatformAccessService } from '../platform-access/platform-access.service.js';
import type { RequestExportDto } from './dto/export.dto.js';
import { rowsToCsv } from './export-csv.util.js';
import { createZipArchive, type ZipEntry } from './zip.util.js';

export type OrganizationExportStatus =
  'pending' | 'running' | 'succeeded' | 'failed';

export interface OrganizationExportRecord {
  id: string;
  organizationId: string;
  requestedBy: string;
  jobId: string | null;
  status: OrganizationExportStatus;
  bucketName: string;
  objectPath: string | null;
  byteSize: number | null;
  rowCounts: Record<string, number>;
  error: string | null;
  progressTables?: number;
  totalTables?: number;
  attempts?: number;
  startedAt?: string | null;
  downloadedAt?: string | null;
  downloadUrl?: string | null;
  expiresInSeconds?: number;
  createdAt: string;
  completedAt: string | null;
}

interface ExportRow {
  id: string;
  organizationId: string;
  requestedBy: string;
  jobId: string | null;
  status: OrganizationExportStatus;
  bucketName: string;
  objectPath: string | null;
  byteSize: number | null;
  rowCounts: Record<string, number>;
  error: string | null;
  progressTables?: number | null;
  totalTables?: number | null;
  attempts?: number | null;
  startedAt?: Date | string | null;
  downloadedAt?: Date | string | null;
  createdAt: Date | string;
  completedAt: Date | string | null;
}

export const EXPORT_BUCKET_NAME = 'org-exports';
export const EXPORT_JOB_NAME = 'export-jobs';
const SIGNED_URL_EXPIRES_SECONDS = 3600;
const STORAGE_TIMEOUT_MS = 20_000;
const MAX_EXPORT_ATTEMPTS = 3;
const EXPORT_TOTAL_TABLES = 61;

const EXPORT_COLUMNS = `
  id,
  organization_id AS "organizationId",
  requested_by AS "requestedBy",
  job_id AS "jobId",
  status,
  bucket_name AS "bucketName",
  object_path AS "objectPath",
  byte_size AS "byteSize",
  row_counts AS "rowCounts",
  error,
  COALESCE(progress_tables, 0) AS "progressTables",
  COALESCE(total_tables, 0) AS "totalTables",
  COALESCE(attempts, 0) AS "attempts",
  started_at AS "startedAt",
  downloaded_at AS "downloadedAt",
  created_at AS "createdAt",
  completed_at AS "completedAt"`;

function scheduleBackgroundWork(work: () => Promise<void>): void {
  const symbol = Symbol.for('@vercel/request-context');
  const rcContainer = (
    globalThis as Record<
      symbol,
      { get?: () => { waitUntil?: (p: Promise<unknown>) => void } } | undefined
    >
  )[symbol];
  const waitUntil = rcContainer?.get?.()?.waitUntil;
  if (typeof waitUntil === 'function') {
    waitUntil(work());
    return;
  }
  setImmediate(() => {
    void work();
  });
}

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * Self-serve organization data export (P1.2).
 * Collects every org-scoped table inside a tenant-isolated DB transaction,
 * packs JSON + CSV snapshots into a `.zip` archive using Node stdlib, and
 * uploads to the private Supabase Storage bucket `org-exports`.
 */
@Injectable()
export class ExportsService implements OnModuleInit {
  private readonly logger = new Logger(ExportsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly jobRunner: JobRunnerService,
    private readonly platformAccess: PlatformAccessService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    // Register maintenance + async worker handler invoked via cron.
    this.jobRunner.registerJob(EXPORT_JOB_NAME, async () => {
      const staleRes = await this.db.userContextQuery<{ id: string }>(
        { platformAdmin: true },
        `UPDATE public.organization_exports
         SET status = 'failed',
             error = 'Export job timed out before completion.',
             completed_at = CURRENT_TIMESTAMP
         WHERE status IN ('pending', 'running')
           AND (
             (
               status = 'running'
               AND COALESCE(claimed_at, started_at, created_at)
                 < CURRENT_TIMESTAMP - interval '30 minutes'
             )
             OR COALESCE(attempts, 0) >= $1
           )
         RETURNING id;`,
        [MAX_EXPORT_ATTEMPTS],
      );

      const pendingRes = await this.db.userContextQuery<{
        id: string;
        organizationId: string;
        requestedBy: string;
      }>(
        { platformAdmin: true },
        `SELECT id, organization_id AS "organizationId", requested_by AS "requestedBy"
         FROM public.organization_exports
         WHERE (
           status = 'pending'
           OR (
             status = 'running'
             AND COALESCE(claimed_at, started_at, created_at) < CURRENT_TIMESTAMP - interval '10 minutes'
           )
         )
           AND COALESCE(attempts, 0) < $1
         ORDER BY created_at ASC
         LIMIT 5;`,
        [MAX_EXPORT_ATTEMPTS],
      );

      let processed = 0;
      for (const row of pendingRes.rows) {
        const didClaim = await this.claimAndProcessExport(
          row.id,
          row.organizationId,
          null,
        );
        if (didClaim) processed += 1;
      }

      return {
        staleMarkedFailed: staleRes.rowCount ?? 0,
        pendingPickedUp: pendingRes.rows.length,
        processed,
      };
    });
  }

  private async assertCanExport(user: AuthenticatedUser): Promise<void> {
    if (isOrganizationOwner(user)) return;
    if (await this.platformAccess.isPlatformAdmin(user)) return;
    throw new ForbiddenException(
      'Only organization owners can export workspace data.',
    );
  }

  private mapRow(row: ExportRow): OrganizationExportRecord {
    return {
      id: row.id,
      organizationId: row.organizationId,
      requestedBy: row.requestedBy,
      jobId: row.jobId,
      status: row.status,
      bucketName: row.bucketName,
      objectPath: row.objectPath,
      byteSize: row.byteSize,
      rowCounts: row.rowCounts ?? {},
      error: row.error,
      progressTables: Number(row.progressTables ?? 0),
      totalTables: Number(row.totalTables ?? 0),
      attempts: Number(row.attempts ?? 0),
      startedAt: toIso(row.startedAt ?? null),
      downloadedAt: toIso(row.downloadedAt ?? null),
      createdAt: toIso(row.createdAt) ?? '',
      completedAt: toIso(row.completedAt),
    };
  }

  /**
   * Collects strictly org-scoped rows across all Nexestate modules.
   * All primary queries run inside `DatabaseService.tenantTransaction(orgId)`.
   */
  async collectOrganizationData(
    orgId: string,
  ): Promise<Record<string, Array<Record<string, unknown>>>> {
    const tables = await this.db.tenantTransaction(orgId, async (client) => {
      const q = async (sql: string, params: unknown[] = [orgId]) => {
        const res = await client.query<Record<string, unknown>>(sql, params);
        return res.rows;
      };

      const organizations = await q(
        `SELECT * FROM public.organizations WHERE id = $1;`,
      );
      const organization_members = await q(
        `SELECT * FROM public.organization_members WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const member_scopes = await q(
        `SELECT * FROM public.member_scopes WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const organization_invitations = await q(
        `SELECT id, organization_id, email, invited_role, role_template, scopes_json, status, expires_at, invited_by, accepted_by, accepted_at, created_at, updated_at
         FROM public.organization_invitations WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const properties = await q(
        `SELECT * FROM public.properties WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const buildings = await q(
        `SELECT * FROM public.buildings WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const floors = await q(
        `SELECT * FROM public.floors WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const spaces = await q(
        `SELECT * FROM public.spaces WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const businesses = await q(
        `SELECT * FROM public.businesses WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const business_space_assignments = await q(
        `SELECT * FROM public.business_space_assignments WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const tenants = await q(
        `SELECT id, organization_id, tenant_type, name, contact_person, phone,
                alternate_phone, email, id_proof_type, id_proof_masked,
                id_proof_last4, permanent_address, emergency_contact_name,
                emergency_contact_phone, notes, tax_id, tax_state_name,
                status, created_at, updated_at
         FROM public.tenants WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const leases = await q(
        `SELECT * FROM public.leases WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const lease_spaces = await q(
        `SELECT * FROM public.lease_spaces WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const lease_term_history = await q(
        `SELECT * FROM public.lease_term_history WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const deposit_transactions = await q(
        `SELECT * FROM public.deposit_transactions WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const lease_audit_logs = await q(
        `SELECT * FROM public.lease_audit_logs WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const rent_charges = await q(
        `SELECT * FROM public.rent_charges WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const rent_adjustments = await q(
        `SELECT * FROM public.rent_adjustments WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const rent_payments = await q(
        `SELECT * FROM public.rent_payments WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const rent_payment_allocations = await q(
        `SELECT * FROM public.rent_payment_allocations WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const finance_accounts = await q(
        `SELECT * FROM public.finance_accounts WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const finance_categories = await q(
        `SELECT * FROM public.finance_categories WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const finance_transactions = await q(
        `SELECT * FROM public.finance_transactions WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const lodge_rooms = await q(
        `SELECT * FROM public.lodge_rooms WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const lodge_guests = await q(
        `SELECT id, organization_id, name, phone, email, id_proof_type,
                id_proof_masked, id_proof_last4, address, nationality,
                tax_id, tax_state_name, notes, status, created_at, updated_at
         FROM public.lodge_guests WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const lodge_reservations = await q(
        `SELECT * FROM public.lodge_reservations WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const lodge_charges = await q(
        `SELECT * FROM public.lodge_charges WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const lodge_payments = await q(
        `SELECT * FROM public.lodge_payments WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const dorm_rooms = await q(
        `SELECT * FROM public.dorm_rooms WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const dorm_beds = await q(
        `SELECT * FROM public.dorm_beds WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const dorm_residents = await q(
        `SELECT id, organization_id, name, phone, email, id_proof_type,
                id_proof_masked, id_proof_last4, emergency_contact_name,
                emergency_contact_phone, guardian_or_org, permanent_address,
                notes, status, created_at, updated_at
         FROM public.dorm_residents WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const dorm_allocations = await q(
        `SELECT * FROM public.dorm_allocations WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const dorm_deposit_transactions = await q(
        `SELECT * FROM public.dorm_deposit_transactions WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const dorm_fee_charges = await q(
        `SELECT * FROM public.dorm_fee_charges WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const dorm_payments = await q(
        `SELECT * FROM public.dorm_payments WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const products = await q(
        `SELECT * FROM public.products WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const inventory_transactions = await q(
        `SELECT it.*
         FROM public.inventory_transactions it
         JOIN public.businesses b ON b.id = it.business_id
         WHERE b.organization_id = $1
         ORDER BY it.created_at;`,
      );
      const otc_items = await q(
        `SELECT * FROM public.otc_items WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const otc_item_recipes = await q(
        `SELECT * FROM public.otc_item_recipes WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const sales_orders = await q(
        `SELECT * FROM public.sales_orders WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const sales_order_items = await q(
        `SELECT soi.*
         FROM public.sales_order_items soi
         JOIN public.sales_orders so ON so.id = soi.sales_order_id
         WHERE so.organization_id = $1
         ORDER BY soi.id;`,
      );
      const pos_invoice_sequences = await q(
        `SELECT * FROM public.pos_invoice_sequences WHERE organization_id = $1 ORDER BY financial_year;`,
      );
      const shop_expenses = await q(
        `SELECT * FROM public.shop_expenses WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const pos_cashiers = await q(
        `SELECT id, organization_id, business_id, display_name, role, is_active,
                last_used_at, created_by, created_at, updated_at
         FROM public.pos_cashiers WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const pos_customers = await q(
        `SELECT * FROM public.pos_customers WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const pos_customer_payments = await q(
        `SELECT * FROM public.pos_customer_payments WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const pos_payment_allocations = await q(
        `SELECT * FROM public.pos_payment_allocations WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const sales_order_payments = await q(
        `SELECT * FROM public.sales_order_payments WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const pos_held_orders = await q(
        `SELECT * FROM public.pos_held_orders WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const sales_returns = await q(
        `SELECT * FROM public.sales_returns WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const sales_return_items = await q(
        `SELECT * FROM public.sales_return_items WHERE organization_id = $1 ORDER BY id;`,
      );
      const pos_shifts = await q(
        `SELECT * FROM public.pos_shifts WHERE organization_id = $1 ORDER BY opened_at;`,
      );
      const vendor_bills = await q(
        `SELECT * FROM public.vendor_bills WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const vendor_bill_payments = await q(
        `SELECT * FROM public.vendor_bill_payments WHERE organization_id = $1 ORDER BY created_at;`,
      );

      const support_tickets = await q(
        `SELECT * FROM public.support_tickets WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const documents = await q(
        `SELECT id, organization_id, entity_type, entity_id, category, title,
                file_name, mime_type, byte_size, sha256, bucket_name, status,
                uploaded_by, notes, created_at, updated_at, deleted_at
         FROM public.documents WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const notification_settings = await q(
        `SELECT * FROM public.notification_settings WHERE organization_id = $1;`,
      );
      const notification_logs = await q(
        `SELECT * FROM public.notification_logs WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const audit_logs = await q(
        `SELECT * FROM public.audit_logs WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const demo_seed_records = await q(
        `SELECT * FROM public.demo_seed_records WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const activation_funnel_events = await q(
        `SELECT * FROM public.activation_funnel_events WHERE organization_id = $1 ORDER BY occurred_at;`,
      );

      return {
        organizations,
        organization_members,
        member_scopes,
        organization_invitations,
        properties,
        buildings,
        floors,
        spaces,
        businesses,
        business_space_assignments,
        tenants,
        leases,
        lease_spaces,
        lease_term_history,
        deposit_transactions,
        lease_audit_logs,
        rent_charges,
        rent_adjustments,
        rent_payments,
        rent_payment_allocations,
        finance_accounts,
        finance_categories,
        finance_transactions,
        lodge_rooms,
        lodge_guests,
        lodge_reservations,
        lodge_charges,
        lodge_payments,
        dorm_rooms,
        dorm_beds,
        dorm_residents,
        dorm_allocations,
        dorm_deposit_transactions,
        dorm_fee_charges,
        dorm_payments,
        products,
        inventory_transactions,
        otc_items,
        otc_item_recipes,
        sales_orders,
        sales_order_items,
        pos_invoice_sequences,
        shop_expenses,
        pos_cashiers,
        pos_customers,
        pos_customer_payments,
        pos_payment_allocations,
        sales_order_payments,
        pos_held_orders,
        sales_returns,
        sales_return_items,
        pos_shifts,
        vendor_bills,
        vendor_bill_payments,
        support_tickets,
        documents,
        notification_settings,
        notification_logs,
        audit_logs,
        demo_seed_records,
        activation_funnel_events,
      };
    });

    const memberIds = Array.from(
      new Set(
        tables.organization_members
          .map((m) => m.user_id)
          .filter(
            (id): id is string => typeof id === 'string' && id.length > 0,
          ),
      ),
    );

    let account_approvals: Array<Record<string, unknown>> = [];
    if (memberIds.length > 0) {
      const approvalsRes = await this.db.userContextQuery<
        Record<string, unknown>
      >(
        { platformAdmin: true },
        `SELECT user_id, preferred_organization_id, email, full_name, status, created_at, updated_at, decided_at
         FROM public.account_approvals
         WHERE user_id = ANY($1::text[])
         ORDER BY created_at;`,
        [memberIds],
      );
      account_approvals = approvalsRes.rows;
    }

    return {
      ...tables,
      account_approvals,
    };
  }

  buildExportArchive(
    exportId: string,
    orgId: string,
    tables: Record<string, Array<Record<string, unknown>>>,
  ): { buffer: Buffer; rowCounts: Record<string, number> } {
    const rowCounts: Record<string, number> = {};
    const entries: ZipEntry[] = [];

    for (const [tableName, rows] of Object.entries(tables)) {
      rowCounts[tableName] = rows.length;
      entries.push({
        name: `json/${tableName}.json`,
        data: JSON.stringify(rows, null, 2),
      });
      entries.push({
        name: `csv/${tableName}.csv`,
        data: rowsToCsv(rows),
      });
    }

    entries.unshift({
      name: 'manifest.json',
      data: JSON.stringify(
        {
          exportId,
          organizationId: orgId,
          exportedAt: new Date().toISOString(),
          timezone: 'Asia/Kolkata',
          snapshotNote:
            'Point-in-time snapshot of your organization workspace data.',
          rowCounts,
        },
        null,
        2,
      ),
    });

    return {
      buffer: createZipArchive(entries),
      rowCounts,
    };
  }

  private async uploadArchive(
    objectPath: string,
    zipBuffer: Buffer,
  ): Promise<void> {
    const auth = this.config.get('auth', { infer: true });
    if (!auth.supabaseUrl || !auth.secretKey) {
      throw new Error(
        'Supabase Storage is not configured (SUPABASE_URL and SUPABASE_SECRET_KEY required).',
      );
    }

    const headers = {
      ...buildSupabaseAdminHeaders(auth.secretKey),
      'Content-Type': 'application/zip',
      'x-upsert': 'true',
    };

    const response = await fetch(
      `${auth.supabaseUrl}/storage/v1/object/${EXPORT_BUCKET_NAME}/${objectPath}`,
      {
        method: 'POST',
        headers,
        body: new Uint8Array(zipBuffer),
        signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `Storage upload to ${EXPORT_BUCKET_NAME} failed (HTTP ${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }
  }

  private async createSignedDownloadUrl(
    objectPath: string,
  ): Promise<string | null> {
    const auth = this.config.get('auth', { infer: true });
    if (!auth.supabaseUrl || !auth.secretKey) {
      return null;
    }

    const response = await fetch(
      `${auth.supabaseUrl}/storage/v1/object/sign/${EXPORT_BUCKET_NAME}/${objectPath}`,
      {
        method: 'POST',
        headers: buildSupabaseAdminHeaders(auth.secretKey),
        body: JSON.stringify({ expiresIn: SIGNED_URL_EXPIRES_SECONDS }),
        signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.warn(
        `Could not sign export URL for ${objectPath}: HTTP ${response.status} ${detail.slice(0, 200)}`,
      );
      return null;
    }

    const body = (await response.json().catch(() => ({}))) as {
      signedURL?: string;
      signedUrl?: string;
    };
    const signed = body.signedURL ?? body.signedUrl;
    if (!signed) return null;
    if (signed.startsWith('http://') || signed.startsWith('https://')) {
      return signed;
    }
    const prefix = signed.startsWith('/storage/v1') ? '' : '/storage/v1';
    return `${auth.supabaseUrl}${prefix}${signed.startsWith('/') ? '' : '/'}${signed}`;
  }

  /**
   * Atomically claims a pending or stale-running export and executes it inside
   * a tenant-scoped DB context. Returns true when this caller claimed & ran it.
   */
  async claimAndProcessExport(
    exportId: string,
    orgId: string,
    user: AuthenticatedUser | null,
    options?: { rethrow?: boolean },
  ): Promise<boolean> {
    const claimRes = await this.db.tenantQuery<{ id: string }>(
      orgId,
      `UPDATE public.organization_exports
       SET status = 'running',
           started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
           claimed_at = CURRENT_TIMESTAMP,
           attempts = COALESCE(attempts, 0) + 1,
           error = NULL
       WHERE id = $1
         AND organization_id = $2
         AND COALESCE(attempts, 0) < $3
         AND (
           status = 'pending'
           OR (
             status = 'running'
             AND COALESCE(claimed_at, started_at, created_at) < CURRENT_TIMESTAMP - interval '10 minutes'
           )
         )
       RETURNING id;`,
      [exportId, orgId, MAX_EXPORT_ATTEMPTS],
    );
    if (claimRes.rows.length === 0) {
      return false;
    }

    try {
      const tables = await this.collectOrganizationData(orgId);
      const tableCount = Object.keys(tables).length;
      await this.db.tenantQuery(
        orgId,
        `UPDATE public.organization_exports
         SET progress_tables = $2,
             total_tables = $3
         WHERE id = $1;`,
        [exportId, tableCount, tableCount],
      );

      const { buffer, rowCounts } = this.buildExportArchive(
        exportId,
        orgId,
        tables,
      );
      const objectPath = `${orgId}/${exportId}.zip`;
      await this.uploadArchive(objectPath, buffer);

      await this.db.tenantQuery(
        orgId,
        `UPDATE public.organization_exports
         SET status = 'succeeded',
             object_path = $2,
             byte_size = $3,
             row_counts = $4::jsonb,
             progress_tables = $5,
             total_tables = $5,
             completed_at = CURRENT_TIMESTAMP
         WHERE id = $1;`,
        [
          exportId,
          objectPath,
          buffer.length,
          JSON.stringify(rowCounts),
          Object.keys(rowCounts).length,
        ],
      );

      this.logger.log(
        `Completed export ${exportId} for org=${orgId} (${buffer.length} bytes)`,
      );
      await this.audit.record({
        category: 'export',
        action: 'export.completed',
        organizationId: orgId,
        user,
        resourceType: 'organization_export',
        resourceId: exportId,
        metadata: {
          byteSize: buffer.length,
          tableCount: Object.keys(rowCounts).length,
        },
      });
    } catch (error) {
      const message = (
        error instanceof Error ? error.message : String(error)
      ).slice(0, 2000);
      // Async attempts requeue to 'pending' until the attempt budget is
      // spent so the export-jobs cron can retry transient failures; sync
      // mode (rethrow) is terminal on first failure for its caller.
      const attemptLimit = options?.rethrow ? 1 : MAX_EXPORT_ATTEMPTS;
      await this.db.tenantQuery(
        orgId,
        `UPDATE public.organization_exports
         SET status = CASE
               WHEN COALESCE(attempts, 0) >= $3 THEN 'failed'
               ELSE 'pending'
             END,
             error = $2,
             completed_at = CASE
               WHEN COALESCE(attempts, 0) >= $3 THEN CURRENT_TIMESTAMP
               ELSE NULL
             END
         WHERE id = $1;`,
        [exportId, message, attemptLimit],
      );
      await this.audit.record({
        category: 'export',
        action: 'export.failed',
        organizationId: orgId,
        user,
        resourceType: 'organization_export',
        resourceId: exportId,
        metadata: { error: message },
      });
      this.logger.error(
        `Export ${exportId} failed for org=${orgId}: ${message}`,
      );
      if (options?.rethrow) {
        throw error;
      }
    }

    return true;
  }

  async requestExport(
    user: AuthenticatedUser,
    dto?: RequestExportDto,
  ): Promise<OrganizationExportRecord> {
    await this.assertCanExport(user);
    const orgId = user.organizationId;
    const force = dto?.force === true;
    const mode = dto?.mode ?? 'async';
    const dayKolkata = getTodayKolkata();
    const dailyKey = `org-export:${orgId}:${user.userId}:${dayKolkata}`;

    if (!force) {
      const existingRes = await this.db.tenantQuery<ExportRow>(
        orgId,
        `SELECT ${EXPORT_COLUMNS}
         FROM public.organization_exports
         WHERE idempotency_key = $1
         LIMIT 1;`,
        [dailyKey],
      );
      if (existingRes.rows[0]) {
        const existing = this.mapRow(existingRes.rows[0]);
        if (existing.status === 'failed') {
          await this.db.tenantQuery(
            orgId,
            `DELETE FROM public.organization_exports WHERE idempotency_key = $1;`,
            [dailyKey],
          );
        } else {
          if (existing.status === 'succeeded' && existing.objectPath) {
            existing.downloadUrl = await this.createSignedDownloadUrl(
              existing.objectPath,
            );
            existing.expiresInSeconds = SIGNED_URL_EXPIRES_SECONDS;
          }
          return existing;
        }
      }
    }

    const exportId = randomUUID();
    const idempotencyKey = force
      ? `org-export:${orgId}:${user.userId}:${exportId}`
      : dailyKey;

    this.logger.log(
      `Queueing organization data export ${exportId} (mode=${mode}, force=${force}) for org=${orgId} requestedBy=${user.userId}`,
    );

    const insertRes = await this.db.tenantQuery<ExportRow>(
      orgId,
      `INSERT INTO public.organization_exports (
         id, organization_id, requested_by, idempotency_key,
         status, bucket_name, total_tables, progress_tables, attempts
       )
       VALUES ($1, $2, $3, $4, 'pending', $5, $6, 0, 0)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING ${EXPORT_COLUMNS};`,
      [
        exportId,
        orgId,
        user.userId,
        idempotencyKey,
        EXPORT_BUCKET_NAME,
        EXPORT_TOTAL_TABLES,
      ],
    );

    const createdRow = insertRes.rows[0];
    if (!createdRow) {
      const raceRes = await this.db.tenantQuery<ExportRow>(
        orgId,
        `SELECT ${EXPORT_COLUMNS}
         FROM public.organization_exports
         WHERE idempotency_key = $1
         LIMIT 1;`,
        [idempotencyKey],
      );
      if (raceRes.rows[0]) {
        const existing = this.mapRow(raceRes.rows[0]);
        if (existing.status === 'succeeded' && existing.objectPath) {
          existing.downloadUrl = await this.createSignedDownloadUrl(
            existing.objectPath,
          );
          existing.expiresInSeconds = SIGNED_URL_EXPIRES_SECONDS;
        }
        return existing;
      }
    }

    if (mode === 'sync') {
      await this.jobRunner.runJob(
        EXPORT_JOB_NAME,
        idempotencyKey,
        async ({ jobId }) => {
          await this.db.tenantQuery(
            orgId,
            `UPDATE public.organization_exports SET job_id = $2 WHERE id = $1;`,
            [exportId, jobId],
          );
          await this.claimAndProcessExport(exportId, orgId, user, {
            rethrow: true,
          });
          return { exportId, organizationId: orgId, mode: 'sync' };
        },
        { organizationId: orgId, requestedBy: user.userId, exportId },
      );

      return this.getExport(user, exportId);
    }

    // Async path: return 202 pending immediately and kick background work.
    await this.audit.record({
      category: 'export',
      action: 'export.queued',
      organizationId: orgId,
      user,
      resourceType: 'organization_export',
      resourceId: exportId,
      metadata: { force, mode: 'async' },
    });

    scheduleBackgroundWork(async () => {
      await this.claimAndProcessExport(exportId, orgId, user);
    });

    return createdRow
      ? this.mapRow(createdRow)
      : {
          id: exportId,
          organizationId: orgId,
          requestedBy: user.userId,
          jobId: null,
          status: 'pending',
          bucketName: EXPORT_BUCKET_NAME,
          objectPath: null,
          byteSize: null,
          rowCounts: {},
          error: null,
          progressTables: 0,
          totalTables: EXPORT_TOTAL_TABLES,
          attempts: 0,
          createdAt: new Date().toISOString(),
          completedAt: null,
        };
  }

  async triggerExportProcessing(
    user: AuthenticatedUser,
    exportId: string,
  ): Promise<OrganizationExportRecord> {
    await this.assertCanExport(user);
    const check = await this.db.tenantQuery<ExportRow>(
      user.organizationId,
      `SELECT ${EXPORT_COLUMNS}
       FROM public.organization_exports
       WHERE id = $1 AND organization_id = $2
       LIMIT 1;`,
      [exportId, user.organizationId],
    );
    if (!check.rows[0]) {
      throw new NotFoundException('Organization export not found.');
    }
    const current = this.mapRow(check.rows[0]);
    if (current.status === 'pending' || current.status === 'running') {
      await this.claimAndProcessExport(exportId, user.organizationId, user);
    }
    return this.getExport(user, exportId);
  }

  async getExport(
    user: AuthenticatedUser,
    exportId: string,
    options?: { markDownloaded?: boolean },
  ): Promise<OrganizationExportRecord> {
    await this.assertCanExport(user);
    const res = await this.db.tenantQuery<ExportRow>(
      user.organizationId,
      `SELECT ${EXPORT_COLUMNS}
       FROM public.organization_exports
       WHERE id = $1 AND organization_id = $2
       LIMIT 1;`,
      [exportId, user.organizationId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException('Organization export not found.');
    }
    const record = this.mapRow(row);
    if (record.status === 'succeeded' && record.objectPath) {
      record.downloadUrl = await this.createSignedDownloadUrl(
        record.objectPath,
      );
      record.expiresInSeconds = SIGNED_URL_EXPIRES_SECONDS;
      if (options?.markDownloaded && record.downloadUrl) {
        const dlRes = await this.db.tenantQuery<{
          downloadedAt: Date | string;
        }>(
          user.organizationId,
          `UPDATE public.organization_exports
           SET downloaded_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND organization_id = $2
           RETURNING downloaded_at AS "downloadedAt";`,
          [exportId, user.organizationId],
        );
        if (dlRes.rows[0]?.downloadedAt) {
          record.downloadedAt = toIso(dlRes.rows[0].downloadedAt);
        }
      }
    }
    return record;
  }

  async listExports(
    user: AuthenticatedUser,
  ): Promise<OrganizationExportRecord[]> {
    await this.assertCanExport(user);
    const res = await this.db.tenantQuery<ExportRow>(
      user.organizationId,
      `SELECT ${EXPORT_COLUMNS}
       FROM public.organization_exports
       WHERE organization_id = $1
       ORDER BY created_at DESC
       LIMIT 10;`,
      [user.organizationId],
    );
    return res.rows.map((row) => this.mapRow(row));
  }
}
