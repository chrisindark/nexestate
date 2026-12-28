import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LegalLinks } from '@/components/LegalLinks';
import { LegalPage } from '@/components/LegalPage';
import TermsPage from '@/app/(marketing)/terms/page';
import PrivacyPage from '@/app/(marketing)/privacy/page';
import RefundsPage from '@/app/(marketing)/refunds/page';
import SecurityPage from '@/app/(marketing)/security/page';

describe('legal pages', () => {
  it('links all four public legal documents', () => {
    const html = renderToStaticMarkup(<LegalLinks />);
    for (const href of ['/terms', '/privacy', '/refunds', '/security']) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it('renders the free beta notice for any legal page', () => {
    const html = renderToStaticMarkup(
      <LegalPage
        title="Policy"
        summary="Summary"
        sections={[
          { id: 'section', title: 'Section', paragraphs: ['Policy text'] },
        ]}
      />,
    );

    expect(html).toContain('free beta');
    expect(html).toContain('No subscription payments are collected');
  });

  it('publishes placeholder-free beta legal pages with real entity/contact details', () => {
    for (const [name, Page] of [
      ['terms', TermsPage],
      ['privacy', PrivacyPage],
      ['refunds', RefundsPage],
      ['security', SecurityPage],
    ] as const) {
      const html = renderToStaticMarkup(<Page />);
      expect(html, name).not.toContain('[TODO');
      expect(html, name).toContain('Christopher Paul');
      expect(html, name).toContain('chrisindark.notafraid@gmail.com');
      expect(html, name).toContain('24 December 2026');
    }
  });

  it('keeps payment-provider text out of the beta refunds policy', () => {
    const html = renderToStaticMarkup(<RefundsPage />);
    expect(html).not.toMatch(/razorpay|cashfree|stripe|payment provider/i);
  });
});
