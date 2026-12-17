import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { executePaginatedQuery } from '../common/pagination.util.js';
import {
  getCorrelationId,
  getRequestContext,
} from '../common/request-context.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { rowsToCsv } from '../exports/export-csv.util.js';
import {
  AUDIT_RETENTION_DAYS_BY_PLAN,
  resolveAuditRetentionPolicy,
  resolveOrgPlan,
} from '../quotas/quota.constants.js';
import type {
  AuditEventInput,
  AuditLogEntry,
  AuditLogListResponse,
  AuditRetentionPruneResult,
  AuditRetentionSummary,
} from './audit.types.js';
import type { ListAuditLogsQueryDto } from './dto/audit-logs.dto.js';

const SENSITIVE_KEY_RE =
  /(password|secret|token|api[-_]?key|authorization|cookie|totp|recovery)/i;
const MAX_STRING_META = 500;
const MAX_META_DEPTH = 4;
const MAX_CSV_EXPORT_ROWS = 5000;
const MAX_PRUNE_BATCHES_PER_RUN = 10;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function clip(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLength) : null;
}

function sanitizeMetaValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Number.isNaN(value) ? null : value;
  }
  if (typeof value === 'string') {
    return value.length > MAX_STRING_META
      ? value.slice(0, MAX_STRING_META)
      : value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (depth >= MAX_META_DEPTH) {
    return '[TRUNCATED]';
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeMetaValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else if (v !== undefined) {
        out[k] = sanitizeMetaValue(v, depth + 1);
      }
    }
    return out;
  }
  if (typeof value === 'bigint' || typeof value === 'symbol') {
    return value.toString().slice(0, MAX_STRING_META);
  }
  return '[UNSUPPORTED]';
}

