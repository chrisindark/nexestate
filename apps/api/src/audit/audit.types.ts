import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { PaginatedResult } from '../common/types.js';
import type { EffectiveAuditRetention } from '../quotas/quota.constants.js';

export const AUDIT_CATEGORIES = [
  'auth',
  'quota',
  'admin',
  'export',
  'support',
  'impersonation',
  'member',
  'onboarding',
  'import',
  'tenancy',
  'pos',
  'billing',
  'document',
  'notification',
  'operations',
  'organization',
  'system',
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export interface AuditEventInput {
  category: AuditCategory;
  action: string;
  organizationId?: string | null;
  user?: AuthenticatedUser | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  impersonatorUserId?: string | null;
  impersonationId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  correlationId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
  /** Set true for platform-admin or cross-org events inserted under admin RLS. */
  platformAdmin?: boolean;
  /** Optional transaction client when recording atomically inside a caller tx. */
  client?: pg.PoolClient;
}

export interface AuditLogEntry {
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
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AuditRetentionSummary extends EffectiveAuditRetention {
  systemRetentionDays: number;
  totalRows: number;
  estimatedBytes: number;
  oldestEntryAt: string | null;
}

export interface AuditLogListResponse extends PaginatedResult<AuditLogEntry> {
  retention: AuditRetentionSummary;
}

export type AuditRetentionPruneResult = {
  totalDeleted: number;
  orgRowsDeleted: number;
  systemRowsDeleted: number;
  batches: number;
  globalMaxDays: number;
  systemDays: number;
};
