import { describe, expect, it } from 'vitest';
import type { AppModuleKey, MemberScope } from '@/types';
import type { UserProfile } from '@/lib/user-api';
import {
  getDefaultLandingRoute,
  isRouteEnabled,
  ONBOARDING_PRESETS,
} from '@/lib/workspace-access';

function makeProfile(
  enabledModules: AppModuleKey[],
  overrides: Partial<UserProfile> = {},
): UserProfile {
  return {
    userId: 'user-1',
    organizationId: 'org-1',
    organizationName: 'Test workspace',
    email: 'owner@example.com',
    fullName: 'Test Owner',
    role: 'owner',
    isPrimaryOwner: true,
    enabledModules,
    onboardingPreset: null,
    onboardingCompleted: true,
    scopes: [],
    workspaces: [],
    isPlatformAdmin: false,
    ...overrides,
  };
}

describe('Workspace module access (UX layer)', () => {
  it('lands pos_only workspaces on local businesses and hides removed /pos routes', () => {
    const profile = makeProfile(['pos']);
    expect(getDefaultLandingRoute(profile)).toBe('/businesses');

    expect(isRouteEnabled(profile, '/pos')).toBe(false);
    expect(isRouteEnabled(profile, '/pos/checkout')).toBe(false);
    expect(isRouteEnabled(profile, '/businesses')).toBe(true);
    expect(isRouteEnabled(profile, '/dashboard')).toBe(false);
    expect(isRouteEnabled(profile, '/properties')).toBe(false);
    expect(isRouteEnabled(profile, '/properties/prop-1')).toBe(false);
    expect(isRouteEnabled(profile, '/tenants')).toBe(false);
    expect(isRouteEnabled(profile, '/leases')).toBe(false);
    expect(isRouteEnabled(profile, '/rent')).toBe(false);
    expect(isRouteEnabled(profile, '/finance')).toBe(false);
  });

  it('keeps shared and admin routes reachable regardless of modules', () => {
    const profile = makeProfile(['pos']);
    expect(isRouteEnabled(profile, '/settings')).toBe(true);
    expect(isRouteEnabled(profile, '/settings/profile')).toBe(true);
    expect(isRouteEnabled(profile, '/help')).toBe(true);
    expect(isRouteEnabled(profile, '/admin/accounts')).toBe(true);
  });

  it('lands rentals workspaces on the dashboard with tenancy enabled', () => {
    const profile = makeProfile(['properties', 'tenancy', 'finance']);
    expect(getDefaultLandingRoute(profile)).toBe('/dashboard');
    expect(isRouteEnabled(profile, '/properties')).toBe(true);
    expect(isRouteEnabled(profile, '/tenants')).toBe(true);
    expect(isRouteEnabled(profile, '/leases')).toBe(true);
    expect(isRouteEnabled(profile, '/rent')).toBe(true);
    expect(isRouteEnabled(profile, '/finance')).toBe(true);
    expect(isRouteEnabled(profile, '/pos')).toBe(false);
    expect(isRouteEnabled(profile, '/lodge')).toBe(false);
  });

  it('keeps the onboarding wizard reachable until setup is complete', () => {
    const profile = makeProfile(['pos'], { onboardingCompleted: false });
    expect(getDefaultLandingRoute(profile)).toBe('/dashboard');
    expect(isRouteEnabled(profile, '/dashboard')).toBe(true);
  });

  it('supports standalone lodge/dormitory workspaces', () => {
    const lodge = makeProfile(['lodge']);
    expect(getDefaultLandingRoute(lodge)).toBe('/lodge');
    expect(isRouteEnabled(lodge, '/lodge')).toBe(true);
    expect(isRouteEnabled(lodge, '/dormitory')).toBe(false);

    const dorm = makeProfile(['dormitory']);
    expect(getDefaultLandingRoute(dorm)).toBe('/dormitory');
    expect(isRouteEnabled(dorm, '/dormitory')).toBe(true);
  });

  it('falls back to a valid home for custom module sets without a dashboard', () => {
    const profile = makeProfile(['pos', 'finance']);
    expect(getDefaultLandingRoute(profile)).toBe('/dashboard');
    expect(isRouteEnabled(profile, '/dashboard')).toBe(true);
  });

  it('treats legacy profiles with no module list as fully enabled', () => {
    const profile = makeProfile([]);
    expect(getDefaultLandingRoute(profile)).toBe('/dashboard');
    expect(isRouteEnabled(profile, '/properties')).toBe(true);
    expect(isRouteEnabled(profile, '/pos')).toBe(false);
    expect(isRouteEnabled(profile, '/dormitory')).toBe(true);
  });

  it('exposes a hotel onboarding preset with hotel and finance modules', () => {
    const hotel = ONBOARDING_PRESETS.find((preset) => preset.preset === 'hotel');
    expect(hotel).toBeDefined();
    expect(hotel?.modules).toEqual(['hotel', 'finance']);
  });

  it('respects member scopes even when the module is enabled', () => {
    const scopes: MemberScope[] = [
      {
        id: 'scope-1',
        module: 'pos',
        scopeType: 'business',
        scopeId: 'biz-1',
        accessLevel: 'read',
      },
    ];
    const staff = makeProfile(['pos', 'lodge'], {
      role: 'staff',
      scopes,
    });
    expect(isRouteEnabled(staff, '/pos')).toBe(false);
    expect(isRouteEnabled(staff, '/lodge')).toBe(false);
  });
});
