import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { TwoFactorService } from '../two-factor/two-factor.service.js';
import { OrganizationsService } from './organizations.service.js';

const supabase = vi.hoisted(() => ({ deleteUser: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: { admin: { deleteUser: supabase.deleteUser } },
  })),
}));

const owner: AuthenticatedUser = {
  userId: 'user-owner',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
  isPrimaryOwner: true,
};

interface State {
  workspaces: Record<string, unknown>[];
  scopes: Record<string, unknown>[];
  invitationRows: Record<string, unknown>[];
  orgRows: Record<string, unknown>[];
  exportRows: Record<string, unknown>[];
  purgeRows: Record<string, unknown>[];
  taxRow: Record<string, unknown>[];
  localeRow: Record<string, unknown>[];
  profileRows: Record<string, unknown>[];
  authCfg: Record<string, unknown> | undefined;
  platformCfg: Record<string, unknown> | undefined;
  appCfg: Record<string, unknown>;
  authEnabled: boolean;
}

function makeState(): State {
  return {
    workspaces: [],
    scopes: [],
    invitationRows: [],
    orgRows: [{ id: 'org-1', name: 'Sunrise Homes' }],
    exportRows: [],
    purgeRows: [],
    taxRow: [],
    localeRow: [],
    profileRows: [],
    authCfg: {
      supabaseUrl: 'https://proj.supabase.co',
      secretKey: 'sb_secret',
    },
    platformCfg: { adminUserIds: ['admin-1'] },
    appCfg: { isProduction: false },
    authEnabled: false,
  };
}

function setup(
  options: {
    state?: State;
    audit?: boolean;
    twoFactor?: boolean;
  } = {},
) {
  const state = options.state ?? makeState();
  const client = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('owner_purge_organization_workspace')) {
        return { rows: state.purgeRows };
      }
      if (sql.includes('is_primary_owner = TRUE')) {
        return { rows: [{ id: 'member-existing' }] };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, _params: unknown[] = []) => {
      if (sql.includes('FROM public.organizations WHERE id = $1')) {
        return { rows: state.orgRows };
      }
      if (sql.includes('FROM public.organization_exports')) {
        return { rows: state.exportRows };
      }
      if (sql.includes('tax_registration_number')) {
        return { rows: state.taxRow };
      }
      if (sql.includes('default_currency')) {
        return { rows: state.localeRow };
      }
      if (sql.includes('AS "organizationName"')) {
        return { rows: state.profileRows };
      }
      return { rows: [] };
    },
  );
  const userContextQuery = vi.fn(
    async (_ctx: unknown, sql: string, _params: unknown[] = []) => {
      if (sql.includes('FROM organization_invitations')) {
        return { rows: state.invitationRows };
      }
      if (sql.includes('FROM organization_members')) {
        return { rows: state.workspaces };
      }
      if (sql.includes('FROM member_scopes')) {
        return { rows: state.scopes };
      }
      return { rows: [] };
    },
  );
  const db = {
    tenantQuery,
    userContextQuery,
    tenantTransaction: vi.fn(
      async (_orgId: string, fn: (c: typeof client) => Promise<unknown>) =>
        fn(client),
    ),
  };
  const config = {
    get: vi.fn((key: string) => {
      if (key === 'app') return state.appCfg;
      if (key === 'auth.enabled') return state.authEnabled;
      if (key === 'auth') return state.authCfg;
      if (key === 'platform') return state.platformCfg;
      return undefined;
    }),
  };
  const audit = options.audit
    ? { record: vi.fn(async () => undefined) }
    : undefined;
  const twoFactor = options.twoFactor
    ? { verifyStepUpCode: vi.fn(async () => ({ method: 'totp' })) }
    : undefined;
  const service = new OrganizationsService(
    db as unknown as DatabaseService,
    config as unknown as AppConfigService,
    twoFactor as unknown as TwoFactorService | undefined,
    audit as unknown as AuditService | undefined,
  );
  return { service, db, client, config, audit, twoFactor, state };
}

afterEach(() => {
  vi.unstubAllGlobals();
  supabase.deleteUser.mockReset();
});

