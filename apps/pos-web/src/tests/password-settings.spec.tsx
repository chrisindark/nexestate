import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@nexestate/auth', () => ({
  useAuth: () => ({
    isConfigured: true,
    updatePassword: vi.fn(),
  }),
}));

vi.mock('@nexestate/ui', async () => {
  const actual = await vi.importActual<typeof import('@nexestate/ui')>('@nexestate/ui');
  return {
    ...actual,
    useToast: () => ({
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    }),
  };
});

import { PasswordSettingsSection } from '@/components/settings/PasswordSettingsSection';

describe('PasswordSettingsSection', () => {
  it('renders the change-password form for signed-in POS users', () => {
    const html = renderToStaticMarkup(<PasswordSettingsSection />);
    expect(html).toContain('Security');
    expect(html).toContain('Change the password used to sign in to your account.');
    expect(html).toContain('New password');
    expect(html).toContain('Confirm new password');
    expect(html).toContain('Update password');
    expect(html).not.toContain('Sign out of this device');
  });

  it('renders the sign-out action when provided', () => {
    const html = renderToStaticMarkup(
      <PasswordSettingsSection onSignOut={() => undefined} />,
    );
    expect(html).toContain('Sign out of this device');
  });
});
