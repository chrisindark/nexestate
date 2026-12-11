export type WebLogKind = 'supabase' | 'api';
export type WebLogRuntime = 'browser' | 'server' | 'proxy' | 'route-handler';
export type WebLogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface WebLogEntry {
  id: string;
  correlationId: string;
  kind: WebLogKind;
  runtime: WebLogRuntime;
  level: WebLogLevel;
  operation: string;
  method: string;
  url: string;
  status: number | null;
  statusText?: string;
  networkError?: boolean;
  ok: boolean;
  durationMs: number;
  timestamp: string;
  requestSummary?: Record<string, unknown>;
  responseSummary?: Record<string, unknown>;
  errorMessage?: string;
  userId?: string | null;
  organizationId?: string | null;
}

const MAX_LOG_ENTRIES = 200;
const MAX_URL_NESTING_DEPTH = 3;
const SENSITIVE_KEY_RE =
  /^(password|new_password|current_password|access_token|refresh_token|provider_token|provider_refresh_token|token|token_hash|code|code_verifier|code_challenge|secret|apikey|api_key|authorization|cookie|set-cookie|otp|recovery_code|recoveryCode)$/i;
const SENSITIVE_QUERY_RE =
  /^(code|token|token_hash|access_token|refresh_token|apikey|secret|password)$/i;

const logEntries: WebLogEntry[] = [];
const listeners = new Set<(entries: WebLogEntry[]) => void>();

export function createCorrelationId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `nx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '[REDACTED_EMAIL]';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function looksLikeUrl(value: string): boolean {
  return (
    value.startsWith('/') ||
    value.startsWith('?') ||
    /^https?:\/\//i.test(value)
  );
}

function truncateLogString(value: string): string {
  const sanitized =
    value.includes('?') && looksLikeUrl(value) ? sanitizeUrl(value) : value;
  return sanitized.length > 240 ? `${sanitized.slice(0, 240)}…` : sanitized;
}

function sanitizeValue(key: string, value: unknown, depth = 0): unknown {
  if (SENSITIVE_KEY_RE.test(key)) {
    return '[REDACTED]';
  }
  if (key.toLowerCase() === 'email' && typeof value === 'string') {
    return maskEmail(value);
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return truncateLogString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (depth >= 3) {
    return '[Object]';
  }
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item, idx) => sanitizeValue(String(idx), item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [childKey, childVal] of Object.entries(value as Record<string, unknown>)) {
      out[childKey] = sanitizeValue(childKey, childVal, depth + 1);
    }
    return out;
  }
  return String(value);
}

export function sanitizeRecord(
  input: unknown,
): Record<string, unknown> | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    out[key] = sanitizeValue(key, value, 0);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function isNestedUrlValue(value: string): boolean {
  return value.includes('?') && looksLikeUrl(value);
}

function sanitizeSearchParams(params: URLSearchParams, depth: number): void {
  for (const key of Array.from(params.keys())) {
    if (SENSITIVE_QUERY_RE.test(key)) {
      params.set(key, '[REDACTED]');
      continue;
    }

    const values = params.getAll(key);
    if (!values.some(isNestedUrlValue)) continue;
    if (depth >= MAX_URL_NESTING_DEPTH) {
      params.set(key, '[REDACTED]');
      continue;
    }

    params.delete(key);
    for (const value of values) {
      params.append(
        key,
        isNestedUrlValue(value)
          ? sanitizeUrlInternal(value, depth + 1)
          : value,
      );
    }
  }
}

function sanitizeUrlInternal(rawUrl: string, depth: number): string {
  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';
    const parsed = new URL(rawUrl, base);
    sanitizeSearchParams(parsed.searchParams, depth);
    const isSameOriginFallback =
      !rawUrl.startsWith('http://') && !rawUrl.startsWith('https://');
    return isSameOriginFallback
      ? `${parsed.pathname}${parsed.search}`
      : `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return rawUrl.split('?')[0] || rawUrl;
  }
}

export function sanitizeUrl(rawUrl: string): string {
  return sanitizeUrlInternal(rawUrl, 0);
}

