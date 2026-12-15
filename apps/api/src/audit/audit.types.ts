import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';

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
  'pos',
  'billing',
  'document',
  'notification',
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
