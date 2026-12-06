import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LegalLinks } from '@/components/LegalLinks';
import { LegalPage } from '@/components/LegalPage';

describe('legal pages', () => {
  it('links all four public legal documents', () => {
    const html = renderToStaticMarkup(<LegalLinks />);
    for (const href of ['/terms', '/privacy', '/refunds', '/security']) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it('renders a visible draft notice and unresolved placeholders', () => {
    const html = renderToStaticMarkup(
      <LegalPage
        title="Draft policy"
        summary="Summary"
        sections={[
          { id: 'section', title: 'Section', paragraphs: ['[TODO: complete this]'] },
        ]}
      />,
    );

    expect(html).toContain('Draft for review only');
    expect(html).toContain('[TODO: complete this]');
  });
});
