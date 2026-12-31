import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { OrganizationsService } from '../organizations/organizations.service.js';
import type { PlatformAccessService } from '../platform-access/platform-access.service.js';
import { UserController } from './user.controller.js';

const baseUser: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup(
  options: {
    workspaces?: Array<Record<string, unknown>>;
    workspacesError?: boolean;
    profile?: Record<string, unknown> | null;
    profileError?: boolean;
    isPlatformAdmin?: boolean;
  } = {},
) {
  const organizations = {
    listUserWorkspaces: vi.fn(async () => {
      if (options.workspacesError) throw new Error('workspaces down');
      return options.workspaces ?? [];
    }),
    getMembershipProfile: vi.fn(async () => {
      if (options.profileError) throw new Error('profile down');
      return options.profile ?? null;
    }),
  };
  const platformAccess = {
    isPlatformAdmin: vi.fn(async () => options.isPlatformAdmin ?? false),
  };
  const controller = new UserController(
    organizations as unknown as OrganizationsService,
    platformAccess as unknown as PlatformAccessService,
  );
  return { controller, organizations, platformAccess };
}

describe('UserController.getProfile', () => {
  it('returns fields from the active workspace', async () => {
    const { controller } = setup({
      workspaces: [
        {
          organizationId: 'org-2',
          organizationName: 'Other Org',
          role: 'manager',
          isPrimaryOwner: false,
          enabledModules: ['properties'],
          onboardingPreset: 'rentals',
          onboardingCompleted: true,
          hideCostProfit: true,
          scopes: [],
        },
        {
          organizationId: 'org-1',
          organizationName: 'Acme Estates',
          role: 'manager',
          isPrimaryOwner: false,
          enabledModules: ['properties', 'finance'],
          onboardingPreset: 'rentals',
          onboardingCompleted: true,
          hideCostProfit: true,
          scopes: [],
        },
      ],
      isPlatformAdmin: true,
    });

    const result = await controller.getProfile(baseUser);

    expect(result).toMatchObject({
      userId: 'user-1',
      organizationId: 'org-1',
      organizationName: 'Acme Estates',
      role: 'manager',
      isPrimaryOwner: false,
      enabledModules: ['properties', 'finance'],
      hideCostProfit: true,
      isPlatformAdmin: true,
    });
  });

  it('forces hideCostProfit false for owners and falls back to first workspace', async () => {
    const { controller } = setup({
      workspaces: [
        {
          organizationId: 'org-9',
          organizationName: 'First Org',
          role: 'owner',
          isPrimaryOwner: true,
          enabledModules: [],
          onboardingPreset: null,
          onboardingCompleted: false,
          hideCostProfit: true,
          scopes: [],
        },
      ],
    });

    const result = await controller.getProfile(baseUser);
    expect(result.organizationId).toBe('org-9');
    expect(result.organizationName).toBe('First Org');
    expect(result.hideCostProfit).toBe(false);
  });

  it('falls back to defaults and membership profile when workspaces are empty', async () => {
    const { controller } = setup({
      profile: {
        organizationName: 'Profile Org',
        memberRole: 'partner',
      },
    });

    const result = await controller.getProfile(baseUser);

    expect(result).toMatchObject({
      organizationId: 'org-1',
      organizationName: 'Profile Org',
      role: 'partner',
      onboardingPreset: null,
      onboardingCompleted: false,
      workspaces: [],
      isPlatformAdmin: false,
    });
  });

  it('falls back gracefully when workspace and profile lookups fail', async () => {
    const first = setup({ workspacesError: true, profileError: true });
    const result = await first.controller.getProfile(baseUser);

    expect(result).toMatchObject({
      organizationName: 'My Property Portfolio',
      role: 'owner',
      isPlatformAdmin: false,
    });

    const second = setup({ workspacesError: true, profile: null });
    const defaults = await second.controller.getProfile({
      ...baseUser,
      memberRole: undefined,
      isPrimaryOwner: undefined,
      hideCostProfit: false,
      scopes: [],
    });
    expect(defaults.role).toBe('authenticated');
    expect(defaults.isPrimaryOwner).toBe(true);
    expect(defaults.hideCostProfit).toBe(false);
  });

  it('uses existing user fields for missing workspace attributes', async () => {
    const { controller } = setup({
      workspaces: [
        {
          organizationId: 'org-1',
          organizationName: 'Acme',
          role: 'manager',
          isPrimaryOwner: undefined,
          enabledModules: undefined,
          onboardingPreset: undefined,
          onboardingCompleted: undefined,
          hideCostProfit: undefined,
          scopes: undefined,
        },
      ],
    });

    const result = await controller.getProfile({
      ...baseUser,
      memberRole: 'manager',
      isPrimaryOwner: true,
      hideCostProfit: true,
      scopes: [],
    });
    expect(result.isPrimaryOwner).toBe(true);
    expect(result.hideCostProfit).toBe(true);
    expect(result.scopes).toEqual([]);
  });
});
