import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { OrganizationsController } from './organizations.controller.js';
import type { OrganizationsService } from './organizations.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
  isPrimaryOwner: true,
};

const manager: AuthenticatedUser = {
  ...owner,
  userId: 'user-2',
  memberRole: 'manager',
  isPrimaryOwner: false,
  hideCostProfit: true,
};

const orgRow = {
  id: 'org-1',
  name: 'Acme Estates',
  defaultCurrency: 'INR',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
  enabledModules: ['properties', 'tenancy'],
  onboardingPreset: 'rentals',
  onboardingCompleted: true,
};

function setup(options: { rows?: unknown[]; existingBusiness?: boolean } = {}) {
  const db = {
    tenantQuery: vi.fn(async (_orgId: string, sql: string) => {
      if (sql.includes('FROM businesses')) {
        return {
          rows: options.existingBusiness ? [{ id: 'biz-existing' }] : [],
        };
      }
      if (sql.includes('INSERT INTO businesses')) {
        return { rows: [] };
      }
      return { rows: options.rows ?? [orgRow] };
    }),
  };
  const organizationsService = {
    updateOrganizationConfig: vi.fn(async () => undefined),
    getTaxProfile: vi.fn(async () => ({ taxRegistrationNumber: 'GSTIN1' })),
    updateTaxProfile: vi.fn(async () => ({
      taxRegistrationNumber: 'GSTIN2',
      taxStateName: 'West Bengal',
    })),
    getLocaleSettings: vi.fn(async () => ({
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
    })),
    updateLocaleSettings: vi.fn(async () => ({
      defaultCurrency: 'USD',
      timezone: 'UTC',
      locale: 'en-US',
    })),
    selfPurgeWorkspace: vi.fn(async () => ({ scheduled: true })),
  };
  const funnel = { recordMilestone: vi.fn(async () => undefined) };
  const audit = { record: vi.fn(async () => undefined) };
  const controller = new OrganizationsController(
    organizationsService as unknown as OrganizationsService,
    db as unknown as DatabaseService,
    funnel as unknown as FunnelService,
    audit as unknown as AuditService,
  );
  return { controller, db, organizationsService, funnel, audit };
}

describe('OrganizationsController.getCurrent', () => {
  it('returns defaults when no row exists and no user is attached', async () => {
    const { controller } = setup({ rows: [] });
    const result = await controller.getCurrent('org-1', undefined);

    expect(result).toMatchObject({
      id: 'org-1',
      name: 'My Property Portfolio',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
      role: 'owner',
      isPrimaryOwner: true,
      hideCostProfit: false,
      scopes: [],
    });
  });

  it('returns persisted organization settings and owner visibility', async () => {
    const { controller } = setup();
    const result = await controller.getCurrent('org-1', owner);

    expect(result).toMatchObject({
      id: 'org-1',
      name: 'Acme Estates',
      enabledModules: ['properties', 'tenancy'],
      onboardingPreset: 'rentals',
      onboardingCompleted: true,
      role: 'owner',
      hideCostProfit: false,
    });
  });

  it('honours hideCostProfit for non-owner members', async () => {
    const { controller } = setup();
    const result = await controller.getCurrent('org-1', manager);
    expect(result.hideCostProfit).toBe(true);
    expect(result.isPrimaryOwner).toBe(false);
  });
});

describe('OrganizationsController.updateModules', () => {
  it('forbids non-owners', async () => {
    const { controller, organizationsService } = setup();
    await expect(
      controller.updateModules('org-1', manager, {} as never),
    ).rejects.toThrow(ForbiddenException);
    expect(
      organizationsService.updateOrganizationConfig,
    ).not.toHaveBeenCalled();
  });

  it('ensures properties when tenancy is enabled and records milestones', async () => {
    const { controller, organizationsService, audit, funnel } = setup();

    await controller.updateModules('org-1', owner, {
      enabledModules: ['tenancy'],
      onboardingPreset: 'rentals',
      onboardingCompleted: true,
      name: 'Acme',
    });

    expect(organizationsService.updateOrganizationConfig).toHaveBeenCalledWith(
      'org-1',
      {
        name: 'Acme',
        enabledModules: ['tenancy', 'properties'],
        onboardingPreset: 'rentals',
        onboardingCompleted: true,
      },
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'organization.modules_updated' }),
    );
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'onboarding_completed',
      { actorUserId: 'user-1', metadata: { preset: 'rentals' } },
    );
  });

  it('does not record the completion milestone unless onboardingCompleted is true', async () => {
    const { controller, funnel } = setup();
    await controller.updateModules('org-1', owner, { name: 'Acme' } as never);
    expect(funnel.recordMilestone).not.toHaveBeenCalled();
  });
});

