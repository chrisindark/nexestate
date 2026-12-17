import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
  profile: { isPlatformAdmin: true } as { isPlatformAdmin: boolean } | null,
  organizationId: 'org-admin',
}));

vi.mock('@/context/auth-context', () => ({
  useAuth: () => ({
    profile: authState.profile,
    organizationId: authState.organizationId,
  }),
}));

vi.mock('@/lib/api', () => ({
  fetchAdminOrganizations: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    page: 1,
    limit: 50,
    totalPages: 1,
  }),
  updateAdminOrganizationQuota: vi.fn(),
  purgeAdminOrganization: vi.fn(),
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

import AdminOrganizationsPage from '@/app/(app)/admin/organizations/page';

describe('AdminOrganizationsPage (2FA purge & retention)', () => {
  it('renders organizations & quotas console for platform admins', () => {
    authState.profile = { isPlatformAdmin: true };
    const html = renderToStaticMarkup(<AdminOrganizationsPage />);
    expect(html).toContain('Organizations &amp; quotas');
    expect(html).toContain('Search organizations');
  });

  it('blocks non-admin profiles from organizations console', () => {
    authState.profile = { isPlatformAdmin: false };
    const html = renderToStaticMarkup(<AdminOrganizationsPage />);
    expect(html).toContain('Platform administrator access required.');
  });
});
