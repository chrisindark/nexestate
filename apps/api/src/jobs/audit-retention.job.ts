import { Injectable, OnModuleInit } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuditRetentionPruneResult } from '../audit/audit.types.js';
import { JobRunnerService } from './job-runner.service.js';

export const AUDIT_RETENTION_JOB = 'audit-log-retention';

/**
 * Daily scheduled cleanup of expired `audit_logs` rows according to the
 * global ceiling and per-organization tier/tenant retention policy (P2.1).
 */
@Injectable()
export class AuditRetentionJob implements OnModuleInit {
  constructor(
    private readonly runner: JobRunnerService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.runner.registerJob(AUDIT_RETENTION_JOB, () => this.execute());
  }

  execute(): Promise<AuditRetentionPruneResult> {
    return this.audit.pruneExpiredLogs();
  }
}
