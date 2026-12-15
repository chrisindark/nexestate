import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mockAuthState: { profile: Record<string, unknown> | null } = {
  profile: {
    role: 'owner',
    isPrimaryOwner: true,
    isPlatformAdmin: false,
    enabledModules: ['properties', 'businesses', 'tenancy', 'finance', 'pos'],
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

import { DemoDataSection } from '@/components/settings/DemoDataSection';

describe('DemoDataSection', () => {
  it('renders sample workspace card for owners', () => {
    mockAuthState.profile = {
      role: 'owner',
      isPrimaryOwner: true,
      isPlatformAdmin: false,
      enabledModules: ['properties', 'businesses', 'tenancy', 'finance', 'pos'],
    };
    const html = renderToStaticMarkup(<DemoDataSection />);
    expect(html).toContain('Sample workspace data');
  });

  it('hides sample workspace card for non-owner staff', () => {
    mockAuthState.profile = {
      role: 'staff',
      isPrimaryOwner: false,
      isPlatformAdmin: false,
      enabledModules: ['pos'],
    };
    const html = renderToStaticMarkup(<DemoDataSection />);
    expect(html).toBe('');
  });
});