export function inferSupabaseOperation(method: string, rawUrl: string): string {
  const sanitized = sanitizeUrl(rawUrl);
  let pathname = sanitized;
  let searchParams = new URLSearchParams();
  try {
    const parsed = new URL(sanitized, 'http://localhost');
    pathname = parsed.pathname;
    searchParams = parsed.searchParams;
  } catch {
    // keep raw pathname
  }

  if (pathname.includes('/auth/v1/token')) {
    const grantType = searchParams.get('grant_type');
    return grantType ? `supabase.auth.token(${grantType})` : 'supabase.auth.token';
  }
  if (pathname.includes('/auth/v1/signup')) return 'supabase.auth.signup';
  if (pathname.includes('/auth/v1/user')) {
    return method === 'PUT' || method === 'PATCH'
      ? 'supabase.auth.updateUser'
      : 'supabase.auth.getUser';
  }
  if (pathname.includes('/auth/v1/logout')) return 'supabase.auth.signOut';
  if (pathname.includes('/auth/v1/recover')) return 'supabase.auth.resetPassword';
  if (pathname.includes('/auth/v1/resend')) return 'supabase.auth.resend';
  if (pathname.includes('/auth/v1/verify')) return 'supabase.auth.verifyOtp';
  if (pathname.includes('/auth/v1/authorize')) return 'supabase.auth.oauth';
  if (pathname.includes('/auth/v1/callback')) return 'supabase.auth.callback';
  if (pathname.includes('/rest/v1/')) return `supabase.rest.${method.toLowerCase()}`;
  if (pathname.includes('/storage/v1/')) return `supabase.storage.${method.toLowerCase()}`;
  return `supabase.${method.toLowerCase()}`;
}

function summarizeRequestBody(body: BodyInit | null | undefined): Record<string, unknown> | undefined {
  if (!body || typeof body !== 'string') {
    return undefined;
  }
  const trimmed = body.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('{')) {
    try {
      return sanitizeRecord(JSON.parse(trimmed));
    } catch {
      return { bodyLength: body.length };
    }
  }
  if (trimmed.includes('=')) {
    const params = new URLSearchParams(trimmed);
    const obj: Record<string, unknown> = {};
    for (const [k, v] of params.entries()) {
      obj[k] = v;
    }
    return sanitizeRecord(obj);
  }
  return { bodyLength: body.length };
}

function summarizeResponseJson(payload: unknown): {
  summary?: Record<string, unknown>;
  errorMessage?: string;
} {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {};
  }
  const record = payload as Record<string, unknown>;
  const errorMessageRaw =
    record.error_description ??
    record.msg ??
    record.message ??
    (typeof record.error === 'string' ? record.error : undefined);
  const errorMessage =
    typeof errorMessageRaw === 'string' && errorMessageRaw.trim()
      ? errorMessageRaw.trim()
      : undefined;

  const summary: Record<string, unknown> = {};
  if (typeof record.error === 'string') summary.error = record.error;
  if (typeof record.error_code === 'string') summary.errorCode = record.error_code;
  if (typeof record.code === 'number' || typeof record.code === 'string') {
    summary.code = record.code;
  }
  if (errorMessage) summary.message = errorMessage;
  if (typeof record.token_type === 'string') summary.tokenType = record.token_type;
  if (typeof record.expires_in === 'number') summary.expiresIn = record.expires_in;
  if (typeof record.access_token === 'string') summary.hasSession = true;
  if (record.user && typeof record.user === 'object') {
    const userObj = record.user as Record<string, unknown>;
    summary.hasUser = true;
    if (typeof userObj.id === 'string') summary.userId = userObj.id;
  } else if (typeof record.id === 'string' && typeof record.aud === 'string') {
    summary.hasUser = true;
    summary.userId = record.id;
  }

  return {
    summary: Object.keys(summary).length > 0 ? summary : undefined,
    errorMessage,
  };
}

function resolveLogLevel(status: number | null, ok: boolean): WebLogLevel {
  if (status === null) return ok ? 'info' : 'error';
  if (status >= 500) return 'error';
  if (!ok || status >= 400) return 'warn';
  return 'info';
}

/** Events without an HTTP response must not be mistaken for network failures. */
export function formatLogStatus(
  entry: Pick<WebLogEntry, 'status' | 'networkError' | 'ok'>,
): string {
  if (entry.status !== null) return String(entry.status);
  if (entry.networkError) return 'NETWORK_ERR';
  return entry.ok ? 'OK' : 'ERR';
}

function emitConsoleLog(entry: WebLogEntry): void {
  if (typeof window === 'undefined') {
    const payload = JSON.stringify({
      source: 'nexestate-web',
      ...entry,
    });
    if (entry.level === 'error') {
      console.error(payload);
    } else if (entry.level === 'warn') {
      console.warn(payload);
    } else {
      console.info(payload);
    }
    return;
  }

  const prefix = `[Nexestate:${entry.kind}:${entry.runtime}] ${entry.method} ${entry.operation} -> ${formatLogStatus(entry)} (${entry.durationMs}ms) cid=${entry.correlationId}`;
  const details: Record<string, unknown> = {
    url: entry.url,
    ok: entry.ok,
    ...(entry.requestSummary ? { request: entry.requestSummary } : {}),
    ...(entry.responseSummary ? { response: entry.responseSummary } : {}),
    ...(entry.errorMessage ? { error: entry.errorMessage } : {}),
  };

  if (entry.level === 'error') {
    console.error(prefix, details);
  } else if (entry.level === 'warn') {
    console.warn(prefix, details);
  } else if (entry.level === 'debug') {
    console.debug(prefix, details);
  } else {
    console.info(prefix, details);
  }
}

