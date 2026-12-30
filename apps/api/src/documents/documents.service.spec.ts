import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import { QuotaExceededException } from '../quotas/quota-exceeded.exception.js';
import { QuotasService } from '../quotas/quotas.service.js';
import { DocumentsService } from './documents.service.js';

const OWNER_USER: AuthenticatedUser = {
  userId: 'user-owner-1',
  organizationId: 'org-1',
  email: 'owner@nexestate.in',
  fullName: 'Founder',
  role: 'owner',
  memberRole: 'owner',
  enabledModules: ['properties', 'tenancy', 'lodge', 'pos', 'finance'],
};

const POS_OPERATOR: AuthenticatedUser = {
  userId: 'user-pos-1',
  organizationId: 'org-1',
  email: 'cashier@nexestate.in',
  fullName: 'Cashier',
  role: 'member',
  memberRole: 'staff',
  enabledModules: ['pos'],
  scopes: [
    {
      id: 'scp-1',
      module: 'pos',
      scopeType: 'organization',
      scopeId: null,
      accessLevel: 'operate',
    },
  ],
};

const POS_OPERATOR_2: AuthenticatedUser = {
  ...POS_OPERATOR,
  userId: 'user-pos-2',
  email: 'cashier2@nexestate.in',
};

const DORM_BIZ_A_MANAGER: AuthenticatedUser = {
  userId: 'user-dorm-a',
  organizationId: 'org-1',
  email: 'dorma@nexestate.in',
  fullName: 'Dorm A Manager',
  role: 'member',
  memberRole: 'staff',
  enabledModules: ['dormitory'],
  scopes: [
    {
      id: 'scp-dorm-a',
      module: 'dormitory',
      scopeType: 'business',
      scopeId: 'biz-a',
      accessLevel: 'manage',
    },
  ],
};

