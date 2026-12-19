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

import {
  NotificationActionButtons,
  NotificationSettingsSection,
} from '@nexestate/pos-ui';

describe('Slice 4C Notifications UI (P2.3)', () => {
  it('renders NotificationSettingsSection for workspace owners and hides it for staff', () => {
    mockAuthState.profile = {
      role: 'owner',
      isPrimaryOwner: true,
      isPlatformAdmin: false,
    };
    const ownerHtml = renderToStaticMarkup(<NotificationSettingsSection />);
    expect(ownerHtml).toContain('Tenant &amp; guest notifications');
    expect(ownerHtml).toContain('Recent notification log');

    mockAuthState.profile = {
      role: 'staff',
      isPrimaryOwner: false,
      isPlatformAdmin: false,
    };
    expect(renderToStaticMarkup(<NotificationSettingsSection />)).toBe('');
  });

  it('renders WhatsApp and Email action buttons cleanly', () => {
    const html = renderToStaticMarkup(
      <NotificationActionButtons
        triggerType="rent_due"
        entityId="chg-1"
        hasEmail
        whatsAppLabel="Remind"
      />,
    );
    expect(html).toContain('Remind');
    expect(html).toContain('Email');
  });
});