function parseBoundaryDate(
  raw: string | undefined,
  bound: 'start' | 'end',
): Date | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  if (YMD_RE.test(trimmed)) {
    const suffix =
      bound === 'start' ? 'T00:00:00.000+05:30' : 'T23:59:59.999+05:30';
    const parsed = new Date(`${trimmed}${suffix}`);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`Invalid date filter '${trimmed}'.`);
    }
    return parsed;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Invalid timestamp filter '${trimmed}'.`);
  }
  return parsed;
}

const INSERT_SQL = `
  INSERT INTO public.audit_logs (
    id, organization_id, category, action,
    actor_user_id, actor_email, impersonator_user_id, impersonation_id,
    resource_type, resource_id, correlation_id, ip_address, metadata
  )
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb);`;

const SELECT_AUDIT_COLUMNS = `
  id,
  organization_id AS "organizationId",
  category,
  action,
  actor_user_id AS "actorUserId",
  actor_email AS "actorEmail",
  impersonator_user_id AS "impersonatorUserId",
  impersonation_id AS "impersonationId",
  resource_type AS "resourceType",
  resource_id AS "resourceId",
  correlation_id AS "correlationId",
  ip_address AS "ipAddress",
  metadata,
  created_at AS "createdAt"`;

interface RawAuditLogRow {
  id: string;
  organizationId: string | null;
  category: string;
  action: string;
  actorUserId: string | null;
  actorEmail: string | null;
  impersonatorUserId: string | null;
  impersonationId: string | null;
  resourceType: string | null;
  resourceId: string | null;
  correlationId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date | string;
}

interface OrgRetentionRow {
  plan: string | null;
  propertyPlan: string | null;
  posPlan: string | null;
  billingExempt: boolean | null;
  auditRetentionDays: number | null;
}

interface AuditStatsRow {
  totalRows: number;
  estimatedBytes: number | string;
  oldestEntryAt: Date | string | null;
}

function mapAuditRow(row: RawAuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    organizationId: row.organizationId ?? null,
    category: row.category,
    action: row.action,
    actorUserId: row.actorUserId ?? null,
    actorEmail: row.actorEmail ?? null,
    impersonatorUserId: row.impersonatorUserId ?? null,
    impersonationId: row.impersonationId ?? null,
    resourceType: row.resourceType ?? null,
    resourceId: row.resourceId ?? null,
    correlationId: row.correlationId ?? null,
    ipAddress: row.ipAddress ?? null,
    metadata:
      row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : String(row.createdAt),
  };
}

/**
 * Append-only audit emission, viewer query, CSV export, and retention service
 * (Wave 1 recording + Wave 5 P2.1 viewer & global/tenant retention).
 *
 * Failure contract: without a transaction client, `record()` logs and
 * swallows storage errors so best-effort audit capture never breaks user or
 * background flows. With `{ client }`, storage errors propagate so the
 * caller's transaction rolls back — use that mode for security-critical
 * mutations (impersonation, admin quota/account changes, financial edits)
 * where the audit row must exist atomically with the change it describes.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly config?: AppConfigService,
  ) {}

  private getAuditConfig() {
    const auditCfg = this.config?.get('audit', { infer: true });
    return {
      globalMaxRetentionDays: auditCfg?.globalMaxRetentionDays ?? 365,
      systemRetentionDays: auditCfg?.systemRetentionDays ?? 90,
      retentionBatchSize: auditCfg?.retentionBatchSize ?? 5000,
    };
  }

  async record(input: AuditEventInput): Promise<void> {
    const ctx = getRequestContext();
    const id = randomUUID();
    const organizationId = clip(
      input.organizationId !== undefined
        ? input.organizationId
        : (input.user?.organizationId ?? ctx?.organizationId),
      36,
    );
    const category = clip(input.category, 32) ?? 'system';
    const action = clip(input.action, 64) ?? 'unknown';
    const actorUserId = clip(
      input.actorUserId !== undefined
        ? input.actorUserId
        : (input.user?.userId ?? ctx?.userId),
      255,
    );
    const actorEmail = clip(
      input.actorEmail !== undefined ? input.actorEmail : input.user?.email,
      255,
    );
    const impersonatorUserId = clip(
      input.impersonatorUserId !== undefined
        ? input.impersonatorUserId
        : (input.user?.impersonation?.actorUserId ?? ctx?.actorUserId),
      255,
    );
    const impersonationId = clip(
      input.impersonationId !== undefined
        ? input.impersonationId
        : (input.user?.impersonation?.id ?? ctx?.impersonationId),
      36,
    );
    const resourceType = clip(input.resourceType, 64);
    const resourceId = clip(input.resourceId, 255);
    const correlationId = clip(
      input.correlationId !== undefined
        ? input.correlationId
        : getCorrelationId(),
      64,
    );
    const ipAddress = clip(
      input.ipAddress !== undefined ? input.ipAddress : ctx?.ip,
      64,
    );
    const sanitizedMetadata = sanitizeMetaValue(input.metadata ?? {}, 0);
    const metadataJson = JSON.stringify(sanitizedMetadata ?? {});

    const params: unknown[] = [
      id,
      organizationId,
      category,
      action,
      actorUserId,
      actorEmail,
      impersonatorUserId,
      impersonationId,
      resourceType,
      resourceId,
      correlationId,
      ipAddress,
      metadataJson,
    ];

    try {
      if (input.client) {
        await input.client.query(INSERT_SQL, params);
        return;
      }

      if (input.platformAdmin || !organizationId) {
        await this.db.userContextQuery(
          { platformAdmin: true, organizationId },
          INSERT_SQL,
          params,
        );
        return;
      }

      await this.db.tenantQuery(organizationId, INSERT_SQL, params);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to record audit event ${category}/${action} (org=${organizationId ?? 'none'}): ${message}`,
      );
      // Atomic mode: propagate so the caller's transaction rolls back rather
      // than committing the audited mutation without its audit row.
      if (input.client) {
        throw error;
      }
    }
  }

  private buildFilterSql(
    orgId: string,
    query: ListAuditLogsQueryDto,
  ): { whereSql: string; params: unknown[] } {
    const params: unknown[] = [orgId];
    const clauses: string[] = ['organization_id = $1'];
    // Escape LIKE wildcards in user-supplied fragments (backslash is the
    // default ILIKE escape character).
    const containsPattern = (raw: string) =>
      `%${raw.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;

    if (query.category) {
      params.push(query.category);
      clauses.push(`category = $${params.length}`);
    }
    if (query.action) {
      params.push(containsPattern(query.action));
      clauses.push(`action ILIKE $${params.length}`);
    }
    if (query.actor) {
      params.push(containsPattern(query.actor));
      clauses.push(
        `(COALESCE(actor_email, '') ILIKE $${params.length} OR COALESCE(actor_user_id, '') ILIKE $${params.length} OR COALESCE(impersonator_user_id, '') ILIKE $${params.length})`,
      );
    }
    if (query.resourceType) {
      params.push(query.resourceType);
      clauses.push(`resource_type = $${params.length}`);
    }
    if (query.resourceId) {
      params.push(query.resourceId);
      clauses.push(`resource_id = $${params.length}`);
    }
    if (query.search) {
      params.push(containsPattern(query.search));
      const p = `$${params.length}`;
      clauses.push(
        `(action ILIKE ${p} OR COALESCE(actor_email, '') ILIKE ${p} OR COALESCE(resource_type, '') ILIKE ${p} OR COALESCE(resource_id, '') ILIKE ${p} OR COALESCE(correlation_id, '') ILIKE ${p})`,
      );
    }

    const fromDate = parseBoundaryDate(query.from, 'start');
    const toDate = parseBoundaryDate(query.to, 'end');
    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException(
        'Start date (`from`) must be earlier than or equal to end date (`to`).',
      );
    }
    if (fromDate) {
      params.push(fromDate.toISOString());
      clauses.push(`created_at >= $${params.length}::timestamptz`);
    }
    if (toDate) {
      params.push(toDate.toISOString());
      clauses.push(`created_at <= $${params.length}::timestamptz`);
    }

    return {
      whereSql: clauses.join(' AND '),
      params,
    };
  }

  async getRetentionSummary(orgId: string): Promise<AuditRetentionSummary> {
    const cfg = this.getAuditConfig();
    const [orgRes, statsRes] = await Promise.all([
      this.db.tenantQuery<OrgRetentionRow>(
        orgId,
        `SELECT
           plan,
           property_plan AS "propertyPlan",
           pos_plan AS "posPlan",
           billing_exempt AS "billingExempt",
           audit_retention_days AS "auditRetentionDays"
         FROM public.organizations
         WHERE id = $1
         LIMIT 1;`,
        [orgId],
      ),
      this.db.tenantQuery<AuditStatsRow>(
        orgId,
        `SELECT
           COUNT(*)::int AS "totalRows",
           COALESCE(SUM(pg_catalog.pg_column_size(al.*)), 0)::bigint AS "estimatedBytes",
           MIN(al.created_at) AS "oldestEntryAt"
         FROM public.audit_logs al
         WHERE al.organization_id = $1;`,
        [orgId],
      ),
    ]);

    const orgRow = orgRes.rows[0];
    const propertyPlan = resolveOrgPlan(orgRow?.propertyPlan ?? orgRow?.plan);
    const posPlan = resolveOrgPlan(orgRow?.posPlan ?? orgRow?.plan);
    const billingExempt = orgRow?.billingExempt === true;
    const configuredDays =
      orgRow?.auditRetentionDays !== null &&
      orgRow?.auditRetentionDays !== undefined
        ? Number(orgRow.auditRetentionDays)
        : null;

    const effective = resolveAuditRetentionPolicy({
      propertyPlan,
      posPlan,
      billingExempt,
      configuredDays,
      globalMaxDays: cfg.globalMaxRetentionDays,
    });

    const stats = statsRes.rows[0];
    const oldestRaw = stats?.oldestEntryAt ?? null;
    return {
      ...effective,
      systemRetentionDays: Math.min(
        cfg.systemRetentionDays,
        cfg.globalMaxRetentionDays,
      ),
      totalRows: Number(stats?.totalRows ?? 0),
      estimatedBytes: Number(stats?.estimatedBytes ?? 0),
      oldestEntryAt:
        oldestRaw instanceof Date
          ? oldestRaw.toISOString()
          : oldestRaw
            ? String(oldestRaw)
            : null,
    };
  }

  async updateOrgRetention(
    orgId: string,
    retentionDays: number | null,
    user?: AuthenticatedUser,
  ): Promise<AuditRetentionSummary> {
    const cfg = this.getAuditConfig();

    await this.db.tenantTransaction(orgId, async (client) => {
      const orgRes = await client.query<OrgRetentionRow>(
        `SELECT
           plan,
           property_plan AS "propertyPlan",
           pos_plan AS "posPlan",
           billing_exempt AS "billingExempt",
           audit_retention_days AS "auditRetentionDays"
         FROM public.organizations
         WHERE id = $1
         FOR UPDATE;`,
        [orgId],
      );
      const orgRow = orgRes.rows[0];
      const propertyPlan = resolveOrgPlan(orgRow?.propertyPlan ?? orgRow?.plan);
      const posPlan = resolveOrgPlan(orgRow?.posPlan ?? orgRow?.plan);
      const billingExempt = orgRow?.billingExempt === true;

      const current = resolveAuditRetentionPolicy({
        propertyPlan,
        posPlan,
        billingExempt,
        configuredDays:
          orgRow?.auditRetentionDays !== null &&
          orgRow?.auditRetentionDays !== undefined
            ? Number(orgRow.auditRetentionDays)
            : null,
        globalMaxDays: cfg.globalMaxRetentionDays,
      });

      if (retentionDays !== null && retentionDays > current.planMaxDays) {
        throw new BadRequestException(
          `Your current plan allows up to ${current.planMaxDays} days of audit log retention (global ceiling ${current.globalMaxDays} days).`,
        );
      }

      await client.query(
        `UPDATE public.organizations
         SET audit_retention_days = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [retentionDays, orgId],
      );

      await this.record({
        client,
        category: 'organization',
        action: 'audit.retention_updated',
        organizationId: orgId,
        user: user ?? null,
        resourceType: 'organization',
        resourceId: orgId,
        metadata: {
          beforeDays: current.configuredDays,
          afterDays: retentionDays,
          effectiveBeforeDays: current.effectiveDays,
          effectiveAfterDays: retentionDays ?? current.planDefaultDays,
        },
      });
    });

    return this.getRetentionSummary(orgId);
  }

  async listOrgLogs(
    orgId: string,
    query: ListAuditLogsQueryDto,
  ): Promise<AuditLogListResponse> {
    const { whereSql, params } = this.buildFilterSql(orgId, query);
    const [pageResult, retention] = await Promise.all([
      executePaginatedQuery<RawAuditLogRow, AuditLogEntry>({
        db: this.db,
        orgId,
        page: query.page ?? 1,
        limit: query.limit ?? 25,
        params,
        countSql: `SELECT COUNT(*)::int AS total FROM public.audit_logs WHERE ${whereSql};`,
        buildItemsSql: (limitParam, offsetParam) => `
          SELECT ${SELECT_AUDIT_COLUMNS}
          FROM public.audit_logs
          WHERE ${whereSql}
          ORDER BY created_at DESC, id DESC
          LIMIT ${limitParam} OFFSET ${offsetParam};`,
        mapRow: mapAuditRow,
      }),
      this.getRetentionSummary(orgId),
    ]);

    return {
      ...pageResult,
      retention,
    };
  }

  async exportOrgLogsCsv(
    orgId: string,
    query: ListAuditLogsQueryDto,
    user?: AuthenticatedUser,
  ): Promise<{ csv: string; rowCount: number }> {
    const { whereSql, params } = this.buildFilterSql(orgId, query);
    const res = await this.db.tenantQuery<RawAuditLogRow>(
      orgId,
      `SELECT ${SELECT_AUDIT_COLUMNS}
       FROM public.audit_logs
       WHERE ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT $${params.length + 1};`,
      [...params, MAX_CSV_EXPORT_ROWS],
    );

    const entries = res.rows.map(mapAuditRow);
    const csvRows = entries.map((entry) => ({
      createdAt: entry.createdAt,
      category: entry.category,
      action: entry.action,
      actorEmail: entry.actorEmail ?? '',
      actorUserId: entry.actorUserId ?? '',
      impersonatorUserId: entry.impersonatorUserId ?? '',
      resourceType: entry.resourceType ?? '',
      resourceId: entry.resourceId ?? '',
      ipAddress: entry.ipAddress ?? '',
      correlationId: entry.correlationId ?? '',
      metadata: JSON.stringify(entry.metadata),
    }));

    const csv = rowsToCsv(csvRows, [
      'createdAt',
      'category',
      'action',
      'actorEmail',
      'actorUserId',
      'impersonatorUserId',
      'resourceType',
      'resourceId',
      'ipAddress',
      'correlationId',
      'metadata',
    ]);

    await this.record({
      category: 'export',
      action: 'audit.exported',
      organizationId: orgId,
      user: user ?? null,
      resourceType: 'audit_logs',
      metadata: {
        rowCount: entries.length,
        truncated: entries.length >= MAX_CSV_EXPORT_ROWS,
        category: query.category ?? null,
      },
    });

    return { csv, rowCount: entries.length };
  }

  /**
   * Prunes expired audit logs in bounded batches using the SECURITY DEFINER
   * SQL function under platform-admin context. Safe to run daily via Vercel Cron.
   */
  async pruneExpiredLogs(): Promise<AuditRetentionPruneResult> {
    const cfg = this.getAuditConfig();
    const globalMaxDays = cfg.globalMaxRetentionDays;
    const systemDays = Math.min(cfg.systemRetentionDays, globalMaxDays);
    const batchSize = cfg.retentionBatchSize;

    let totalDeleted = 0;
    let orgRowsDeleted = 0;
    let systemRowsDeleted = 0;
    let batches = 0;

    for (let i = 0; i < MAX_PRUNE_BATCHES_PER_RUN; i += 1) {
      const res = await this.db.userContextQuery<{
        deleted_count: number;
        org_rows_deleted: number;
        system_rows_deleted: number;
      }>(
        { platformAdmin: true },
        `SELECT deleted_count, org_rows_deleted, system_rows_deleted
         FROM public.prune_expired_audit_logs($1, $2, $3, $4, $5, $6);`,
        [
          globalMaxDays,
          systemDays,
          AUDIT_RETENTION_DAYS_BY_PLAN.free,
          AUDIT_RETENTION_DAYS_BY_PLAN.starter,
          AUDIT_RETENTION_DAYS_BY_PLAN.pro,
          batchSize,
        ],
      );
      const row = res.rows[0];
      const deleted = Number(row?.deleted_count ?? 0);
      const orgDeleted = Number(row?.org_rows_deleted ?? 0);
      const sysDeleted = Number(row?.system_rows_deleted ?? 0);

      if (deleted <= 0) {
        break;
      }

      batches += 1;
      totalDeleted += deleted;
      orgRowsDeleted += orgDeleted;
      systemRowsDeleted += sysDeleted;

      if (deleted < batchSize) {
        break;
      }
    }

    if (totalDeleted > 0) {
      await this.record({
        category: 'system',
        action: 'audit.retention_pruned',
        organizationId: null,
        platformAdmin: true,
        resourceType: 'audit_logs',
        metadata: {
          totalDeleted,
          orgRowsDeleted,
          systemRowsDeleted,
          batches,
          globalMaxDays,
          systemDays,
        },
      });
    }

    return {
      totalDeleted,
      orgRowsDeleted,
      systemRowsDeleted,
      batches,
      globalMaxDays,
      systemDays,
    };
  }
}
