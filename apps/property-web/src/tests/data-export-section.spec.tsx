import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mockAuthState: { profile: Record<string, unknown> | null } = {
  profile: {
    role: 'owner',
    isPrimaryOwner: true,
    isPlatformAdmin: false,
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

import { DataExportSection } from '@/components/settings/DataExportSection';

describe('DataExportSection', () => {
  it('renders snapshot export card for workspace owners', () => {
    mockAuthState.profile = {
      role: 'owner',
      isPrimaryOwner: true,
      isPlatformAdmin: false,
    };
    const html = renderToStaticMarkup(<DataExportSection />);
    expect(html).toContain('Export my data');
    expect(html).toContain('point-in-time snapshot');
    expect(html).toContain('Export workspace data');
  });

  it('hides export card for non-owner staff members', () => {
    mockAuthState.profile = {
      role: 'staff',
      isPrimaryOwner: false,
      isPlatformAdmin: false,
    };
    const html = renderToStaticMarkup(<DataExportSection />);
    expect(html).toBe('');
  });
});
