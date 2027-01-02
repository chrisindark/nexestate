import { describe, expect, it } from 'vitest';
import type { AppModuleKey, MemberScope } from '@/types';
import type { UserProfile } from '@/lib/user-api';
import {
  getDefaultLandingRoute,
  hasModuleAccess,
  isPmsRouteEnabled,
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

  it('lands standalone lodge/dormitory workspaces on businesses and hides retired routes', () => {
    const lodge = makeProfile(['lodge']);
    expect(getDefaultLandingRoute(lodge)).toBe('/businesses');
    expect(isRouteEnabled(lodge, '/lodge')).toBe(false);
    expect(isRouteEnabled(lodge, '/lodge/123')).toBe(false);
    expect(isRouteEnabled(lodge, '/dormitory')).toBe(false);
    expect(isRouteEnabled(lodge, '/businesses')).toBe(true);

    const dorm = makeProfile(['dormitory']);
    expect(getDefaultLandingRoute(dorm)).toBe('/businesses');
    expect(isRouteEnabled(dorm, '/dormitory')).toBe(false);
    expect(isRouteEnabled(dorm, '/dormitory/123')).toBe(false);
    expect(isRouteEnabled(dorm, '/lodge')).toBe(false);
    expect(isRouteEnabled(dorm, '/businesses')).toBe(true);
  });

  it('treats all retired sibling-app routes as disabled in property-web', () => {
    const profile = makeProfile(['pos', 'lodge', 'dormitory', 'hotel', 'finance']);
    for (const path of ['/pos', '/pos/1', '/lodge', '/lodge/room-1', '/dormitory', '/dormitory/bed-1']) {
      expect(isRouteEnabled(profile, path), path).toBe(false);
    }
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
    expect(isRouteEnabled(profile, '/lodge')).toBe(false);
    expect(isRouteEnabled(profile, '/dormitory')).toBe(false);
  });

  it('exposes a hotel onboarding preset with hotel and finance modules', () => {
    const hotel = ONBOARDING_PRESETS.find((preset) => preset.preset === 'hotel');
    expect(hotel).toBeDefined();
    expect(hotel?.modules).toEqual(['hotel', 'finance']);
    expect(hotel?.modules).not.toContain('properties');
    expect(hotel?.needsBusinessName).toBe(true);
  });

  it('gates hotel module access for owners and scoped staff', () => {
    const hotelOwner = makeProfile(['hotel', 'finance']);
    expect(hasModuleAccess(hotelOwner, 'hotel', 'manage')).toBe(true);
    expect(hasModuleAccess(hotelOwner, 'lodge', 'read')).toBe(false);
    expect(isRouteEnabled(hotelOwner, '/hotel')).toBe(true);
    expect(isRouteEnabled(hotelOwner, '/hotel/rooms')).toBe(true);
    expect(isRouteEnabled(hotelOwner, '/lodge')).toBe(false);

    const hotelDesk = makeProfile(['hotel', 'finance'], {
      role: 'staff',
      scopes: [
        {
          id: 'scope-hotel',
          module: 'hotel',
          scopeType: 'business',
          scopeId: 'biz-hotel',
          accessLevel: 'operate',
        },
      ],
    });
    expect(
      hasModuleAccess(hotelDesk, 'hotel', 'operate', {
        businessId: 'biz-hotel',
      }),
    ).toBe(true);
    expect(
      hasModuleAccess(hotelDesk, 'hotel', 'operate', {
        businessId: 'biz-other',
      }),
    ).toBe(false);
    expect(hasModuleAccess(hotelDesk, 'hotel', 'manage')).toBe(false);
  });

  it('gates standalone PMS routes by hotel, lodge and dormitory modules', () => {
    const hotelOwner = makeProfile(['hotel', 'finance']);
    expect(isPmsRouteEnabled(hotelOwner, '/hotel')).toBe(true);
    expect(isPmsRouteEnabled(hotelOwner, '/hotel/front-desk')).toBe(true);
    expect(isPmsRouteEnabled(hotelOwner, '/stays')).toBe(true);
    expect(isPmsRouteEnabled(hotelOwner, '/lodge')).toBe(false);
    expect(isPmsRouteEnabled(hotelOwner, '/dormitory')).toBe(false);
    expect(isPmsRouteEnabled(hotelOwner, '/settings')).toBe(true);
    expect(isPmsRouteEnabled(hotelOwner, '/import')).toBe(true);

    const lodgeOwner = makeProfile(['lodge', 'finance']);
    expect(isPmsRouteEnabled(lodgeOwner, '/lodge')).toBe(true);
    expect(isPmsRouteEnabled(lodgeOwner, '/stays')).toBe(true);
    expect(isPmsRouteEnabled(lodgeOwner, '/hotel')).toBe(false);

    const hotelFrontDesk = makeProfile(['hotel', 'finance'], {
      role: 'staff',
      scopes: [
        {
          id: 'scope-hotel',
          module: 'hotel',
          scopeType: 'business',
          scopeId: 'biz-hotel',
          accessLevel: 'operate',
        },
      ],
    });
    expect(isPmsRouteEnabled(hotelFrontDesk, '/hotel')).toBe(true);
    expect(isPmsRouteEnabled(hotelFrontDesk, '/stays')).toBe(true);
    expect(isPmsRouteEnabled(hotelFrontDesk, '/import')).toBe(false);

    const hotelManager = makeProfile(['hotel', 'finance'], {
      role: 'manager',
      scopes: [
        {
          id: 'scope-hotel-mgr',
          module: 'hotel',
          scopeType: 'organization',
          scopeId: null,
          accessLevel: 'manage',
        },
      ],
    });
    expect(isPmsRouteEnabled(hotelManager, '/import')).toBe(true);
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
