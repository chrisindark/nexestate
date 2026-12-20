import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mockAuthState: { profile: Record<string, unknown> | null } = {
  profile: {
    role: 'owner',
    isPrimaryOwner: true,
    scopes: [],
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

import { AccountantPackSection, TaxProfileSection } from '@nexestate/pos-ui';

describe('Slice 4D TaxProfileSection & AccountantPackSection', () => {
  it('renders TaxProfileSection and AccountantPackSection export controls cleanly for authorized members', () => {
    mockAuthState.profile = {
      role: 'owner',
      isPrimaryOwner: true,
      scopes: [],
    };
    const html = renderToStaticMarkup(
      <>
        <TaxProfileSection />
        <AccountantPackSection />
      </>,
    );

    expect(html).toContain('Workspace Tax Identity');
    expect(html).toContain('Tax Summary &amp; Accountant Export Pack');
    expect(html).toContain('Accountant Pack (.xlsx)');
    expect(html).toContain('Tax Register (.csv)');
    expect(html).toContain('Stream (.ndjson)');
    expect(html).toContain('GSTR-1 Portal (.json)');
    expect(html).toContain('Summary (.json)');
  });

  it('hides AccountantPackSection from members without finance or pos:manage access', () => {
    mockAuthState.profile = {
      role: 'staff',
      isPrimaryOwner: false,
      scopes: [{ module: 'pos', accessLevel: 'operate', scopeType: 'business', scopeId: 'biz-1' }],
    };

    const html = renderToStaticMarkup(<AccountantPackSection />);
    expect(html).toBe('');
  });
});