describe('OrganizationsService lifecycle and workspace resolution', () => {
  it('skips seeding in production or when auth is enabled and seeds otherwise', async () => {
    const skippedState = makeState();
    skippedState.authEnabled = true;
    const skipped = setup({ state: skippedState });
    await skipped.service.onModuleInit();
    expect(skipped.db.tenantQuery).not.toHaveBeenCalled();

    const state = makeState();
    state.appCfg = { isProduction: true };
    const prod = setup({ state });
    await prod.service.onModuleInit();
    expect(prod.db.tenantQuery).not.toHaveBeenCalled();

    const dev = setup();
    await dev.service.onModuleInit();
    expect(dev.db.tenantQuery).toHaveBeenCalledWith(
      'org-default',
      expect.stringContaining('INSERT INTO organizations'),
      ['org-default', 'My Property Portfolio'],
    );
  });

  it('warns when default organization seeding fails', async () => {
    const dev = setup();
    dev.db.tenantQuery.mockRejectedValueOnce(new Error('boom'));
    await expect(dev.service.onModuleInit()).resolves.toBeUndefined();
  });

  it('seeds an owner member as primary only when none exists', async () => {
    const { service, db, client } = setup();
    await service.ensureOwnerMember({
      organizationId: 'org-1',
      organizationName: 'Org',
      userId: 'user-2',
    });
    const insertMember = client.query.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO organization_members'),
    );
    expect(insertMember?.[1]).toEqual(
      expect.arrayContaining(['org-1', 'user-2', null, null, false]),
    );

    const fresh = setup();
    fresh.client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('is_primary_owner = TRUE')) return { rows: [] };
      return { rows: [], rowCount: 1 };
    });
    await fresh.service.ensureOwnerMember({
      organizationId: 'org-1',
      organizationName: 'Org',
      userId: 'user-1',
      email: 'a@b.c',
      fullName: 'Asha',
    });
    const primaryInsert = fresh.client.query.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO organization_members'),
    );
    expect(primaryInsert?.[1]).toEqual(
      expect.arrayContaining(['org-1', 'user-1', 'a@b.c', 'Asha', true]),
    );
    expect(db.tenantTransaction).toHaveBeenCalled();
  });

  it('lists workspaces with scopes, module normalization, and cost visibility', async () => {
    const state = makeState();
    state.workspaces = [
      {
        memberId: 'm-1',
        organizationId: 'org-1',
        organizationName: 'Org One',
        role: 'owner',
        isPrimaryOwner: true,
        enabledModules: ['pos', 'invalid'],
        onboardingPreset: 'full',
        onboardingCompleted: true,
        hideCostProfit: true,
      },
      {
        memberId: 'm-2',
        organizationId: 'org-2',
        organizationName: 'Org Two',
        role: 'staff',
        isPrimaryOwner: false,
        enabledModules: 'not-array',
        onboardingPreset: null,
        onboardingCompleted: false,
        hideCostProfit: true,
      },
    ];
    state.scopes = [
      {
        id: 'sc-1',
        memberId: 'm-1',
        module: 'pos',
        scopeType: 'property',
        scopeId: 'prop-1',
        accessLevel: 'full',
      },
    ];
    const { service } = setup({ state });

    const workspaces = await service.listUserWorkspaces('user-1', 'a@b.c');
    expect(workspaces).toHaveLength(2);
    expect(workspaces[0]).toMatchObject({
      organizationId: 'org-1',
      isPrimaryOwner: true,
      hideCostProfit: false,
      scopes: [
        {
          id: 'sc-1',
          module: 'pos',
          scopeType: 'property',
          scopeId: 'prop-1',
          accessLevel: 'full',
        },
      ],
    });
    expect(workspaces[1]).toMatchObject({
      isPrimaryOwner: false,
      hideCostProfit: true,
      enabledModules: expect.any(Array),
      scopes: [],
    });

    state.workspaces = [];
    await expect(service.listUserWorkspaces('user-1')).resolves.toEqual([]);
  });

  it('resolves existing workspaces and handles requested workspace access', async () => {
    const state = makeState();
    state.workspaces = [
      {
        memberId: 'm-1',
        organizationId: 'org-1',
        organizationName: 'Org One',
        role: 'owner',
        isPrimaryOwner: true,
        enabledModules: [],
        onboardingPreset: null,
        onboardingCompleted: false,
      },
      {
        memberId: 'm-2',
        organizationId: 'org-2',
        organizationName: 'Org Two',
        role: 'staff',
        isPrimaryOwner: false,
        enabledModules: [],
        onboardingPreset: null,
        onboardingCompleted: false,
      },
    ];
    const { service } = setup({ state });

    await expect(
      service.resolveUserWorkspace({
        userId: 'user-1',
        fallbackOrgId: 'org-1',
      }),
    ).resolves.toMatchObject({ organizationId: 'org-1' });

    await expect(
      service.resolveUserWorkspace({
        userId: 'user-1',
        fallbackOrgId: 'org-1',
        requestedOrgId: 'org-2',
      }),
    ).resolves.toMatchObject({ organizationId: 'org-2' });

    await expect(
      service.resolveUserWorkspace({
        userId: 'user-1',
        fallbackOrgId: 'org-1',
        requestedOrgId: 'org-3',
      }),
    ).rejects.toThrow(ForbiddenException);

    // fallback to first workspace when fallback org not among memberships
    await expect(
      service.resolveUserWorkspace({
        userId: 'user-1',
        fallbackOrgId: 'org-x',
      }),
    ).resolves.toMatchObject({ organizationId: 'org-1' });
  });

  it('provisions workspaces with labels, skipProvision, pending invites, and forbidden orgs', async () => {
    const skip = setup();
    await expect(
      skip.service.resolveUserWorkspace({
        userId: 'user-1',
        fallbackOrgId: 'org-1',
        skipProvision: true,
      }),
    ).resolves.toBeUndefined();

    const forbidden = setup();
    await expect(
      forbidden.service.resolveUserWorkspace({
        userId: 'user-1',
        fallbackOrgId: 'org-1',
        requestedOrgId: 'org-2',
      }),
    ).rejects.toThrow(ForbiddenException);

    const pendingState = makeState();
    pendingState.invitationRows = [{ id: 'inv-1' }];
    const pending = setup({ state: pendingState });
    await expect(
      pending.service.resolveUserWorkspace({
        userId: 'user-1',
        email: 'invited@example.com',
        fallbackOrgId: 'org-1',
      }),
    ).resolves.toBeUndefined();

    // Provision each label variation: fullName, email local part, fallback
    for (const [fullName, email, expectedName] of [
      ['Asha Rao', 'a@b.c', "Asha Rao's Portfolio"],
      [null, 'asha@b.c', "asha's Portfolio"],
      [null, null, 'My Property Portfolio'],
    ] as const) {
      const state = makeState();
      const svc = setup({ state });
      let calls = 0;
      svc.db.userContextQuery.mockImplementation(async (_ctx, sql) => {
        if (sql.includes('FROM organization_invitations')) return { rows: [] };
        if (sql.includes('FROM member_scopes')) return { rows: [] };
        calls += 1;
        if (calls === 1) return { rows: [] };
        return {
          rows: [
            {
              memberId: 'm-1',
              organizationId: 'org-1',
              organizationName: expectedName,
              role: 'owner',
              isPrimaryOwner: true,
              enabledModules: [],
              onboardingPreset: null,
              onboardingCompleted: false,
            },
          ],
        };
      });
      await expect(
        svc.service.resolveUserWorkspace({
          userId: 'user-1',
          email: email ?? undefined,
          fullName: fullName ?? undefined,
          fallbackOrgId: 'org-1',
        }),
      ).resolves.toMatchObject({ organizationId: 'org-1' });
      const insertOrg = svc.client.query.mock.calls.find((c) =>
        String(c[0]).includes('INSERT INTO organizations'),
      );
      expect(insertOrg?.[1]).toEqual(['org-1', expectedName]);
    }
  });
});

