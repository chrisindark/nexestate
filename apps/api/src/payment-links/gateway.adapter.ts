import crypto from 'node:crypto';
import type { PaymentLinkProvider } from '../common/types.js';

export const UPI_VPA_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

/** Format integer paise to exact two-decimal string without IEEE-754 math. */
export function paiseToDecimalString(amountPaise: number): string {
  const safe = Math.max(0, Math.trunc(amountPaise));
  const major = Math.floor(safe / 100);
  const minor = safe % 100;
  return `${major}.${String(minor).padStart(2, '0')}`;
}

export function buildUpiIntentUrl(params: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  currency?: string;
  note: string;
  transactionRef: string;
}): string {
  const query = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.payeeName.trim().slice(0, 80),
    am: paiseToDecimalString(params.amountPaise),
    cu: (params.currency ?? 'INR').toUpperCase(),
    tn: params.note.trim().slice(0, 60),
    tr: params.transactionRef.trim().slice(0, 35),
  });
  // NPCI UPI deep links accept standard percent-encoding (%20 rather than + for broader app compatibility).
  return `upi://pay?${query.toString().replaceAll('+', '%20')}`;
}

export function isProviderConfigured(provider: PaymentLinkProvider): boolean {
  if (provider === 'upi_manual') return true;
  if (provider === 'razorpay') {
    return Boolean(
      process.env.RAZORPAY_KEY_ID?.trim() &&
      process.env.RAZORPAY_KEY_SECRET?.trim() &&
      process.env.RAZORPAY_WEBHOOK_SECRET?.trim(),
    );
  }
  if (provider === 'cashfree') {
    return Boolean(
      process.env.CASHFREE_APP_ID?.trim() &&
      process.env.CASHFREE_SECRET_KEY?.trim() &&
      process.env.CASHFREE_WEBHOOK_SECRET?.trim(),
    );
  }
  return false;
}

export function getWebhookSecret(
  provider: 'razorpay' | 'cashfree',
): string | null {
  if (provider === 'razorpay') {
    return process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || null;
  }
  return process.env.CASHFREE_WEBHOOK_SECRET?.trim() || null;
}

function safeEqualUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader?.trim()) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
  return safeEqualUtf8(expected, signatureHeader.trim().toLowerCase());
}

export function verifyCashfreeWebhookSignature(
  rawBody: Buffer,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!timestampHeader?.trim() || !signatureHeader?.trim()) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(timestampHeader.trim())
    .update(rawBody)
    .digest('base64');
  return safeEqualUtf8(expected, signatureHeader.trim());
}

export interface NormalizedWebhookEvent {
  eventId: string;
  eventType: string;
  providerLinkId: string | null;
  referenceNumber: string | null;
  amountPaise: number | null;
  isPaidEvent: boolean;
}

/** Exact decimal-rupee to paise conversion (no float drift); null when unparseable. */
export function decimalToPaise(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(value * 100);
  }
  if (typeof value !== 'string') return null;
  const m = value.trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
}

function paiseFromUnknown(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.trunc(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

export function parseProviderWebhookPayload(
  provider: 'razorpay' | 'cashfree',
  body: Record<string, unknown>,
  eventIdHeader?: string,
): NormalizedWebhookEvent | null {
  if (provider === 'razorpay') {
    const eventType = asText(body.event);
    const payload = (body.payload ?? {}) as Record<string, unknown>;
    const plEntity = ((payload.payment_link as Record<string, unknown>)
      ?.entity ?? {}) as Record<string, unknown>;
    const payEntity = ((payload.payment as Record<string, unknown>)?.entity ??
      {}) as Record<string, unknown>;
    const providerLinkId =
      typeof plEntity.id === 'string' && plEntity.id.trim()
        ? plEntity.id.trim()
        : null;
    const referenceNumber =
      typeof payEntity.id === 'string' && payEntity.id.trim()
        ? payEntity.id.trim()
        : typeof plEntity.reference_id === 'string'
          ? plEntity.reference_id
          : null;
    const fallbackEventId =
      eventIdHeader?.trim() ||
      (providerLinkId && eventType ? `${eventType}:${providerLinkId}` : '');
    if (!fallbackEventId || !eventType) return null;
    return {
      eventId: fallbackEventId,
      eventType,
      providerLinkId,
      referenceNumber,
      amountPaise:
        paiseFromUnknown(payEntity.amount) ?? paiseFromUnknown(plEntity.amount),
      isPaidEvent: eventType === 'payment_link.paid',
    };
  }

  // Cashfree Payment Links webhook shape
  const eventType = asText(body.type);
  const data = (body.data ?? {}) as Record<string, unknown>;
  const order = (data.order ?? {}) as Record<string, unknown>;
  const payment = (data.payment ?? {}) as Record<string, unknown>;
  const providerLinkId =
    typeof data.link_id === 'string'
      ? data.link_id
      : typeof order.order_id === 'string'
        ? order.order_id
        : null;
  const referenceNumber =
    typeof payment.cf_payment_id === 'string' ||
    typeof payment.cf_payment_id === 'number'
      ? String(payment.cf_payment_id)
      : null;
  const eventId =
    eventIdHeader?.trim() ||
    (providerLinkId && eventType
      ? `${eventType}:${providerLinkId}:${referenceNumber ?? ''}`
      : '');
  if (!eventId || !eventType) return null;
  const paymentStatus = asText(data.payment_status ?? payment.payment_status);
  return {
    eventId,
    eventType,
    providerLinkId,
    referenceNumber,
    amountPaise:
      decimalToPaise(payment.payment_amount) ??
      decimalToPaise(order.order_amount),
    isPaidEvent:
      eventType === 'PAYMENT_LINK_EVENT' &&
      paymentStatus.toUpperCase() === 'SUCCESS',
  };
}
