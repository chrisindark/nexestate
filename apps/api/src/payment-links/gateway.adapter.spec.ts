import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildUpiIntentUrl,
  paiseToDecimalString,
  verifyCashfreeWebhookSignature,
  verifyRazorpayWebhookSignature,
} from './gateway.adapter.js';

describe('payment-links gateway adapter', () => {
  it('formats paise without float drift and builds UPI intent URL', () => {
    expect(paiseToDecimalString(125_050)).toBe('1250.50');
    expect(paiseToDecimalString(5)).toBe('0.05');

    const url = buildUpiIntentUrl({
      upiId: 'nexestate@okaxis',
      payeeName: 'Sunrise Apartments',
      amountPaise: 150_025,
      currency: 'INR',
      note: 'Rent Nov 2026',
      transactionRef: 'PL-20261220-ABC123',
    });
    expect(url).toContain('upi://pay?');
    expect(url).toContain('pa=nexestate%40okaxis');
    expect(url).toContain('am=1500.25');
    expect(url).toContain('cu=INR');
    expect(url).toContain('tr=PL-20261220-ABC123');
    expect(url).not.toContain('+');
  });

  it('verifies Razorpay HMAC-SHA256 webhook signature', () => {
    const raw = Buffer.from('{"event":"payment_link.paid"}', 'utf8');
    const secret = 'rzp_secret_123';
    const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');

    expect(verifyRazorpayWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyRazorpayWebhookSignature(raw, 'bad-sig', secret)).toBe(false);
  });

  it('verifies Cashfree HMAC-SHA256 webhook signature', () => {
    const raw = Buffer.from('{"type":"PAYMENT_LINK_EVENT"}', 'utf8');
    const ts = '1766200000';
    const secret = 'cf_secret_456';
    const sig = crypto
      .createHmac('sha256', secret)
      .update(ts)
      .update(raw)
      .digest('base64');

    expect(verifyCashfreeWebhookSignature(raw, ts, sig, secret)).toBe(true);
    expect(verifyCashfreeWebhookSignature(raw, ts, 'wrong', secret)).toBe(
      false,
    );
  });
});