describe('OrganizationsService configuration and settings', () => {
  it('updates organization config fields and ignores empty updates', async () => {
    const { service, db } = setup();
    await service.updateOrganizationConfig('org-1', {
      name: ' New ',
      enabledModules: ['pos', 'invalid-module' as never],
      onboardingPreset: 'full',
      onboardingCompleted: true,
    });
    const call = db.tenantQuery.mock.calls.at(-1);
    expect(String(call?.[1])).toContain('enabled_modules = $2::jsonb');
    expect(call?.[2]).toEqual(['New', '["pos"]', 'full', true, 'org-1']);

    const before = db.tenantQuery.mock.calls.length;
    await service.updateOrganizationConfig('org-1', {});
    expect(db.tenantQuery).toHaveBeenCalledTimes(before);
  });

  it('returns default tax profile fields when missing and maps rows', async () => {
    const state = makeState();
    const { service } = setup({ state });
    await expect(service.getTaxProfile('org-1')).resolves.toEqual({
      organizationId: 'org-1',
      organizationName: 'Workspace',
      taxRegistrationNumber: null,
      taxLegalName: null,
      taxAddress: null,
      taxStateName: null,
    });

    state.taxRow = [
      {
        organizationId: 'org-1',
        organizationName: 'Sunrise',
        taxRegistrationNumber: '29AABCU9603R1ZJ',
        taxLegalName: 'Sunrise Pvt',
        taxAddress: 'Street',
        taxStateName: 'Karnataka',
      },
    ];
    await expect(service.getTaxProfile('org-1')).resolves.toMatchObject({
      organizationName: 'Sunrise',
      taxRegistrationNumber: '29AABCU9603R1ZJ',
    });
  });

  it('validates and updates tax profiles', async () => {
    const { service, db } = setup();
    await expect(
      service.updateTaxProfile('org-1', { taxRegistrationNumber: 'BAD!' }),
    ).rejects.toThrow(/6-32 uppercase/);
    await expect(
      service.updateTaxProfile('org-1', {
        taxRegistrationNumber: '29AABCU9603R1ZZ',
      }),
    ).rejects.toThrow(/check-digit/);

    await service.updateTaxProfile('org-1', {
      taxRegistrationNumber: ' 29aabcu9603r1zj ',
      taxLegalName: ' Sunrise ',
      taxAddress: '  ',
      taxStateName: ' Karnataka ',
    });
    const call = db.tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('UPDATE public.organizations'),
    );
    expect(call?.[2]).toEqual([
      '29AABCU9603R1ZJ',
      'Sunrise',
      null,
      'Karnataka',
      'org-1',
    ]);

    const before = db.tenantQuery.mock.calls.length;
    await service.updateTaxProfile('org-1', {});
    expect(db.tenantQuery.mock.calls.length).toBe(before + 1);
  });

  it('validates locale settings and returns defaults when missing', async () => {
    const state = makeState();
    const { service, db } = setup({ state });
    await expect(service.getLocaleSettings('org-1')).resolves.toEqual({
      organizationId: 'org-1',
      organizationName: 'Workspace',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
    });

    state.localeRow = [
      {
        organizationId: 'org-1',
        organizationName: 'Sunrise',
        defaultCurrency: 'USD',
        timezone: 'UTC',
        locale: 'en-US',
      },
    ];
    await expect(service.getLocaleSettings('org-1')).resolves.toMatchObject({
      defaultCurrency: 'USD',
      timezone: 'UTC',
      locale: 'en-US',
    });

    await expect(
      service.updateLocaleSettings('org-1', { timezone: '  ' }),
    ).rejects.toThrow(/Timezone cannot be empty/);
    await expect(
      service.updateLocaleSettings('org-1', { defaultCurrency: 'rupee' }),
    ).rejects.toThrow(/3-letter ISO-4217/);
    await expect(
      service.updateLocaleSettings('org-1', { locale: 'en_US' }),
    ).rejects.toThrow(/BCP-47/);

    await service.updateLocaleSettings('org-1', {
      defaultCurrency: ' usd ',
      timezone: ' Asia/Kolkata ',
      locale: 'en-US',
    });
    const call = db.tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('UPDATE public.organizations'),
    );
    expect(call?.[2]).toEqual(['USD', 'Asia/Kolkata', 'en-US', 'org-1']);
  });

  it('returns membership profile or undefined', async () => {
    const state = makeState();
    const { service } = setup({ state });
    await expect(
      service.getMembershipProfile('org-1', 'user-1'),
    ).resolves.toBeUndefined();

    state.profileRows = [{ organizationName: 'Sunrise', memberRole: 'owner' }];
    await expect(
      service.getMembershipProfile('org-1', 'user-1'),
    ).resolves.toEqual({ organizationName: 'Sunrise', memberRole: 'owner' });
  });
});

