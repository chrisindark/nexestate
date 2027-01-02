/** Safe next redirects, CSP, and the M0.2 Sentry stub. */

const SAFE_NEXT_ORIGIN = 'https://nexestate.invalid';

/** Validates a `next` return-to value; defaults to `/stays`. */
export function getSafeNextPath(nextParam: string | null | undefined, fallback = '/stays'): string {
  if (!nextParam || !nextParam.startsWith('/')) return fallback;
  if (nextParam.includes('\\') || /[\u0000-\u001f\u007f]/.test(nextParam)) return fallback;
  try {
    const resolved = new URL(nextParam, SAFE_NEXT_ORIGIN);
    if (resolved.origin !== SAFE_NEXT_ORIGIN) return fallback;
    const target = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    return target.startsWith('//') ? fallback : target;
  } catch {
    return fallback;
  }
}

export interface CspOptions {
  apiUrl?: string;
  supabaseUrl?: string;
  sentryDsn?: string;
  proxyApi: boolean;
  isDevelopment: boolean;
}

function toHttpOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export function buildContentSecurityPolicy(options: CspOptions): string {
  const scriptSrc = ["'self'", "'unsafe-inline'", ...(options.isDevelopment ? ["'unsafe-eval'"] : [])];
  const connectSrc = ["'self'"];
  if (!options.proxyApi) {
    const apiOrigin = toHttpOrigin(options.apiUrl);
    if (apiOrigin) connectSrc.push(apiOrigin);
  }
  for (const origin of [toHttpOrigin(options.supabaseUrl), toHttpOrigin(options.sentryDsn)]) {
    if (origin && !connectSrc.includes(origin)) connectSrc.push(origin);
  }
  if (options.isDevelopment) connectSrc.push('ws:', 'wss:');

  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]], ['base-uri', ["'self'"]], ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]], ['frame-src', ["'none'"]], ['object-src', ["'none'"]],
    ['script-src', scriptSrc], ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:']], ['font-src', ["'self'", 'data:']],
    ['connect-src', connectSrc], ['media-src', ["'self'", 'blob:']],
    ['worker-src', ["'self'", 'blob:']], ['manifest-src', ["'self'"]],
  ];
  return directives.map(([directive, values]) => `${directive} ${values.join(' ')}`).join('; ');
}

const DISABLED_VALUES = new Set(['0', 'false', 'no', 'off']);

export function resolveSentryDsn(
  dsn: string | undefined,
  disabled: string | undefined,
): string | undefined {
  const value = dsn?.trim();
  return !value || DISABLED_VALUES.has((disabled ?? '').trim().toLowerCase()) ? undefined : value;
}

let sentryStubLogged = false;

/** Sentry stub: no SDK in M0.2; logs once when a DSN is configured. */
export function initSentryStub(runtime: 'server' | 'client'): void {
  if (sentryStubLogged) return;
  sentryStubLogged = true;
  const dsn = resolveSentryDsn(
    process.env.NEXT_PUBLIC_SENTRY_DSN ?? process.env.SENTRY_DSN,
    process.env.NEXT_PUBLIC_SENTRY_ENABLED ?? process.env.SENTRY_ENABLED,
  );
  if (dsn) console.info(`[pms-web] Sentry stub active (${runtime}); M0.2 ships without an SDK.`);
}
