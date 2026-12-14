import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
  profile: { isPlatformAdmin: true } as { isPlatformAdmin: boolean } | null,
}));

vi.mock('@/context/auth-context', () => ({
  useAuth: () => ({ profile: authState.profile }),
  useImpersonation: () => ({
    impersonation: null,
    start: vi.fn().mockResolvedValue(undefined),
    end: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('@/lib/api', () => ({
  fetchAdminSupportTickets: vi.fn().mockResolvedValue([]),
  updateSupportTicketStatus: vi.fn().mockResolvedValue({}),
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

import AdminSupportPage from '@/app/(app)/admin/support/page';

describe('AdminSupportPage', () => {
  it('renders the ticket list header and status filter for platform admins', () => {
    authState.profile = { isPlatformAdmin: true };
    const html = renderToStaticMarkup(<AdminSupportPage />);
    expect(html).toContain('Support tickets');
    expect(html).toContain('All statuses');
    expect(html).toContain('Loading support tickets');
  });

  it('blocks non-admin profiles', () => {
    authState.profile = { isPlatformAdmin: false };
    const html = renderToStaticMarkup(<AdminSupportPage />);
    expect(html).toContain('Platform administrator access required.');
    expect(html).not.toContain('All statuses');
  });
});
