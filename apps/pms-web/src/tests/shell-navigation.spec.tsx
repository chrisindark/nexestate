import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mockState: { enabledPaths: string[] } = {
  enabledPaths: ['/stays', '/lodge', '/settings'],
};

vi.mock('next/navigation', () => ({
  usePathname: () => '/lodge',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@nexestate/auth', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'lodge@example.com', user_metadata: {} },
    profile: {
      id: 'user-1',
      role: 'owner',
      onboardingCompleted: true,
      enabledModules: ['lodge', 'finance'],
      organizationName: 'Lakeview Lodge',
      fullName: 'Lodge Owner',
      scopes: [],
      isPlatformAdmin: false,
    },
    twoFactor: null,
    isLoading: false,
    signOut: vi.fn(),
    refreshProfile: vi.fn(),
  }),
  isModuleEnabled: () => true,
  isOwnerProfile: () => true,
  isPmsRouteEnabled: (_profile: unknown, path: string) =>
    mockState.enabledPaths.includes(path),
}));

import { PmsNavigation } from '../components/PmsShell';

describe('pms-web standalone shell navigation', () => {
  it('renders lodge navigation and PMS routes inside the standalone app', () => {
    mockState.enabledPaths = ['/stays', '/lodge', '/settings'];
    const html = renderToStaticMarkup(<PmsNavigation />);

    expect(html).toContain('href="/stays"');
    expect(html).toContain('href="/lodge"');
    expect(html).toContain('href="/settings"');
    expect(html).not.toContain('href="/dormitory"');
    expect(html).not.toContain('href="/properties"');
    expect(html).toContain('Property App ↗');
    expect(html).toContain('POS App ↗');
  });

  it('renders dormitory navigation for a standalone dormitory workspace', () => {
    mockState.enabledPaths = ['/stays', '/dormitory', '/settings'];
    const html = renderToStaticMarkup(<PmsNavigation />);

    expect(html).toContain('href="/stays"');
    expect(html).toContain('href="/dormitory"');
    expect(html).not.toContain('href="/lodge"');
    expect(html).not.toContain('href="/properties"');
  });
});
