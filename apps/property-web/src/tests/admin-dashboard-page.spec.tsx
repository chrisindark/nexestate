import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
  profile: { isPlatformAdmin: true } as { isPlatformAdmin: boolean } | null,
}));

vi.mock('@/context/auth-context', () => ({
  useAuth: () => ({ profile: authState.profile }),
}));

vi.mock('@/lib/api', () => ({
  fetchAdminOverview: vi.fn().mockResolvedValue(null),
  fetchAdminFunnel: vi.fn().mockResolvedValue(null),
  fetchAdminJobs: vi.fn().mockResolvedValue({ registeredJobs: ['audit-log-retention', 'export-jobs'], runs: [] }),
  runAdminJob: vi.fn().mockResolvedValue({ results: [] }),
}));

import { ConfirmProvider } from '@/components/ui';
import AdminDashboardPage from '@/app/(app)/admin/page';

describe('AdminDashboardPage', () => {
  it('renders admin dashboard and maintenance jobs runner for platform admins', () => {
    authState.profile = { isPlatformAdmin: true };
    const html = renderToStaticMarkup(
      <ConfirmProvider>
        <AdminDashboardPage />
      </ConfirmProvider>,
    );
    expect(html).toContain('Admin dashboard');
    expect(html).toContain('Platform overview');
    expect(html).toContain('Maintenance &amp; scheduled jobs');
    expect(html).toContain('audit-log-retention');
    expect(html).toContain('Run all jobs');
  });

  it('blocks non-admin profiles', () => {
    authState.profile = { isPlatformAdmin: false };
    const html = renderToStaticMarkup(
      <ConfirmProvider>
        <AdminDashboardPage />
      </ConfirmProvider>,
    );
    expect(html).toContain('Platform administrator access required.');
    expect(html).not.toContain('Platform overview');
  });
});
