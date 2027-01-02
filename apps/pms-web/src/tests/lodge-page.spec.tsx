import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmProvider, ToastProvider } from '@nexestate/ui';
import { LodgePage, LodgePageContent } from '@nexestate/pms-ui';
import LodgeRoutePage from '../app/(app)/lodge/page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/lodge',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@nexestate/auth', () => ({
  useAuth: () => ({
    user: { id: 'user-1' },
    organizationId: 'org-1',
    profile: {
      id: 'user-1',
      role: 'owner',
      onboardingCompleted: true,
      enabledModules: ['hotel', 'lodge', 'dormitory', 'finance'],
      scopes: [],
    },
  }),
  hasModuleAccess: () => true,
  isModuleEnabled: () => true,
  isOwnerProfile: () => true,
  isPmsRouteEnabled: () => true,
}));

describe('pms-web lodge route', () => {
  it('renders the Lodge page content through the packaged component', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <ConfirmProvider>
          <LodgePageContent />
        </ConfirmProvider>
      </ToastProvider>,
    );
    expect(html).toContain('Lodge &amp; Guesthouse');
    expect(html).toContain('New reservation');
    expect(html).toContain('Guests (0)');
    expect(html).toContain('Reservations (0)');
    expect(html).toContain('Rooms &amp; Housekeeping (0)');
  });

  it('exports the packaged Lodge page and route component', () => {
    expect(typeof LodgePage).toBe('function');
    expect(typeof LodgeRoutePage).toBe('function');
  });
});
