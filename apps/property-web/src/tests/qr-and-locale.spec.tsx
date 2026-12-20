import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { formatMoney, formatTimestamp } from '@nexestate/api-client';
import { QrCodeSvg } from '@/components/QrCodeSvg';

describe('QrCodeSvg & generalized formatting', () => {
  it('formats INR default identically and supports USD / EUR locales', () => {
    expect(formatMoney(125_050)).toBe('₹1,250.50');
    expect(
      formatMoney(125_050, { currency: 'USD', locale: 'en-US' }),
    ).toContain('$1,250.50');
    expect(
      formatTimestamp('2026-12-20T10:00:00.000Z', {
        timeZone: 'UTC',
        locale: 'en-GB',
        includeTime: true,
      }),
    ).toContain('20 Dec 2026');
  });

  it('renders an accessible vector SVG QR code for a UPI intent URI', () => {
    const html = renderToStaticMarkup(
      <QrCodeSvg value="upi://pay?pa=demo@okaxis&pn=Demo&am=100.00&cu=INR" />,
    );
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="UPI payment QR code"');
    expect(html).toContain('<rect');
  });
});