function notifyListeners(): void {
  const snapshot = [...logEntries];
  if (typeof window !== 'undefined') {
    (
      window as unknown as {
        __NEXESTATE_WEB_LOGS__?: WebLogEntry[];
      }
    ).__NEXESTATE_WEB_LOGS__ = snapshot;
  }
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getWebLogs(): WebLogEntry[] {
  return [...logEntries];
}

export function clearWebLogs(): void {
  logEntries.length = 0;
  notifyListeners();
}

export function subscribeWebLogs(
  listener: (entries: WebLogEntry[]) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordWebLog(entry: WebLogEntry): void {
  logEntries.unshift(entry);
  if (logEntries.length > MAX_LOG_ENTRIES) {
    logEntries.length = MAX_LOG_ENTRIES;
  }
  emitConsoleLog(entry);
  notifyListeners();
}

export function logWebEvent(params: {
  kind: WebLogKind;
  runtime: WebLogRuntime;
  operation: string;
  level?: WebLogLevel;
  method?: string;
  url?: string;
  status?: number | null;
  statusText?: string;
  networkError?: boolean;
  ok?: boolean;
  durationMs?: number;
  requestSummary?: Record<string, unknown>;
  responseSummary?: Record<string, unknown>;
  errorMessage?: string;
  userId?: string | null;
  organizationId?: string | null;
  correlationId?: string;
}): void {
  const status = params.status ?? null;
  const ok = params.ok ?? (params.level !== 'error' && params.level !== 'warn');
  const level = params.level ?? resolveLogLevel(status, ok);

  recordWebLog({
    id: createCorrelationId(),
    correlationId: params.correlationId ?? createCorrelationId(),
    kind: params.kind,
    runtime: params.runtime,
    level,
    operation: params.operation,
    method: params.method ?? 'EVENT',
    url: params.url ? sanitizeUrl(params.url) : params.operation,
    status,
    statusText: params.statusText,
    networkError: params.networkError,
    ok,
    durationMs: Math.max(0, Math.round(params.durationMs ?? 0)),
    timestamp: new Date().toISOString(),
    requestSummary: sanitizeRecord(params.requestSummary),
    responseSummary: sanitizeRecord(params.responseSummary),
    errorMessage: params.errorMessage,
    userId: params.userId,
    organizationId: params.organizationId,
  });
}

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function resolveRequestMethod(
  input: RequestInfo | URL,
  init?: RequestInit,
): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof input === 'object' && !(input instanceof URL) && 'method' in input) {
    return (input.method || 'GET').toUpperCase();
  }
  return 'GET';
}

/**
 * Wraps `fetch` passed to `@supabase/ssr` clients so direct browser/SSR/proxy
 * Supabase HTTP requests have full request/response visibility without touching
 * cross-origin CORS headers or leaking credentials.
 */
export function createLoggingSupabaseFetch(
  runtime: WebLogRuntime,
  baseFetch?: typeof fetch,
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const fetchImpl = baseFetch ?? globalThis.fetch;
    const rawUrl = resolveRequestUrl(input);
    const method = resolveRequestMethod(input, init);
    const operation = inferSupabaseOperation(method, rawUrl);
    const sanitizedUrl = sanitizeUrl(rawUrl);
    const requestSummary = summarizeRequestBody(init?.body);
    const correlationId = createCorrelationId();
    const startedAt = Date.now();

    try {
      const response = await fetchImpl(input, init);
      const durationMs = Date.now() - startedAt;

      let responseSummary: Record<string, unknown> | undefined;
      let errorMessage: string | undefined;

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          const cloned = response.clone();
          const parsed = (await cloned.json()) as unknown;
          const extracted = summarizeResponseJson(parsed);
          responseSummary = extracted.summary;
          errorMessage = extracted.errorMessage;
        } catch {
          // ignore unreadable or empty JSON bodies
        }
      }

      if (!response.ok && !errorMessage) {
        errorMessage = response.statusText || `HTTP ${response.status}`;
      }

      recordWebLog({
        id: createCorrelationId(),
        correlationId,
        kind: 'supabase',
        runtime,
        level: resolveLogLevel(response.status, response.ok),
        operation,
        method,
        url: sanitizedUrl,
        status: response.status,
        statusText: response.statusText || undefined,
        ok: response.ok,
        durationMs,
        timestamp: new Date().toISOString(),
        requestSummary,
        responseSummary,
        errorMessage,
        userId:
          typeof responseSummary?.userId === 'string'
            ? responseSummary.userId
            : undefined,
      });

      return response;
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      recordWebLog({
        id: createCorrelationId(),
        correlationId,
        kind: 'supabase',
        runtime,
        level: 'error',
        operation,
        method,
        url: sanitizedUrl,
        status: null,
        networkError: true,
        ok: false,
        durationMs,
        timestamp: new Date().toISOString(),
        requestSummary,
        errorMessage,
      });

      throw error;
    }
  };
}