describe('OrganizationsController.completeOnboarding', () => {
  it('forbids non-owners', async () => {
    const { controller } = setup();
    await expect(
      controller.completeOnboarding('org-1', manager, {
        preset: 'pos_only',
      } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('provisions a default business for standalone presets', async () => {
    const { controller, db, funnel } = setup();

    const result = await controller.completeOnboarding('org-1', owner, {
      preset: 'lodge',
      organizationName: 'Hill Lodge',
    } as never);

    expect(result.createdBusinessId).toMatch(/^biz-/);
    expect(db.tenantQuery).toHaveBeenCalledWith(
      'org-1',
      expect.stringContaining('INSERT INTO businesses'),
      [result.createdBusinessId, 'org-1', 'Hill Lodge', 'lodge'],
    );
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'first_business_created',
      {
        actorUserId: 'user-1',
        metadata: {
          businessId: result.createdBusinessId,
          source: 'onboarding',
        },
      },
    );
  });

  it('uses preset-specific and explicit business types/names', async () => {
    for (const [preset, type, name] of [
      ['dormitory', 'dormitory', 'My Dormitory'],
      ['hotel', 'hotel', 'My Hotel'],
      ['pos_only', 'retail_fmcg', 'My Store'],
    ] as const) {
      const { controller, db } = setup();
      await controller.completeOnboarding('org-1', owner, {
        preset,
      } as never);
      const insertCall = db.tenantQuery.mock.calls.find((call) =>
        String(call[1]).includes('INSERT INTO businesses'),
      );
      expect(insertCall?.[2]).toEqual([
        expect.stringMatching(/^biz-/),
        'org-1',
        name,
        type,
      ]);
    }

    const explicit = setup();
    await explicit.controller.completeOnboarding('org-1', owner, {
      preset: 'pos_only',
      businessType: 'restaurant',
      businessName: ' Cafe ',
    } as never);
    const explicitCall = explicit.db.tenantQuery.mock.calls.find((call) =>
      String(call[1]).includes('INSERT INTO businesses'),
    );
    expect(explicitCall?.[2]).toEqual([
      expect.stringMatching(/^biz-/),
      'org-1',
      'Cafe',
      'restaurant',
    ]);
  });

  it('does not create a business when one already exists', async () => {
    const { controller, db } = setup({ existingBusiness: true });
    const result = await controller.completeOnboarding('org-1', owner, {
      preset: 'pos_only',
    } as never);

    expect(result.createdBusinessId).toBeNull();
    expect(
      db.tenantQuery.mock.calls.some((call) =>
        String(call[1]).includes('INSERT INTO businesses'),
      ),
    ).toBe(false);
  });

  it('does not create businesses for rental presets and always records completion', async () => {
    const { controller, db, funnel } = setup();
    const result = await controller.completeOnboarding('org-1', owner, {
      preset: 'rentals',
      extraModules: ['lodge'],
    } as never);

    expect(result.createdBusinessId).toBeNull();
    expect(
      db.tenantQuery.mock.calls.some((call) =>
        String(call[1]).includes('FROM businesses'),
      ),
    ).toBe(false);
    expect(funnel.recordMilestone).toHaveBeenLastCalledWith(
      'org-1',
      'onboarding_completed',
      { actorUserId: 'user-1', metadata: { preset: 'rentals' } },
    );
  });
});

describe('OrganizationsController settings endpoints', () => {
  it('delegates tax profile and locale reads', async () => {
    const { controller, organizationsService } = setup();
    await controller.getTaxProfile('org-1');
    await controller.getLocaleSettings('org-1');
    expect(organizationsService.getTaxProfile).toHaveBeenCalledWith('org-1');
    expect(organizationsService.getLocaleSettings).toHaveBeenCalledWith(
      'org-1',
    );
  });

  it('guards tax profile and locale updates to owners', async () => {
    const { controller, organizationsService } = setup();
    await expect(
      controller.updateTaxProfile('org-1', manager, {} as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.updateLocaleSettings('org-1', manager, {} as never),
    ).rejects.toThrow(ForbiddenException);
    expect(organizationsService.updateTaxProfile).not.toHaveBeenCalled();
    expect(organizationsService.updateLocaleSettings).not.toHaveBeenCalled();
  });

  it('updates tax profile and locale with audit metadata', async () => {
    const { controller, audit } = setup();
    const tax = await controller.updateTaxProfile('org-1', owner, {} as never);
    expect(tax.taxRegistrationNumber).toBe('GSTIN2');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'organization.tax_profile_updated' }),
    );

    const locale = await controller.updateLocaleSettings(
      'org-1',
      owner,
      {} as never,
    );
    expect(locale.defaultCurrency).toBe('USD');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'organization.locale_updated' }),
    );
  });

  it('delegates self purge to the service', async () => {
    const { controller, organizationsService } = setup();
    await expect(
      controller.selfPurgeWorkspace('org-1', owner, { confirm: true } as never),
    ).resolves.toEqual({ scheduled: true });
    expect(organizationsService.selfPurgeWorkspace).toHaveBeenCalledWith(
      'org-1',
      owner,
      { confirm: true },
    );
  });
});
