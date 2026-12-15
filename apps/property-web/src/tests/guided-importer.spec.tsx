import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mockAuthState: { profile: Record<string, unknown> | null } = {
  profile: {
    role: 'owner',
    isPrimaryOwner: true,
    isPlatformAdmin: false,
    enabledModules: ['properties', 'businesses', 'tenancy', 'finance', 'pos'],
    scopes: [],
  },
};

vi.mock('@/context/auth-context', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('@/components/ui', async () => {
  const actual =
    await vi.importActual<typeof import('@nexestate/ui')>('@nexestate/ui');
  return {
    ...actual,
    useToast: () => ({
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    }),
  };
});

import { GuidedImporter } from '@/components/imports/GuidedImporter';
import { isRouteEnabled } from '@/lib/workspace-access';

describe('GuidedImporter & /import route gating', () => {
  it('renders loading state initially before metadata resolves', () => {
    const html = renderToStaticMarkup(<GuidedImporter />);
    expect(html).toContain('animate-pulse');
  });

  it('allows /import route for manage-level users and hides it for read-only staff', () => {
    expect(
      isRouteEnabled(
        {
          role: 'owner',
          enabledModules: ['properties', 'pos'],
        } as never,
        '/import',
      ),
    ).toBe(true);

    expect(
      isRouteEnabled(
        {
          role: 'staff',
          enabledModules: ['pos'],
          scopes: [
            {
              scopeType: 'organization',
              scopeId: null,
              module: 'pos',
              accessLevel: 'manage',
            },
          ],
        } as never,
        '/import',
      ),
    ).toBe(true);

    expect(
      isRouteEnabled(
        {
          role: 'staff',
          enabledModules: ['pos'],
          scopes: [
            {
              scopeType: 'organization',
              scopeId: null,
              module: 'pos',
              accessLevel: 'read',
            },
          ],
        } as never,
        '/import',
      ),
    ).toBe(false);
  });
});
