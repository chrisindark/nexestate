import type { BrowserOptions, NodeOptions } from '@sentry/nextjs';
import { publicEnv } from './env';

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
  tags?: Record<string, unknown>;
  message?: string;
  logentry?: { message?: string };
  exception?: { values?: Array<{ value?: string }> };
  breadcrumbs?: Array<{ message?: string; data?: Record<string, unknown> }>;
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
      publicEnv.NEXT_PUBLIC_SENTRY_DSN,
      publicEnv.NEXT_PUBLIC_SENTRY_ENABLED,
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

const SENSITIVE_TEXT_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]'],
  [/([?&](?:token|access_token|refresh_token|api_key|apikey|secret|password|passwd)=)[^&\s]+/gi, '$1[REDACTED]'],
  [/((?:postgres(?:ql)?|redis|rediss):\/\/[^:\s/]+:)[^@\s/]+(@)/gi, '$1[REDACTED]$2'],
];

export function redactSentryText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SENSITIVE_TEXT_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSentryText(value);
  if (typeof value !== 'object') return value;
  if (depth >= 8) return '[Truncated]';
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      delete record[key];
    } else {
      record[key] = scrubValue(record[key], depth + 1);
    }
  }
  return record;
}

function scrubRecord(value: Record<string, unknown>): void {
  scrubValue(value);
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
      const queryIndex = url.search(/[?#]/);
      event.request.url = redactSentryText(
        queryIndex === -1 ? url : url.slice(0, queryIndex),
      );
    }
  }
  if (event.extra) scrubRecord(event.extra);
  if (event.contexts) scrubRecord(event.contexts);
  if (event.tags) scrubRecord(event.tags);
  if (event.message) event.message = redactSentryText(event.message);
  if (event.logentry?.message) {
    event.logentry.message = redactSentryText(event.logentry.message);
  }
  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((exception) => ({
      ...exception,
      value: exception.value ? redactSentryText(exception.value) : exception.value,
    }));
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((breadcrumb) => ({
      ...breadcrumb,
      message: breadcrumb.message ? redactSentryText(breadcrumb.message) : breadcrumb.message,
      data: breadcrumb.data ? (scrubValue(breadcrumb.data) as Record<string, unknown>) : undefined,
    }));
  }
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
    resolveTracesSampleRate(publicEnv.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE),
    resolveErrorsSampleRate(publicEnv.NEXT_PUBLIC_SENTRY_ERRORS_SAMPLE_RATE),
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
