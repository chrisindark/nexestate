import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mockAuthState: { profile: Record<string, unknown> | null } = {
  profile: {
    role: 'owner',
    isPrimaryOwner: true,
    isPlatformAdmin: false,
    organizationName: 'Acme Estates',
  },
};
const mockImpersonationState: { impersonation: Record<string, unknown> | null } = {
  impersonation: null,
};

vi.mock('next/navigation', () => ({
  usePathname: () => '/settings',
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock('@nexestate/auth', () => ({
  useImpersonation: () => mockImpersonationState,
}));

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

import { DataExportSection } from '@/components/settings/DataExportSection';

describe('DataExportSection', () => {
  it('renders snapshot export card and danger zone for primary workspace owners', () => {
    mockAuthState.profile = {
      role: 'owner',
      isPrimaryOwner: true,
      isPlatformAdmin: false,
      organizationName: 'Acme Estates',
    };
    mockImpersonationState.impersonation = null;
    const html = renderToStaticMarkup(<DataExportSection />);
    expect(html).toContain('Export my data');
    expect(html).toContain('point-in-time snapshot');
    expect(html).toContain('Export workspace data');
    expect(html).toContain('Delete workspace permanently');
  });

  it('hides danger zone while impersonating a customer workspace', () => {
    mockAuthState.profile = {
      role: 'owner',
      isPrimaryOwner: true,
      isPlatformAdmin: false,
      organizationName: 'Acme Estates',
    };
    mockImpersonationState.impersonation = { id: 'imp-1' };
    const html = renderToStaticMarkup(<DataExportSection />);
    expect(html).toContain('Export my data');
    expect(html).not.toContain('Delete workspace permanently');
  });

  it('hides export card for non-owner staff members', () => {
    mockAuthState.profile = {
      role: 'staff',
      isPrimaryOwner: false,
      isPlatformAdmin: false,
    };
    mockImpersonationState.impersonation = null;
    const html = renderToStaticMarkup(<DataExportSection />);
    expect(html).toBe('');
  });
});
