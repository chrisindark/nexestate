import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ForbiddenException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import { JobRunnerService } from '../jobs/job-runner.service.js';
import type { PlatformAccessService } from '../platform-access/platform-access.service.js';
import { rowsToCsv } from './export-csv.util.js';
import { ExportsService } from './exports.service.js';
import { createZipArchive } from './zip.util.js';

const ownerUser: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-a',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
  isPrimaryOwner: true,
};

const staffUser: AuthenticatedUser = {
  ...ownerUser,
  userId: 'user-staff',
  memberRole: 'staff',
  isPrimaryOwner: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('zip & CSV export utilities', () => {
  it('escapes commas, quotes, newlines, dates, and objects in CSV', () => {
    const csv = rowsToCsv([
      {
        id: '1',
        name: 'Shop "G-01", Ground',
        notes: 'line1\nline2',
        meta: { floor: 1 },
        created_at: new Date('2026-12-13T00:00:00.000Z'),
      },
    ]);

    expect(csv).toContain('"Shop ""G-01"", Ground"');
    expect(csv).toContain('"line1\nline2"');
    expect(csv).toContain('"{""floor"":1}"');
    expect(csv).toContain('2026-12-13T00:00:00.000Z');
  });

  it('neutralizes spreadsheet formula injection in text cells but not numbers', () => {
    const csv = rowsToCsv([
      { label: '=2+5+cmd', handle: '@SUM(A1:A9)', balance: -2500 },
    ]);
    expect(csv).toContain("'=2+5+cmd");
    expect(csv).toContain("'@SUM(A1:A9)");
    expect(csv).toContain(',-2500');
  });

  it('creates a valid PKZIP archive verifiable by unzip/python zipfile', () => {
    const buf = createZipArchive([
      { name: 'manifest.json', data: '{"exportId":"exp-1"}' },
      { name: 'json/organizations.json', data: '[{"id":"org-a"}]' },
      { name: 'csv/organizations.csv', data: 'id\r\norg-a\r\n' },
    ]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-zip-test-'));
    const zipPath = path.join(tmpDir, 'test.zip');
    try {
      fs.writeFileSync(zipPath, buf);
      const out = execFileSync('python3', [
        '-c',
        `import zipfile, sys; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(','.join(z.namelist()))`,
        zipPath,
      ]);
      expect(out.toString('utf8').trim()).toBe(
        'manifest.json,json/organizations.json,csv/organizations.csv',
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('ExportsService', () => {
  function setup(options: { isPlatformAdmin?: boolean } = {}) {
    const exportsById = new Map<string, Record<string, unknown>>();
    const jobKeys = new Set<string>();
    const jobsByKey = new Map<
      string,
      { id: string; status: string; startedAt: Date }
    >();
    const executedSql: string[] = [];

    const db = {
      tenantQuery: vi
        .fn()
        .mockImplementation(
          async (_orgId: string, sql: string, params: unknown[] = []) => {
            if (sql.includes('DELETE FROM public.organization_exports')) {
              const key = params[0] as string;
              for (const [id, row] of exportsById.entries()) {
                if (row.idempotencyKey === key) exportsById.delete(id);
              }
              return { rows: [], rowCount: 1 };
            }
            if (
              sql.includes('FROM public.organization_exports') &&
              sql.includes('idempotency_key = $1')
            ) {
              const key = params[0] as string;
              const found = [...exportsById.values()].find(
                (r) => r.idempotencyKey === key,
              );
              return {
                rows: found ? [{ ...found }] : [],
                rowCount: found ? 1 : 0,
              };
            }
            if (
              sql.includes('FROM public.organization_exports') &&
              sql.includes('WHERE id = $1 AND organization_id = $2')
            ) {
              const [id, orgId] = params as [string, string];
              const found = exportsById.get(id);
              if (found && found.organizationId === orgId) {
                return { rows: [{ ...found }], rowCount: 1 };
              }
              return { rows: [], rowCount: 0 };
            }
            if (sql.includes('INSERT INTO public.organization_exports')) {
              const [id, orgId, requestedBy, key, bucketName, totalTables] =
                params as [string, string, string, string, string, number];
              const existing = [...exportsById.values()].find(
                (r) => r.idempotencyKey === key,
              );
              if (existing) {
                return { rows: [], rowCount: 0 };
              }
              const row: Record<string, unknown> = {
                id,
                organizationId: orgId,
                requestedBy,
                jobId: null,
                idempotencyKey: key,
                status: 'pending',
                bucketName,
                objectPath: null,
                byteSize: null,
                rowCounts: {},
                error: null,
                progressTables: 0,
                totalTables,
                attempts: 0,
                startedAt: null,
                downloadedAt: null,
                createdAt: new Date('2026-12-13T12:00:00.000Z'),
                completedAt: null,
              };
              exportsById.set(id, row);
              return { rows: [{ ...row }], rowCount: 1 };
            }
            if (sql.includes('SET job_id = $2')) {
              const [id, jobId] = params as [string, string];
              const row = exportsById.get(id);
              if (row) row.jobId = jobId;
              return { rows: [], rowCount: row ? 1 : 0 };
            }
            if (sql.includes("SET status = 'running'")) {
              const [id, orgId, maxAttempts] = params as [
                string,
                string,
                number,
              ];
              const row = exportsById.get(id);
              if (
                row &&
                row.organizationId === orgId &&
                Number(row.attempts ?? 0) < maxAttempts &&
                row.status === 'pending'
              ) {
                row.status = 'running';
                row.startedAt = new Date('2026-12-13T12:00:01.000Z');
                row.attempts = Number(row.attempts ?? 0) + 1;
                row.error = null;
                return { rows: [{ id }], rowCount: 1 };
              }
              return { rows: [], rowCount: 0 };
            }
            if (sql.includes('SET progress_tables = $2')) {
              const [id, progress, total] = params as [string, number, number];
              const row = exportsById.get(id);
              if (row) {
                row.progressTables = progress;
                row.totalTables = total;
              }
              return { rows: [], rowCount: 1 };
            }
            if (sql.includes("SET status = 'succeeded'")) {
              const [id, objectPath, byteSize, rowCountsJson, totalTables] =
                params as [string, string, number, string, number];
              const row = exportsById.get(id);
              if (row) {
                row.status = 'succeeded';
                row.objectPath = objectPath;
                row.byteSize = byteSize;
                row.rowCounts = JSON.parse(rowCountsJson);
                row.progressTables = totalTables;
                row.totalTables = totalTables;
                row.completedAt = new Date('2026-12-13T12:00:02.000Z');
              }
              return { rows: [], rowCount: 1 };
            }
            if (sql.includes('SET status = CASE')) {
              const [id, error, limit] = params as [string, string, number];
              const row = exportsById.get(id);
              if (row) {
                const exhausted = Number(row.attempts ?? 0) >= Number(limit);
                row.status = exhausted ? 'failed' : 'pending';
                row.error = error;
                row.completedAt = exhausted
                  ? new Date('2026-12-13T12:00:02.000Z')
                  : null;
              }
              return { rows: [], rowCount: 1 };
            }
            if (sql.includes("SET status = 'failed'")) {
              const [id, error] = params as [string, string];
              const row = exportsById.get(id);
              if (row) {
                row.status = 'failed';
                row.error = error;
                row.completedAt = new Date('2026-12-13T12:00:02.000Z');
              }
              return { rows: [], rowCount: 1 };
            }
            if (sql.includes('SET downloaded_at = CURRENT_TIMESTAMP')) {
              const [id] = params as [string];
              const row = exportsById.get(id);
              const ts = new Date('2026-12-13T12:05:00.000Z');
              if (row) row.downloadedAt = ts;
              return { rows: [{ downloadedAt: ts }], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
          },
        ),
      tenantTransaction: vi
        .fn()
        .mockImplementation(
          async (orgId: string, fn: (c: unknown) => Promise<unknown>) => {
            const fakeClient = {
              query: vi.fn().mockImplementation(async (sql: string) => {
                executedSql.push(sql);
                if (sql.includes('FROM public.organizations')) {
                  return { rows: [{ id: orgId, name: 'Org A' }] };
                }
                if (sql.includes('FROM public.organization_members')) {
                  return {
                    rows: [
                      {
                        id: 'm-1',
                        organization_id: orgId,
                        user_id: 'user-owner',
                      },
                    ],
                  };
                }
                if (sql.includes('FROM public.properties')) {
                  return {
                    rows: [
                      { id: 'prop-a', organization_id: orgId, name: 'Sunrise' },
                    ],
                  };
                }
                return { rows: [] };
              }),
            };
            return fn(fakeClient);
          },
        ),
      userContextQuery: vi
        .fn()
        .mockImplementation(
          async (_ctx, sql: string, params: unknown[] = []) => {
            if (sql.includes('INSERT INTO public.jobs')) {
              const key = params[2] as string;
              if (jobKeys.has(key)) return { rows: [] };
              jobKeys.add(key);
              jobsByKey.set(key, {
                id: params[0] as string,
                status: 'running',
                startedAt: new Date(),
              });
              return { rows: [{ id: params[0] }] };
            }
            if (
              sql.includes('FROM public.jobs') &&
              sql.includes('idempotency_key = $1')
            ) {
              const found = jobsByKey.get(params[0] as string);
              return { rows: found ? [{ ...found }] : [] };
            }
            if (sql.includes('UPDATE public.jobs')) {
              const id = params[0] as string;
              const job = Array.from(jobsByKey.values()).find(
                (j) => j.id === id,
              );
              if (!job) return { rows: [] };
              if (sql.includes("SET status = 'running'")) {
                job.status = 'running';
                job.startedAt = new Date();
                return { rows: [{ id }] };
              }
              if (sql.includes("SET status = 'succeeded'"))
                job.status = 'succeeded';
              if (sql.includes("SET status = 'failed'")) job.status = 'failed';
              return { rows: [] };
            }
            if (sql.includes('FROM public.account_approvals')) {
              return {
                rows: [
                  {
                    user_id: 'user-owner',
                    preferred_organization_id: 'org-a',
                    email: 'owner@example.com',
                    status: 'approved',
                  },
                ],
              };
            }
            return { rows: [] };
          },
        ),
    };

    const config = {
      get: vi.fn((key: string) => {
        if (key === 'auth') {
          return {
            supabaseUrl: 'https://proj.supabase.co',
            secretKey: 'sb_secret_test',
          };
        }
        return undefined;
      }),
    };

    const platformAccess = {
      isPlatformAdmin: vi
        .fn()
        .mockResolvedValue(Boolean(options.isPlatformAdmin)),
    };

    const audit = {
      record: vi.fn().mockResolvedValue(undefined),
    };
    const jobRunner = new JobRunnerService(db as unknown as DatabaseService);
    const service = new ExportsService(
      db as unknown as DatabaseService,
      config as unknown as AppConfigService,
      jobRunner,
      platformAccess as unknown as PlatformAccessService,
      audit as unknown as AuditService,
    );

    return { service, db, exportsById, audit, executedSql };
  }

  it('forbids non-owner workspace members from requesting or viewing exports', async () => {
    const { service } = setup();
    await expect(service.requestExport(staffUser)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.listExports(staffUser)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.getExport(staffUser, 'exp-1')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.triggerExportProcessing(staffUser, 'exp-1'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('queues async export immediately as pending and finishes when processed', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/storage/v1/object/sign/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            signedURL: '/object/sign/org-exports/org-a/exp.zip?token=abc',
          }),
        };
      }
      return { ok: true, status: 200, text: async () => '' };
    });
    vi.stubGlobal('fetch', fetchMock);

    const { service, audit, executedSql } = setup();
    const queued = await service.requestExport(ownerUser, { mode: 'async' });
    expect(queued.status).toBe('pending');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'export',
        action: 'export.queued',
        resourceId: queued.id,
      }),
    );

    const finished = await service.triggerExportProcessing(
      ownerUser,
      queued.id,
    );
    expect(finished.status).toBe('succeeded');
    expect(finished.rowCounts.properties).toBe(1);
    expect(finished.rowCounts.pos_cashiers).toBe(0);
    expect(finished.rowCounts.audit_logs).toBe(0);
    expect(finished.downloadUrl).toContain('org-exports/org-a/exp.zip');

    // Never export cashier PIN hashes
    const cashierSql = executedSql.find((s) =>
      s.includes('FROM public.pos_cashiers'),
    );
    expect(cashierSql).toBeDefined();
    expect(cashierSql).not.toContain('pin_hash');
    expect(cashierSql).not.toContain('pin_fingerprint');

    // Download flag stamps downloadedAt
    const downloaded = await service.getExport(ownerUser, queued.id, {
      markDownloaded: true,
    });
    expect(downloaded.downloadedAt).toBeTruthy();
  });

  it('enforces daily idempotency in sync mode, supports force refresh, and retries failed exports', async () => {
    let uploadAttempts = 0;
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/storage/v1/object/sign/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            signedURL: '/object/sign/org-exports/org-a/exp.zip?token=abc',
          }),
        };
      }
      uploadAttempts += 1;
      if (uploadAttempts === 1) {
        return {
          ok: false,
          status: 404,
          text: async () => '{"error":"Bucket not found"}',
        };
      }
      return { ok: true, status: 200, text: async () => '' };
    });
    vi.stubGlobal('fetch', fetchMock);

    const { service, db } = setup();
    const failed = await service.requestExport(ownerUser, { mode: 'sync' });
    expect(failed.status).toBe('failed');
    expect(failed.error).toContain('Bucket not found');

    const retried = await service.requestExport(ownerUser, { mode: 'sync' });
    expect(retried.status).toBe('succeeded');
    expect(retried.id).not.toBe(failed.id);

    const cached = await service.requestExport(ownerUser, { mode: 'sync' });
    expect(cached.id).toBe(retried.id);
    expect(db.tenantTransaction).toHaveBeenCalledTimes(2);

    const forced = await service.requestExport(ownerUser, {
      mode: 'sync',
      force: true,
    });
    expect(forced.status).toBe('succeeded');
    expect(forced.id).not.toBe(retried.id);
  });

  it('requeues an async export after a transient failure and succeeds on retry', async () => {
    let uploadAttempts = 0;
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/storage/v1/object/sign/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            signedURL: '/object/sign/org-exports/org-a/exp.zip?token=abc',
          }),
        };
      }
      uploadAttempts += 1;
      if (uploadAttempts === 1) {
        return {
          ok: false,
          status: 500,
          text: async () => '{"error":"boom"}',
        };
      }
      return { ok: true, status: 200, text: async () => '' };
    });
    vi.stubGlobal('fetch', fetchMock);

    const { service } = setup();
    const queued = await service.requestExport(ownerUser, { mode: 'async' });
    expect(queued.status).toBe('pending');

    const first = await service.triggerExportProcessing(ownerUser, queued.id);
    expect(first.status).toBe('pending');
    expect(first.error).toContain('HTTP 500');
    expect(first.attempts).toBe(1);

    const second = await service.triggerExportProcessing(ownerUser, queued.id);
    expect(second.status).toBe('succeeded');
    expect(second.attempts).toBe(2);
  });
});
