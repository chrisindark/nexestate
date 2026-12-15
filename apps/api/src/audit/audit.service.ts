import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  getCorrelationId,
  getRequestContext,
} from '../common/request-context.js';
import { DatabaseService } from '../database/database.service.js';
import type { AuditEventInput } from './audit.types.js';

const SENSITIVE_KEY_RE =
  /(password|secret|token|api[-_]?key|authorization|cookie|totp|recovery)/i;
const MAX_STRING_META = 500;
const MAX_META_DEPTH = 4;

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

const INSERT_SQL = `
  INSERT INTO public.audit_logs (
    id, organization_id, category, action,
    actor_user_id, actor_email, impersonator_user_id, impersonation_id,
    resource_type, resource_id, correlation_id, ip_address, metadata
  )
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb);`;

/**
 * Append-only audit emission helper (Wave 1 / recording half of P2.1).
 *
 * Failure contract: without a transaction client, `record()` logs and
 * swallows storage errors so best-effort audit capture never breaks user or
 * background flows. With `{ client }`, storage errors propagate so the
 * caller's transaction rolls back — use that mode for security-critical
 * mutations (impersonation, admin quota/account changes) where the audit
 * row must exist atomically with the change it describes.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly db: DatabaseService) {}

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
}
