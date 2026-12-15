import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/context/auth-context', () => ({
  useAuth: () => ({
    user: null,
    profile: {
      role: 'owner',
      organizationName: 'Indiranagar Mart',
      onboardingCompleted: false,
      enabledModules: ['pos'],
      scopes: [],
    },
    refreshProfile: vi.fn(),
  }),
}));

vi.mock('@/components/ui', async () => {
  const actual = await vi.importActual<typeof import('@nexestate/ui')>('@nexestate/ui');
  return {
    ...actual,
    useToast: () => ({
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    }),
  };
});

import PosLandingPage from '@/app/page';
import { PosOnboardingGate } from '@/components/PosOnboardingGate';
import { buildContentSecurityPolicy } from '@/lib/csp';
import { getSafeNextPath } from '@/lib/safe-next';
import {
  getDefaultLandingRoute,
  hasBusinessManageAccess,
  isPosRouteEnabled,
} from '@/lib/workspace-access';
import { POS_PROTECTED_PREFIXES, proxy } from '@/proxy';
import { PERMISSIONS_POLICY } from '../../next.config';

describe('apps/pos-web core contracts', () => {
  it('protects all POS app routes via Next 16 proxy.ts', () => {
    expect(typeof proxy).toBe('function');
    expect(POS_PROTECTED_PREFIXES).toEqual([
      '/pos',
      '/checkout',
      '/shops',
      '/import',
      '/settings',
    ]);
  });

  it('preserves camera=(self) Permissions-Policy and strict CSP framing rules', () => {
    expect(PERMISSIONS_POLICY).toContain('camera=(self)');
    const csp = buildContentSecurityPolicy({
      apiUrl: 'https://api.nexestate.example',
      supabaseUrl: 'https://proj.supabase.co',
      proxyApi: true,
      isDevelopment: false,
    });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://proj.supabase.co');
  });

  it('defaults post-login next path safely to /pos and blocks open redirects', () => {
    expect(getDefaultLandingRoute()).toBe('/pos');
    expect(getSafeNextPath(null)).toBe('/pos');
    expect(getSafeNextPath('/checkout?businessId=biz-1')).toBe('/checkout?businessId=biz-1');
    expect(getSafeNextPath('//evil.example')).toBe('/pos');
    expect(getSafeNextPath('https://evil.example/steal')).toBe('/pos');
  });

  it('enforces pos:manage vs pos:operate permissions across routes', () => {
    const cashier = {
      role: 'staff',
      enabledModules: ['pos'],
      scopes: [
        {
          scopeType: 'business',
          scopeId: 'biz-1',
          module: 'pos',
          accessLevel: 'operate',
        },
      ],
    } as never;

    expect(isPosRouteEnabled(cashier, '/pos')).toBe(true);
    expect(isPosRouteEnabled(cashier, '/checkout')).toBe(true);
    expect(isPosRouteEnabled(cashier, '/import')).toBe(false);
    expect(hasBusinessManageAccess(cashier, 'biz-1')).toBe(false);

    const manager = {
      role: 'manager',
      enabledModules: ['pos'],
      scopes: [
        {
          scopeType: 'organization',
          scopeId: null,
          module: 'pos',
          accessLevel: 'manage',
        },
      ],
    } as never;

    expect(isPosRouteEnabled(manager, '/import')).toBe(true);
    expect(hasBusinessManageAccess(manager)).toBe(true);

    const financeManager = {
      role: 'staff',
      enabledModules: ['finance'],
      scopes: [
        {
          scopeType: 'organization',
          scopeId: null,
          module: 'finance',
          accessLevel: 'manage',
        },
      ],
    } as never;
    expect(hasBusinessManageAccess(financeManager)).toBe(false);
    expect(hasBusinessManageAccess(financeManager, 'biz-1')).toBe(false);
  });

  it('renders POS landing page and zero-property POS onboarding gate cleanly', () => {
    const landingHtml = renderToStaticMarkup(<PosLandingPage />);
    expect(landingHtml).toContain('Nexestate POS');
    expect(landingHtml).toContain('Request beta access');

    const onboardingHtml = renderToStaticMarkup(<PosOnboardingGate />);
    expect(onboardingHtml).toContain('Set up your shop counter');
    expect(onboardingHtml).toContain('POS-Only');
  });
});
