import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { TwoFactorService } from '../two-factor/two-factor.service.js';
import { OrganizationsService } from './organizations.service.js';

const primaryOwner: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
  isPrimaryOwner: true,
};

function setup() {
  const client = {
    query: vi.fn().mockResolvedValue({
      rows: [
        {
          deleted_organization_id: 'org-1',
          deleted_organization_name: 'Sunrise Homes',
          orphan_user_ids: ['user-owner'],
          storage_objects: [
            { bucketName: 'org-vault', objectPath: 'org-1/doc-1/kyc.pdf' },
          ],
        },
      ],
    }),
  };

  const db = {
    tenantQuery: vi.fn().mockImplementation(async (_orgId, sql: string) => {
      if (sql.includes('FROM public.organizations')) {
        return { rows: [{ id: 'org-1', name: 'Sunrise Homes' }] };
      }
      if (sql.includes('FROM public.organization_exports')) {
        return { rows: [{ id: 'exp-1', status: 'succeeded' }] };
      }
      return { rows: [] };
    }),
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };

  const config = {
    get: vi.fn((key: string) => {
      if (key === 'platform') return { adminUserIds: ['admin-1'] };
      if (key === 'auth') {
        return {
          supabaseUrl: 'https://proj.supabase.co',
          secretKey: 'sb_secret_test',
        };
      }
      return undefined;
    }),
  };

  const twoFactor = {
    verifyStepUpCode: vi.fn().mockResolvedValue({ method: 'totp' }),
  };

  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  };

  const service = new OrganizationsService(
    db as unknown as DatabaseService,
    config as unknown as AppConfigService,
    twoFactor as unknown as TwoFactorService,
    audit as unknown as AuditService,
  );

  return { service, db, client, twoFactor, audit };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OrganizationsService (Slice 4D + P1.2 self-purge)', () => {
  it('rejects GSTIN with invalid mod-36 check digit in updateTaxProfile', async () => {
    const { service } = setup();
    await expect(
      service.updateTaxProfile('org-1', {
        taxRegistrationNumber: '29AABCU9603R1ZM',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('guards selfPurgeWorkspace against impersonation, secondary owners, missing ack, and name mismatch', async () => {
    const { service } = setup();

    await expect(
      service.selfPurgeWorkspace('org-1', undefined, {
        confirmOrganizationName: 'Sunrise Homes',
        acknowledgeBackupDownloaded: true,
        totpCode: '123456',
      }),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      service.selfPurgeWorkspace(
        'org-1',
        {
          ...primaryOwner,
          impersonation: {
            id: 'imp-1',
            actorUserId: 'admin-1',
            subjectUserId: 'user-owner',
          },
        },
        {
          confirmOrganizationName: 'Sunrise Homes',
          acknowledgeBackupDownloaded: true,
          totpCode: '123456',
        },
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.selfPurgeWorkspace(
        'org-1',
        { ...primaryOwner, isPrimaryOwner: false },
        {
          confirmOrganizationName: 'Sunrise Homes',
          acknowledgeBackupDownloaded: true,
          totpCode: '123456',
        },
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.selfPurgeWorkspace('org-1', primaryOwner, {
        confirmOrganizationName: 'Sunrise Homes',
        acknowledgeBackupDownloaded: false,
        totpCode: '123456',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.selfPurgeWorkspace('org-1', primaryOwner, {
        confirmOrganizationName: 'Wrong Name',
        acknowledgeBackupDownloaded: true,
        totpCode: '123456',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('executes DB purge, records platform-level audit, and cleans storage objects', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
    });
    vi.stubGlobal('fetch', fetchMock);

    const { service, client, twoFactor, audit } = setup();
    const res = await service.selfPurgeWorkspace('org-1', primaryOwner, {
      confirmOrganizationName: 'Sunrise Homes',
      acknowledgeBackupDownloaded: true,
      backupExportId: 'exp-1',
      totpCode: '123456',
      deleteAuthUserIfOrphan: false,
    });

    expect(twoFactor.verifyStepUpCode).toHaveBeenCalledWith(
      primaryOwner,
      '123456',
      undefined,
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('public.owner_purge_organization_workspace'),
      ['user-owner', 'org-1', ['admin-1']],
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'organization',
        action: 'organization.self_purged',
        organizationId: null,
        resourceId: 'org-1',
        metadata: expect.objectContaining({
          subscriptionCancellation: 'not_applicable',
        }),
      }),
    );
    expect(res.storageObjectsDeleted).toBe(1);
    expect(res.authAccountDeleted).toBe(false);
    expect(res.subscriptionCancellation).toBe('not_applicable');
  });

  it('validates timezone and currency in updateLocaleSettings', async () => {
    const { service } = setup();
    await expect(
      service.updateLocaleSettings('org-1', { timezone: 'Asia/Kolkata' }),
    ).resolves.toBeDefined();
    await expect(
      service.updateLocaleSettings('org-1', { timezone: 'Mars/Olympus' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updateLocaleSettings('org-1', { defaultCurrency: '12A' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.updateLocaleSettings('org-1', { locale: 'english' }),
    ).rejects.toThrow(BadRequestException);
  });
});
