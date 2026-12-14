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
    const exportsByKey = new Map<string, Record<string, unknown>>();
    const jobKeys = new Set<string>();
    const jobsByKey = new Map<
      string,
      { id: string; status: string; startedAt: Date }
    >();

    const db = {
      tenantQuery: vi
        .fn()
        .mockImplementation(
          async (_orgId: string, sql: string, params: unknown[] = []) => {
            if (sql.includes('DELETE FROM public.organization_exports')) {
              exportsByKey.delete(params[0] as string);
              return { rows: [] };
            }
            if (
              sql.includes('FROM public.organization_exports') &&
              sql.includes('idempotency_key = $1')
            ) {
              const found = exportsByKey.get(params[0] as string);
              return { rows: found ? [found] : [] };
            }
            if (sql.includes('INSERT INTO public.organization_exports')) {
              const [id, orgId, requestedBy, jobId, key, bucketName] =
                params as [string, string, string, string, string, string];
              if (!exportsByKey.has(key)) {
                exportsByKey.set(key, {
                  id,
                  organizationId: orgId,
                  requestedBy,
                  jobId,
                  idempotencyKey: key,
                  status: 'running',
                  bucketName,
                  objectPath: null,
                  byteSize: null,
                  rowCounts: {},
                  error: null,
                  createdAt: new Date('2026-12-13T12:00:00.000Z'),
                  completedAt: null,
                });
              }
              return { rows: [] };
            }
            if (sql.includes("SET status = 'succeeded'")) {
              const [id, objectPath, byteSize, rowCountsJson] = params as [
                string,
                string,
                number,
                string,
              ];
              for (const row of exportsByKey.values()) {
                if (row.id === id) {
                  row.status = 'succeeded';
                  row.objectPath = objectPath;
                  row.byteSize = byteSize;
                  row.rowCounts = JSON.parse(rowCountsJson);
                  row.completedAt = new Date('2026-12-13T12:00:02.000Z');
                }
              }
              return { rows: [] };
            }
            if (sql.includes("SET status = 'failed'")) {
              const [id, error] = params as [string, string];
              for (const row of exportsByKey.values()) {
                if (row.id === id) {
                  row.status = 'failed';
                  row.error = error;
                  row.completedAt = new Date('2026-12-13T12:00:02.000Z');
                }
              }
              return { rows: [] };
            }
            return { rows: [] };
          },
        ),
      tenantTransaction: vi
        .fn()
        .mockImplementation(
          async (orgId: string, fn: (c: unknown) => Promise<unknown>) => {
            const fakeClient = {
              query: vi.fn().mockImplementation(async (sql: string) => {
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

    return { service, db, exportsByKey, audit };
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
  });

  it('enforces daily idempotency per org+user+day and returns signed download URL', async () => {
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
      return {
        ok: true,
        status: 200,
        text: async () => '',
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const { service, db, audit } = setup();
    const first = await service.requestExport(ownerUser);
    expect(first.status).toBe('succeeded');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'export',
        action: 'export.completed',
        organizationId: 'org-a',
        resourceId: first.id,
      }),
    );
    expect(first.organizationId).toBe('org-a');
    expect(first.rowCounts.properties).toBe(1);
    expect(first.downloadUrl).toBe(
      'https://proj.supabase.co/storage/v1/object/sign/org-exports/org-a/exp.zip?token=abc',
    );
    expect(first.expiresInSeconds).toBe(3600);

    // Second request same day hits idempotency cache and does NOT re-extract DB
    const second = await service.requestExport(ownerUser);
    expect(second.id).toBe(first.id);
    expect(db.tenantTransaction).toHaveBeenCalledTimes(1);
  });

  it('degrades honestly when Supabase Storage bucket org-exports is absent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        text: async () => '{"error":"Bucket not found"}',
      }),
    );

    const { service, audit } = setup();
    const failed = await service.requestExport(ownerUser);
    expect(failed.status).toBe('failed');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'export',
        action: 'export.failed',
        organizationId: 'org-a',
        resourceId: failed.id,
      }),
    );
    expect(failed.error).toContain('Bucket not found');
    expect(failed.downloadUrl).toBeUndefined();
  });

  it('retries a failed same-day export instead of returning the failed record', async () => {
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

    const { service } = setup();
    const first = await service.requestExport(ownerUser);
    expect(first.status).toBe('failed');

    const second = await service.requestExport(ownerUser);
    expect(second.status).toBe('succeeded');
    expect(second.id).not.toBe(first.id);
    expect(uploadAttempts).toBe(2);
  });
});