describe('OrganizationsService selfPurgeWorkspace coverage', () => {
  const dto = {
    confirmOrganizationName: 'Sunrise Homes',
    acknowledgeBackupDownloaded: true,
    totpCode: '123456',
  };

  function purgeState() {
    const state = makeState();
    state.purgeRows = [
      {
        deleted_organization_id: 'org-1',
        deleted_organization_name: 'Sunrise Homes',
        orphan_user_ids: ['user-owner'],
        storage_objects: [{ bucketName: 'b', objectPath: 'p' }],
      },
    ];
    return state;
  }

  it('rejects missing org, bad backup export, missing 2FA, and step-up failures', async () => {
    const noOrg = setup({ state: purgeState() });
    noOrg.state.orgRows = [];
    await expect(
      noOrg.service.selfPurgeWorkspace('org-1', owner, dto),
    ).rejects.toThrow(NotFoundException);

    const badExport = setup({ state: purgeState() });
    badExport.state.exportRows = [];
    await expect(
      badExport.service.selfPurgeWorkspace('org-1', owner, {
        ...dto,
        backupExportId: ' exp-1 ',
      }),
    ).rejects.toThrow(/backup export was not found/);

    const pendingExport = setup({ state: purgeState() });
    pendingExport.state.exportRows = [{ id: 'exp-1', status: 'running' }];
    await expect(
      pendingExport.service.selfPurgeWorkspace('org-1', owner, {
        ...dto,
        backupExportId: 'exp-1',
      }),
    ).rejects.toThrow(/has not completed/);

    const noTwoFactor = setup({ state: purgeState() });
    await expect(
      noTwoFactor.service.selfPurgeWorkspace('org-1', owner, dto),
    ).rejects.toThrow(ServiceUnavailableException);

    const badStepUp = setup({ state: purgeState(), twoFactor: true });
    badStepUp.twoFactor!.verifyStepUpCode.mockRejectedValueOnce(
      new BadRequestException('bad code'),
    );
    await expect(
      badStepUp.service.selfPurgeWorkspace('org-1', owner, dto),
    ).rejects.toThrow(BadRequestException);
  });

  it('purges with succeeded export, audit disabled, and auth deletion warnings', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => '',
      }),
    );
    const state = purgeState();
    state.exportRows = [{ id: 'exp-1', status: 'succeeded' }];
    supabase.deleteUser.mockResolvedValueOnce({});
    const { service } = setup({ state, twoFactor: true });

    const res = await service.selfPurgeWorkspace('org-1', owner, {
      ...dto,
      backupExportId: 'exp-1',
      reason: '  closing ',
      deleteAuthUserIfOrphan: true,
    });
    expect(res).toMatchObject({
      purgedOrganizationId: 'org-1',
      purgedOrganizationName: 'Sunrise Homes',
      storageObjectsAttempted: 1,
      storageObjectsDeleted: 1,
      authAccountDeleted: true,
      authAccountWarning: null,
    });
    expect(supabase.deleteUser).toHaveBeenCalledWith('user-owner');
  });

  it('warns when supabase config is missing and handles auth delete error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'failure',
      }),
    );
    const missingConfig = setup({ state: purgeState(), twoFactor: true });
    missingConfig.state.authCfg = {};
    const res = await missingConfig.service.selfPurgeWorkspace('org-1', owner, {
      ...dto,
      deleteAuthUserIfOrphan: true,
    });
    expect(res.authAccountDeleted).toBe(false);
    expect(res.authAccountWarning).toContain('not configured');
    expect(res.storageWarnings.length).toBeGreaterThan(0);

    const failingDelete = setup({ state: purgeState(), twoFactor: true });
    supabase.deleteUser.mockRejectedValueOnce(new Error('auth down'));
    const failed = await failingDelete.service.selfPurgeWorkspace(
      'org-1',
      owner,
      { ...dto, deleteAuthUserIfOrphan: true },
    );
    expect(failed.authAccountDeleted).toBe(false);
    expect(failed.authAccountWarning).toBe('auth down');
  });

  it('handles empty purge result, non-array payload fields, and missing org row', async () => {
    const missing = setup({ state: purgeState(), twoFactor: true });
    missing.state.purgeRows = [];
    await expect(
      missing.service.selfPurgeWorkspace('org-1', owner, dto),
    ).rejects.toThrow(NotFoundException);

    const weird = setup({ state: purgeState(), twoFactor: true });
    weird.state.purgeRows = [
      {
        deleted_organization_id: 'org-1',
        deleted_organization_name: 'Sunrise Homes',
        orphan_user_ids: null,
        storage_objects: 'not-array',
      },
    ];
    weird.client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('owner_purge_organization_workspace')) {
        return { rows: weird.state.purgeRows };
      }
      return { rows: [] };
    });
    const res = await weird.service.selfPurgeWorkspace('org-1', owner, {
      ...dto,
      deleteAuthUserIfOrphan: true,
    });
    expect(res.storageObjectsAttempted).toBe(0);
    expect(res.authAccountDeleted).toBe(false);
  });
});
