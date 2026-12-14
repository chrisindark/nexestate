import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@nexestate/auth', () => ({
  useActiveSessions: () => ({
    data: {
      currentSession: {
        sessionId: 'sess-12345678',
        userId: 'user-1',
        email: 'owner@example.com',
        userAgent: 'Mozilla/5.0 TestDevice',
        ip: '127.0.0.1',
        issuedAt: '2026-12-13T10:00:00.000Z',
        expiresAt: '2026-12-13T11:00:00.000Z',
        current: true,
      },
      sessions: [],
      otherSessionsListable: false,
      limitation:
        'Supabase Auth does not list sessions from other devices via the Admin API.',
    },
    loading: false,
    error: null,
    revoking: false,
    reload: vi.fn(),
    signOutOthers: vi.fn(),
  }),
}));

vi.mock('@/components/ui', async () => {
  const actual =
    await vi.importActual<typeof import('@nexestate/ui')>('@nexestate/ui');
  return {
    ...actual,
    useConfirm: () => vi.fn().mockResolvedValue(true),
    useToast: () => ({
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    }),
  };
});

import { ActiveSessionsSection } from '@/components/settings/ActiveSessionsSection';

describe('ActiveSessionsSection', () => {
  it('renders current session card, limitation note, and Sign out all other devices button', () => {
    const html = renderToStaticMarkup(<ActiveSessionsSection />);
    expect(html).toContain('Active sessions');
    expect(html).toContain('This device');
    expect(html).toContain('Current session');
    expect(html).toContain('Mozilla/5.0 TestDevice');
    expect(html).toContain('127.0.0.1');
    expect(html).toContain('Sign out all other devices');
    expect(html).toContain(
      'Supabase Auth does not list sessions from other devices via the Admin API.',
    );
  });
});