function createHarness(opts?: {
  storageConfigured?: boolean;
  storedObjectBytes?: number | null;
  storedMimeType?: string;
  usedStorageBytes?: number;
  plan?: 'free' | 'starter' | 'pro';
  dormAllocations?: Array<{
    residentId: string;
    allocationId: string;
    businessId: string | null;
    propertyId: string | null;
  }>;
}) {
  const docs: Array<Record<string, unknown>> = [];
  const auditEvents: Array<Record<string, unknown>> = [];
  const usedBytes = opts?.usedStorageBytes ?? 0;

  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (sql.includes('FROM organizations')) {
        return {
          rows: [
            {
              plan: opts?.plan ?? 'free',
              propertyPlan: opts?.plan ?? 'free',
              posPlan: opts?.plan ?? 'free',
              billingExempt: false,
            },
          ],
        };
      }
      if (
        sql.includes('FROM public.documents') &&
        sql.includes('SUM(byte_size)')
      ) {
        const activeSum = docs
          .filter((d) => d.status === 'active' || d.status === 'pending_upload')
          .reduce((acc, d) => acc + Number(d.byte_size ?? 0), 0);
        return { rows: [{ usedBytes: usedBytes + activeSum }] };
      }
      if (
        sql.includes('FROM public.tenants') ||
        sql.includes('FROM public.leases') ||
        sql.includes('FROM public.support_tickets') ||
        sql.includes('FROM public.vendor_bills')
      ) {
        return { rows: [{ id: params[1] }] };
      }
      if (sql.includes('FROM public.dorm_residents')) {
        return { rows: [{ id: params[1] }] };
      }
      if (sql.includes('FROM public.dorm_allocations')) {
        const ids = Array.isArray(params[1]) ? (params[1] as string[]) : [];
        return {
          rows: (opts?.dormAllocations ?? []).filter(
            (a) => ids.includes(a.residentId) || ids.includes(a.allocationId),
          ),
        };
      }
      if (sql.includes('INSERT INTO public.documents')) {
        const [
          id,
          organizationId,
          entityType,
          entityId,
          category,
          title,
          fileName,
          mimeType,
          byteSize,
          bucketName,
          objectPath,
          uploadedBy,
          notes,
        ] = params;
        const row = {
          id,
          organization_id: organizationId,
          entity_type: entityType,
          entity_id: entityId,
          category,
          title,
          file_name: fileName,
          mime_type: mimeType,
          byte_size: byteSize,
          sha256: null,
          bucket_name: bucketName,
          object_path: objectPath,
          status: 'pending_upload',
          uploaded_by: uploadedBy,
          notes,
          created_at: '2026-12-17T09:00:00.000Z',
          updated_at: '2026-12-17T09:00:00.000Z',
        };
        docs.push(row);
        return { rows: [row] };
      }
      if (
        sql.includes('FROM public.documents') &&
        sql.includes('WHERE organization_id = $1 AND id = $2')
      ) {
        const found = docs.find((d) => d.id === params[1]);
        return { rows: found ? [found] : [] };
      }
      if (
        sql.includes('UPDATE public.documents') &&
        sql.includes("SET status = 'active'")
      ) {
        const found = docs.find((d) => d.id === params[1])!;
        found.status = 'active';
        found.byte_size = params[2];
        found.sha256 = params[3] ?? null;
        return { rows: [found] };
      }
      if (
        sql.includes('UPDATE public.documents') &&
        sql.includes("SET status = 'deleted'")
      ) {
        const found = docs.find((d) => d.id === params[1])!;
        found.status = 'deleted';
        return { rows: [found] };
      }
      if (
        sql.includes('FROM public.documents') &&
        sql.includes("entity_type = 'support_ticket'")
      ) {
        return {
          rows: docs.filter(
            (d) =>
              d.entity_type === 'support_ticket' &&
              d.entity_id === params[0] &&
              d.status === 'active',
          ),
        };
      }
      if (sql.includes('FROM public.documents')) {
        return { rows: docs.filter((d) => d.status === 'active') };
      }
      return { rows: [] };
    }),
  };

  const db = {
    tenantQuery: vi.fn(
      async (_orgId: string, sql: string, params?: unknown[]) =>
        client.query(sql, params),
    ),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
    userContextQuery: vi.fn(
      async (_ctx: unknown, sql: string, params?: unknown[]) =>
        client.query(sql, params),
    ),
  } as unknown as DatabaseService;

  const quotas = new QuotasService(db);
  const config = {
    get: vi.fn(() =>
      opts?.storageConfigured === false
        ? { supabaseUrl: undefined, secretKey: undefined }
        : {
            supabaseUrl: 'https://demo.supabase.co',
            secretKey: 'test-service-key',
          },
    ),
  } as unknown as AppConfigService;

  const audit = {
    record: vi.fn(async (event: Record<string, unknown>) => {
      auditEvents.push(event);
    }),
  } as unknown as AuditService;

  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/object/upload/sign/org-vault/')) {
      return new Response(
        JSON.stringify({
          url: '/object/upload/sign/org-vault/signed-path?token=up1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/object/info/org-vault/')) {
      if (opts?.storedObjectBytes === null) {
        return new Response('Not found', { status: 404 });
      }
      const ext = url.split('.').pop()?.toLowerCase().split('?')[0] ?? '';
      const mimeByExt: Record<string, string> = {
        pdf: 'application/pdf',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
        csv: 'text/csv',
        txt: 'text/plain',
      };
      return new Response(
        JSON.stringify({
          metadata: {
            size: opts?.storedObjectBytes ?? 2048,
            mimetype:
              opts?.storedMimeType ?? mimeByExt[ext] ?? 'application/pdf',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/object/org-vault/') && init?.method !== 'DELETE') {
      const size = opts?.storedObjectBytes ?? 2048;
      return new Response(Buffer.alloc(size, 'x'), { status: 200 });
    }
    if (url.includes('/object/sign/org-vault/')) {
      return new Response(
        JSON.stringify({
          signedURL: '/object/sign/org-vault/signed-dl?token=dl1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (init?.method === 'DELETE' && url.includes('/object/org-vault/')) {
      return new Response(JSON.stringify({ message: 'Deleted' }), {
        status: 200,
      });
    }
    return new Response('Unexpected fetch', { status: 500 });
  });

  vi.stubGlobal('fetch', fetchMock);
  const service = new DocumentsService(db, quotas, config, audit);
  return { service, docs, auditEvents, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DocumentsService (P2.4 Document Vault)', () => {
  it('completes presign -> confirm -> download -> delete with org-scoped paths and audits', async () => {
    const { service, docs, auditEvents, fetchMock } = createHarness({
      storedObjectBytes: 4096,
    });

    const intent = await service.createUploadIntent(OWNER_USER, {
      entityType: 'tenant_kyc',
      entityId: 'ten-1',
      category: 'aadhaar_kyc',
      title: 'Government ID Card - Ramesh',
      fileName: '../../secret/ramesh id?.pdf',
      mimeType: 'application/pdf',
      byteSize: 4096,
    });

    expect(intent.uploadUrl).toBe(
      'https://demo.supabase.co/storage/v1/object/upload/sign/org-vault/signed-path?token=up1',
    );
    expect(intent.document.fileName).toBe('ramesh_id_.pdf');
    expect(docs[0].object_path).toMatch(
      /^org-1\/doc-[a-f0-9]+\/ramesh_id_\.pdf$/,
    );

    const active = await service.confirmUpload(OWNER_USER, intent.document.id, {
      sha256: 'a'.repeat(64),
    });
    expect(active.status).toBe('active');
    expect(active.byteSize).toBe(4096);
    // Stored digest is computed server-side from the object bytes, never
    // the client-supplied value.
    expect(active.sha256).toBe(
      createHash('sha256').update(Buffer.alloc(4096, 'x')).digest('hex'),
    );
    expect(active.sha256).not.toBe('a'.repeat(64));
    expect(auditEvents[0].action).toBe('document.uploaded');

    const dl = await service.getDownloadUrl(OWNER_USER, intent.document.id);
    expect(dl.downloadUrl).toBe(
      'https://demo.supabase.co/storage/v1/object/sign/org-vault/signed-dl?token=dl1',
    );
    expect(auditEvents[1].action).toBe('document.downloaded');

    const del = await service.deleteDocument(OWNER_USER, intent.document.id);
    expect(del.deleted).toBe(true);
    expect(auditEvents[2].action).toBe('document.deleted');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/storage/v1/object/org-vault/org-1/'),
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('rejects uploads exceeding storageMb quota before signing Storage URLs', async () => {
    const { service, fetchMock } = createHarness({
      plan: 'free', // 100 MB cap
      usedStorageBytes: 99 * 1024 * 1024,
    });

    await expect(
      service.createUploadIntent(OWNER_USER, {
        entityType: 'lease',
        entityId: 'lse-1',
        category: 'signed_agreement',
        title: 'Signed Lease PDF',
        fileName: 'lease.pdf',
        mimeType: 'application/pdf',
        byteSize: 2 * 1024 * 1024,
      }),
    ).rejects.toBeInstanceOf(QuotaExceededException);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('blocks confirm if object is missing in Storage and degrades cleanly without keys', async () => {
    const missingObj = createHarness({ storedObjectBytes: null });
    const intent = await missingObj.service.createUploadIntent(OWNER_USER, {
      entityType: 'general',
      category: 'other',
      title: 'Receipt',
      fileName: 'rcpt.png',
      mimeType: 'image/png',
      byteSize: 1024,
    });
    await expect(
      missingObj.service.confirmUpload(OWNER_USER, intent.document.id),
    ).rejects.toBeInstanceOf(BadRequestException);

    const noStorage = createHarness({ storageConfigured: false });
    await expect(
      noStorage.service.createUploadIntent(OWNER_USER, {
        entityType: 'general',
        category: 'other',
        title: 'Doc',
        fileName: 'doc.pdf',
        mimeType: 'application/pdf',
        byteSize: 1024,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('enforces entity RBAC for scoped POS members and allows support screenshots for admin', async () => {
    const { service } = createHarness({ storedObjectBytes: 1024 });

    await expect(
      service.createUploadIntent(POS_OPERATOR, {
        entityType: 'tenant_kyc',
        entityId: 'ten-1',
        category: 'aadhaar_kyc',
        title: 'Blocked KYC',
        fileName: 'kyc.pdf',
        mimeType: 'application/pdf',
        byteSize: 1024,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const ticketIntent = await service.createUploadIntent(POS_OPERATOR, {
      entityType: 'support_ticket',
      entityId: 'tkt-1',
      category: 'screenshot',
      title: 'Checkout error screenshot',
      fileName: 'err.png',
      mimeType: 'image/png',
      byteSize: 1024,
    });
    await service.confirmUpload(POS_OPERATOR, ticketIntent.document.id);

    const adminShots = await service.listSupportScreenshotsForAdmin('tkt-1');
    expect(adminShots).toHaveLength(1);
    expect(adminShots[0].downloadUrl).toContain('signed-dl');
  });

  it('keeps support screenshots private to their uploader within the org', async () => {
    const { service } = createHarness({ storedObjectBytes: 1024 });

    const intent = await service.createUploadIntent(POS_OPERATOR, {
      entityType: 'support_ticket',
      entityId: 'tkt-1',
      category: 'screenshot',
      title: 'Private screenshot',
      fileName: 'err.png',
      mimeType: 'image/png',
      byteSize: 1024,
    });
    await service.confirmUpload(POS_OPERATOR, intent.document.id);

    // The uploader can list and download their own screenshot.
    const ownList = await service.listDocuments(POS_OPERATOR, {
      entityType: 'support_ticket',
      entityId: 'tkt-1',
    });
    expect(ownList).toHaveLength(1);
    const ownDl = await service.getDownloadUrl(
      POS_OPERATOR,
      intent.document.id,
    );
    expect(ownDl.downloadUrl).toContain('signed-dl');

    // Another member of the same org can neither list nor download it.
    const otherList = await service.listDocuments(POS_OPERATOR_2, {
      entityType: 'support_ticket',
      entityId: 'tkt-1',
    });
    expect(otherList).toEqual([]);
    await expect(
      service.getDownloadUrl(POS_OPERATOR_2, intent.document.id),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.deleteDocument(POS_OPERATOR_2, intent.document.id),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // The org owner still sees it.
    const ownerList = await service.listDocuments(OWNER_USER, {
      entityType: 'support_ticket',
      entityId: 'tkt-1',
    });
    expect(ownerList).toHaveLength(1);
  });

  it('rejects confirm when stored content type differs from the declared type', async () => {
    const { service } = createHarness({
      storedObjectBytes: 1024,
      storedMimeType: 'image/png',
    });
    const intent = await service.createUploadIntent(OWNER_USER, {
      entityType: 'general',
      category: 'other',
      title: 'Declared PDF',
      fileName: 'doc.pdf',
      mimeType: 'application/pdf',
      byteSize: 1024,
    });
    await expect(
      service.confirmUpload(OWNER_USER, intent.document.id),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('scopes dorm_resident_id documents to the resident allocation business/property scope', async () => {
    const { service } = createHarness({
      storedObjectBytes: 1024,
      dormAllocations: [
        {
          residentId: 'dres-a',
          allocationId: 'dalc-a',
          businessId: 'biz-a',
          propertyId: 'prop-a',
        },
        {
          residentId: 'dres-b',
          allocationId: 'dalc-b',
          businessId: 'biz-b',
          propertyId: 'prop-b',
        },
      ],
    });

    const intentA = await service.createUploadIntent(OWNER_USER, {
      entityType: 'dorm_resident_id',
      entityId: 'dres-a',
      category: 'aadhaar_kyc',
      title: 'Resident A ID',
      fileName: 'a.pdf',
      mimeType: 'application/pdf',
      byteSize: 1024,
    });
    await service.confirmUpload(OWNER_USER, intentA.document.id);
    const intentB = await service.createUploadIntent(OWNER_USER, {
      entityType: 'dorm_resident_id',
      entityId: 'dres-b',
      category: 'aadhaar_kyc',
      title: 'Resident B ID',
      fileName: 'b.pdf',
      mimeType: 'application/pdf',
      byteSize: 1024,
    });
    await service.confirmUpload(OWNER_USER, intentB.document.id);

    const visible = await service.listDocuments(DORM_BIZ_A_MANAGER, {
      entityType: 'dorm_resident_id',
    });
    expect(visible.map((d) => d.entityId)).toEqual(['dres-a']);
    await expect(
      service.getDownloadUrl(DORM_BIZ_A_MANAGER, intentB.document.id),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.createUploadIntent(DORM_BIZ_A_MANAGER, {
        entityType: 'dorm_resident_id',
        entityId: 'dres-b',
        category: 'aadhaar_kyc',
        title: 'Out-of-scope Resident B ID',
        fileName: 'b2.pdf',
        mimeType: 'application/pdf',
        byteSize: 1024,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows non-owner members to upload general documents', async () => {
    const { service } = createHarness({ storedObjectBytes: 1024 });
    const intent = await service.createUploadIntent(POS_OPERATOR, {
      entityType: 'general',
      category: 'other',
      title: 'Counter note scan',
      fileName: 'note.pdf',
      mimeType: 'application/pdf',
      byteSize: 1024,
    });
    const active = await service.confirmUpload(
      POS_OPERATOR,
      intent.document.id,
    );
    expect(active.status).toBe('active');
    const del = await service.deleteDocument(POS_OPERATOR, intent.document.id);
    expect(del.deleted).toBe(true);
  });
});
