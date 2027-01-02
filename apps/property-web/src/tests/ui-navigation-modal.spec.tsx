import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/properties',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@/context/auth-context', () => ({
  useAuth: () => ({
    user: null,
    profile: null,
    workspaces: [],
    switchOrganization: vi.fn(),
    signOut: vi.fn(),
  }),
}));

import { Modal, Pagination, Select, Tooltip } from '@nexestate/ui';
import { AppNavigation } from '@/components/AppNavigation';

describe('UI Modal, Menu, Tooltip, and AppNavigation fixes', () => {
  it('configures Tailwind @source for packages/ui and top-layer/z-index safety in globals.css', () => {
    const cssPath = path.resolve(import.meta.dirname, '../app/globals.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(css).toContain('@source "../../../../packages/ui/src";');
    expect(css).toContain('dialog[data-nx-modal]:not(:modal)');
    expect(css).toContain('z-index: 70 !important;');
  });

  it('renders Modal with full-width mobile bottom sheet and scrollable flex layout', () => {
    const html = renderToStaticMarkup(
      <Modal
        open={false}
        onClose={() => {}}
        title="Edit space"
        description="Update details"
        size="lg"
        footer={<button type="button">Save</button>}
      >
        <div>Body content</div>
      </Modal>,
    );

    expect(html).toContain('data-nx-modal=""');
    expect(html).toContain('w-full max-w-[100dvw] sm:max-w-lg min-w-0');
    expect(html).toContain('open:flex open:flex-col');
    expect(html).toContain('flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain');
    expect(html).toContain('shrink-0');
    expect(html).toContain('Save');
  });

  it('bounds form controls horizontally and avoids iOS auto-zoom', () => {
    const html = renderToStaticMarkup(
      <Select aria-label="Allocation rule">
        <option value="auto">Auto-allocate oldest due first (FIFO)</option>
      </Select>,
    );

    expect(html).toContain('min-w-0');
    expect(html).toContain('max-w-full');
    expect(html).toContain('text-base sm:text-sm');
  });

  it('does not render a duplicate navbar inside the (auth) two-factor page', () => {
    const twoFactorPath = path.resolve(
      import.meta.dirname,
      '../app/(auth)/two-factor/page.tsx',
    );
    const source = fs.readFileSync(twoFactorPath, 'utf8');

    expect(source).not.toContain('<header');
    expect(source).not.toContain('<ThemeToggle');
  });

  it('renders Tooltip wrapper without breaking child markup', () => {
    const html = renderToStaticMarkup(
      <Tooltip label="Properties" description="Buildings, floors, and spaces">
        <button type="button">Properties</button>
      </Tooltip>,
    );

    expect(html).toContain('type="button"');
    expect(html).toContain('>Properties</button>');
  });

  it('renders scrollable desktop primary nav and mobile bottom nav with More button', () => {
    const html = renderToStaticMarkup(<AppNavigation />);

    expect(html).toContain('aria-label="Primary"');
    expect(html).toContain('overflow-x-auto');
    expect(html).toContain('aria-label="Mobile navigation"');
    expect(html).toContain('aria-label="More sections"');
  });

  it('links Lodge and Dormitory to the standalone PMS app instead of local routes', () => {
    const html = renderToStaticMarkup(<AppNavigation />);

    expect(html).toContain('href="http://localhost:3002/lodge"');
    expect(html).toContain('href="http://localhost:3002/dormitory"');
    expect(html).toContain('aria-label="Lodge (opens PMS app)"');
    expect(html).toContain('aria-label="Dormitory (opens PMS app)"');
    expect(html).not.toContain('href="/lodge"');
    expect(html).not.toContain('href="/dormitory"');
  });

  it('renders Pagination controls with range summary and page-size selector', () => {
    const html = renderToStaticMarkup(
      <Pagination
        page={2}
        totalPages={3}
        total={60}
        pageSize={25}
        onPageChange={() => {}}
        onPageSizeChange={() => {}}
        itemLabel="Properties per page"
      />,
    );

    expect(html).toContain('Showing 26–50 of 60');
    expect(html).toContain('Page 2 of 3');
    expect(html).toContain('Properties per page');
    expect(html).toContain('25 / page');
  });

  it('defaults leases status filter to active', () => {
    const leasesPagePath = path.resolve(
      import.meta.dirname,
      '../app/(app)/leases/page.tsx',
    );
    const source = fs.readFileSync(leasesPagePath, 'utf8');

    expect(source).toContain("useState<'all' | LeaseStatus>('active')");
  });
});
