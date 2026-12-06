import * as Sentry from '@sentry/nestjs';
import { getRequestContext, type RequestContext } from './request-context.js';

/**
 * The event fields we touch before sending. Keeping this structural avoids
 * coupling the scrubbing rules to the SDK's event types in tests.
 */
export interface SentryEventLike {
  tags?: Record<string, unknown>;
  user?: Record<string, unknown> | null;
  request?: {
    headers?: unknown;
    cookies?: unknown;
    data?: unknown;
    url?: string;
    query_string?: unknown;
  };
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
}

const DISABLED_VALUES = new Set(['0', 'false', 'no', 'off']);
const SENSITIVE_KEY_RE =
  /(authorization|cookie|token|secret|password|passwd|pwd|api[-_]?key|jwt|bearer|session|otp|recovery|credential|card|cvv|iban|upi|aadhaar|gstin|phone|email)/i;

function isDisabled(raw: string | undefined): boolean {
  return DISABLED_VALUES.has((raw ?? '').trim().toLowerCase());
}

/** A DSN enables Sentry; the opt-out flag disables it even when a DSN is present. */
export function readSentryDsn(): string | undefined {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn || isDisabled(process.env.SENTRY_ENABLED)) return undefined;
  return dsn;
}

export function isSentryEnabled(): boolean {
  return readSentryDsn() !== undefined;
}

export function resolveTracesSampleRate(): number {
  const raw = Number.parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '');
  return Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.1;
}

export function resolveErrorsSampleRate(): number {
  const raw = Number.parseFloat(process.env.SENTRY_ERRORS_SAMPLE_RATE ?? '');
  return Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 1;
}

function scrubRecord(value: Record<string, unknown>): void {
  for (const key of Object.keys(value)) {
    const entry = value[key];
    if (SENSITIVE_KEY_RE.test(key)) {
      delete value[key];
    } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      scrubRecord(entry as Record<string, unknown>);
    }
  }
}

/** Attach trusted server-side context without sending identities or raw requests. */
export function applyRequestContextTags(
  event: SentryEventLike,
  context?: RequestContext,
): void {
  const ctx = context ?? getRequestContext();
  if (!ctx) return;
  event.tags = {
    ...event.tags,
    correlation_id: ctx.correlationId,
    ...(ctx.organizationId ? { organization_id: ctx.organizationId } : {}),
    ...(ctx.userId ? { user_id: ctx.userId } : {}),
  };
}

export function scrubSentryEvent<T extends SentryEventLike>(event: T): T {
  delete event.user;
  if (event.request) {
    delete event.request.headers;
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    const url = event.request.url;
    if (url) {
      const queryIndex = url.indexOf('?');
      event.request.url = queryIndex === -1 ? url : url.slice(0, queryIndex);
    }
  }
  if (event.extra) scrubRecord(event.extra);
  if (event.contexts) scrubRecord(event.contexts);
  applyRequestContextTags(event);
  return event;
}

/** Only unexpected 5xx failures are reported; expected 4xx control flow is not. */
export function captureServerException(
  exception: unknown,
  status: number,
): void {
  if (status < 500 || !isSentryEnabled()) return;
  Sentry.withScope((scope) => {
    scope.setTag('http.status_code', String(status));
    Sentry.captureException(exception);
  });
}

export interface ServiceErrorContext {
  service: string;
  operation: string;
  tags?: Record<string, string | number | boolean>;
}

/**
 * For service errors that are handled locally (fallback data, converted into a
 * 4xx) and therefore never reach the exception filter.
 */
export function captureServiceError(
  error: unknown,
  context: ServiceErrorContext,
): void {
  if (!isSentryEnabled()) return;
  Sentry.withScope((scope) => {
    scope.setTag('service', context.service);
    scope.setTag('operation', context.operation);
    for (const [key, value] of Object.entries(context.tags ?? {})) {
      scope.setTag(key, String(value));
    }
    Sentry.captureException(error);
  });
}
