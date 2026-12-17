import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AUDIT_CATEGORIES } from '@nexestate/types';

const mockAuthState: { profile: Record<string, unknown> | null } = {
  profile: {
    role: 'owner',
    isPrimaryOwner: true,
    isPlatformAdmin: false,
  },
};

vi.mock('@nexestate/auth', async () => {
  const actual =
    await vi.importActual<typeof import('@nexestate/auth')>('@nexestate/auth');
  return {
    ...actual,
    useAuth: () => mockAuthState,
  };
});

vi.mock('@nexestate/ui', async () => {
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

import { AuditLogSection, scrubAuditMetadataForDisplay } from '@nexestate/pos-ui';

describe('Slice 4B Audit Log Viewer (P2.1)', () => {
  it('renders the audit log viewer and export/filter controls for workspace owners', () => {
    mockAuthState.profile = {
      role: 'owner',
      isPrimaryOwner: true,
      isPlatformAdmin: false,
    };
    const html = renderToStaticMarkup(<AuditLogSection />);
    expect(html).toContain('Activity &amp; audit log');
    expect(html).toContain('Export CSV');
    expect(html).toContain('All categories');
    expect(html).toContain('Leases &amp; Rent');
    expect(html).toContain('POS &amp; Inventory');
    expect(AUDIT_CATEGORIES).toContain('tenancy');
    expect(AUDIT_CATEGORIES).toContain('organization');
  });

  it('fails closed while the profile is still loading (null profile)', () => {
    mockAuthState.profile = null;
    const html = renderToStaticMarkup(<AuditLogSection />);
    expect(html).toBe('');
  });

  it('masks emails and IPs inside metadata values for display', () => {
    const scrubbed = scrubAuditMetadataForDisplay({
      note: 'Contact ramesh.kumar@shop.in from 203.0.113.42 about invoice',
      nested: [{ callback: 'ops@nexestate.in' }],
      count: 3,
    }) as { note: string; nested: Array<{ callback: string }>; count: number };
    expect(scrubbed.note).toContain('r***@shop.in');
    expect(scrubbed.note).toContain('203.0.113.0');
    expect(scrubbed.nested[0].callback).toBe('o***@nexestate.in');
    expect(scrubbed.count).toBe(3);
  });

  it('hides the audit log viewer from non-owner staff members', () => {
    mockAuthState.profile = {
      role: 'manager',
      isPrimaryOwner: false,
      isPlatformAdmin: false,
    };
    const html = renderToStaticMarkup(<AuditLogSection />);
    expect(html).toBe('');
  });
});
