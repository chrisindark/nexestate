import type { BrowserOptions, NodeOptions } from '@sentry/nextjs';

/** Event fields we sanitize; structural so the rules are easy to test. */
export interface SentryEventLike {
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

export function resolveSentryDsn(
  dsn: string | undefined,
  disabled: string | undefined,
): string | undefined {
  const value = dsn?.trim();
  if (!value || DISABLED_VALUES.has((disabled ?? '').trim().toLowerCase())) {
    return undefined;
  }
  return value;
}

export function isSentryClientEnabled(): boolean {
  return (
    resolveSentryDsn(
      process.env.NEXT_PUBLIC_SENTRY_DSN,
      process.env.NEXT_PUBLIC_SENTRY_ENABLED,
    ) !== undefined
  );
}

export function resolveTracesSampleRate(raw: string | undefined): number {
  const value = Number.parseFloat(raw ?? '');
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.1;
}

export function resolveErrorsSampleRate(raw: string | undefined): number {
  const value = Number.parseFloat(raw ?? '');
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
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
  return event;
}

function commonOptions(
  dsn: string,
  traceRate: number,
  errorRate: number,
) {
  return {
    dsn,
    sampleRate: errorRate,
    tracesSampleRate: traceRate,
    initialScope: { tags: { app: 'pos-web' } },
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
    },
    beforeSend: <T extends SentryEventLike>(event: T) =>
      scrubSentryEvent(event),
  };
}

export function browserSentryOptions(dsn: string): BrowserOptions {
  return commonOptions(
    dsn,
    resolveTracesSampleRate(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE),
    resolveErrorsSampleRate(process.env.NEXT_PUBLIC_SENTRY_ERRORS_SAMPLE_RATE),
  );
}

export function serverSentryOptions(dsn: string): NodeOptions {
  return {
    ...commonOptions(
      dsn,
      resolveTracesSampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE),
      resolveErrorsSampleRate(process.env.SENTRY_ERRORS_SAMPLE_RATE),
    ),
    includeServerName: false,
  };
}
