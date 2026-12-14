import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/help',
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

import {
  SupportSection,
  validateSupportTicketForm,
} from '@/components/SupportSection';

describe('SupportSection', () => {
  it('renders the support form with consent checkbox and loading state', () => {
    const html = renderToStaticMarkup(<SupportSection />);
    expect(html).toContain('Contact support');
    expect(html).toContain('Grant temporary support access for this ticket');
    expect(html).toContain('Submit ticket');
    expect(html).toContain('Your workspace tickets');
  });

  it('validates required subject and message fields', () => {
    expect(validateSupportTicketForm({ subject: '  ', message: '' })).toEqual({
      subject: 'Please enter a short subject.',
      message: 'Please describe what happened or what you need help with.',
    });

    expect(
      validateSupportTicketForm({
        subject: 'Invoice mismatch',
        message: 'Steps to reproduce...',
      }),
    ).toEqual({});
  });
});
