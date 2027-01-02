import React from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmProvider, ToastProvider } from '@nexestate/ui';
import {
  DormitoryPage,
  DormitoryPageContent,
} from '@nexestate/pms-ui';
import DormitoryRoutePage from '../app/(app)/dormitory/page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dormitory',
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

describe('pms-web dormitory route', () => {
  it('renders the Dormitory page content through the packaged component', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <ConfirmProvider>
          <DormitoryPageContent />
        </ConfirmProvider>
      </ToastProvider>,
    );
    expect(html).toContain('Dormitory &amp; Hostel Beds');
    expect(html).toContain('Allocate bed');
    expect(html).toContain('Add resident');
    expect(html).toContain('Add room');
    expect(html).toContain('Add bed');
    expect(html).toContain('Allocations (0)');
    expect(html).toContain('Beds &amp; Vacancy (0)');
    expect(html).toContain('Residents (0)');
    expect(html).toContain('Filter allocation status');
  });

  it('exports the packaged Dormitory page and route component', () => {
    expect(typeof DormitoryPage).toBe('function');
    expect(typeof DormitoryRoutePage).toBe('function');
  });

  it('keeps packages/pms-ui dormitory components free of property-web imports', () => {
    const dir = fileURLToPath(
      new URL('../../../../packages/pms-ui/src/dormitory/', import.meta.url),
    );
    const files = readdirSync(dir).filter((name) => /\.(ts|tsx)$/.test(name));
    expect(files).toContain('DormitoryPage.tsx');
    for (const file of files) {
      const source = readFileSync(`${dir}${file}`, 'utf8');
      expect(source, file).not.toMatch(/property-web/);
      expect(source, file).not.toMatch(/from ['"]@\/(lib|components|context)\//);
    }
  });
});
