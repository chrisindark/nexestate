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
  createdAt: Date | string;
  completedAt: Date | string | null;
}

export const EXPORT_BUCKET_NAME = 'org-exports';
export const EXPORT_JOB_NAME = 'export-jobs';
const SIGNED_URL_EXPIRES_SECONDS = 3600;
const STORAGE_TIMEOUT_MS = 20_000;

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
  created_at AS "createdAt",
  completed_at AS "completedAt"`;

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
    // Register maintenance handler for stale export rows when invoked via cron.
    this.jobRunner.registerJob(EXPORT_JOB_NAME, async () => {
      const res = await this.db.userContextQuery<{ id: string }>(
        { platformAdmin: true },
        `UPDATE public.organization_exports
         SET status = 'failed',
             error = 'Export job timed out before completion.',
             completed_at = CURRENT_TIMESTAMP
         WHERE status IN ('pending', 'running')
           AND created_at < CURRENT_TIMESTAMP - interval '30 minutes'
         RETURNING id;`,
      );
      return { staleMarkedFailed: res.rowCount ?? 0 };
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
        `SELECT * FROM public.tenants WHERE organization_id = $1 ORDER BY created_at;`,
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
        `SELECT * FROM public.lodge_guests WHERE organization_id = $1 ORDER BY created_at;`,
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

      const dorm_beds = await q(
        `SELECT * FROM public.dorm_beds WHERE organization_id = $1 ORDER BY created_at;`,
      );
      const dorm_residents = await q(
        `SELECT * FROM public.dorm_residents WHERE organization_id = $1 ORDER BY created_at;`,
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

      const support_tickets = await q(
        `SELECT * FROM public.support_tickets WHERE organization_id = $1 ORDER BY created_at;`,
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
        support_tickets,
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

  async requestExport(
    user: AuthenticatedUser,
  ): Promise<OrganizationExportRecord> {
    await this.assertCanExport(user);
    const orgId = user.organizationId;
    const dayKolkata = getTodayKolkata();
    const idempotencyKey = `org-export:${orgId}:${user.userId}:${dayKolkata}`;

    const existingRes = await this.db.tenantQuery<ExportRow>(
      orgId,
      `SELECT ${EXPORT_COLUMNS}
       FROM public.organization_exports
       WHERE idempotency_key = $1
       LIMIT 1;`,
      [idempotencyKey],
    );
    if (existingRes.rows[0]) {
      const existing = this.mapRow(existingRes.rows[0]);
      if (existing.status === 'failed') {
        // A failed export must be retryable the same day: drop the failed
        // record so the run below inserts a fresh one. JobRunnerService
        // likewise reclaims its failed job row under the same key. (tenant
        // policy is FOR ALL, so the org-scoped DELETE is permitted.)
        await this.db.tenantQuery(
          orgId,
          `DELETE FROM public.organization_exports WHERE idempotency_key = $1;`,
          [idempotencyKey],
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

    const exportId = randomUUID();
    this.logger.log(
      `Starting organization data export ${exportId} for org=${orgId} requestedBy=${user.userId}`,
    );

    await this.jobRunner.runJob(
      EXPORT_JOB_NAME,
      idempotencyKey,
      async ({ jobId }) => {
        await this.db.tenantQuery(
          orgId,
          `INSERT INTO public.organization_exports (
             id, organization_id, requested_by, job_id, idempotency_key,
             status, bucket_name
           )
           VALUES ($1, $2, $3, $4, $5, 'running', $6)
           ON CONFLICT (idempotency_key) DO NOTHING;`,
          [
            exportId,
            orgId,
            user.userId,
            jobId,
            idempotencyKey,
            EXPORT_BUCKET_NAME,
          ],
        );

        try {
          const tables = await this.collectOrganizationData(orgId);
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
                 completed_at = CURRENT_TIMESTAMP
             WHERE id = $1;`,
            [exportId, objectPath, buffer.length, JSON.stringify(rowCounts)],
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
          return { exportId, organizationId: orgId, byteSize: buffer.length };
        } catch (error) {
          const message = (
            error instanceof Error ? error.message : String(error)
          ).slice(0, 2000);
          await this.db.tenantQuery(
            orgId,
            `UPDATE public.organization_exports
             SET status = 'failed',
                 error = $2,
                 completed_at = CURRENT_TIMESTAMP
             WHERE id = $1;`,
            [exportId, message],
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
          throw error;
        }
      },
      { organizationId: orgId, requestedBy: user.userId },
    );

    const finalRes = await this.db.tenantQuery<ExportRow>(
      orgId,
      `SELECT ${EXPORT_COLUMNS}
       FROM public.organization_exports
       WHERE idempotency_key = $1
       LIMIT 1;`,
      [idempotencyKey],
    );
    const record = finalRes.rows[0]
      ? this.mapRow(finalRes.rows[0])
      : {
          id: exportId,
          organizationId: orgId,
          requestedBy: user.userId,
          jobId: null,
          status: 'failed' as const,
          bucketName: EXPORT_BUCKET_NAME,
          objectPath: null,
          byteSize: null,
          rowCounts: {},
          error: 'Export record could not be loaded.',
          createdAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
        };

    if (record.status === 'succeeded' && record.objectPath) {
      record.downloadUrl = await this.createSignedDownloadUrl(
        record.objectPath,
      );
      record.expiresInSeconds = SIGNED_URL_EXPIRES_SECONDS;
    }

    return record;
  }

  async getExport(
    user: AuthenticatedUser,
    exportId: string,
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
