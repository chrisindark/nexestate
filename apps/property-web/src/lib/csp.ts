/**
 * Content Security Policy for the Next.js app.
 *
 * The policy is static rather than nonce-based. Next.js only supports a nonce
 * when every page renders dynamically, which is incompatible with the app's
 * `cacheComponents`/`partialPrefetching` setup, and Next emits inline Flight
 * bootstrap scripts on every route so hashes are not practical. `'unsafe-inline'`
 * therefore stays for scripts and styles, but external script/style/object
 * sources are still locked down and framing is denied.
 */
export interface CspOptions {
  /** Public API origin; only needed when the browser calls it directly. */
  apiUrl?: string;
  supabaseUrl?: string;
  sentryDsn?: string;
  /** When true, browser API calls go through the same-origin `/api` rewrite. */
  proxyApi: boolean;
  isDevelopment: boolean;
}

const HTTP_PROTOCOLS = new Set(['http:', 'https:']);

function toHttpOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (!HTTP_PROTOCOLS.has(url.protocol)) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

export function buildContentSecurityPolicy(options: CspOptions): string {
  const scriptSrc = ["'self'", "'unsafe-inline'"];
  if (options.isDevelopment) {
    // Turbopack's development runtime evaluates generated code.
    scriptSrc.push("'unsafe-eval'");
  }

  const connectSrc = ["'self'"];
  if (!options.proxyApi) {
    const apiOrigin = toHttpOrigin(options.apiUrl);
    if (apiOrigin) connectSrc.push(apiOrigin);
  }
  const supabaseOrigin = toHttpOrigin(options.supabaseUrl);
  if (supabaseOrigin) connectSrc.push(supabaseOrigin);
  const sentryOrigin = toHttpOrigin(options.sentryDsn);
  if (sentryOrigin && !connectSrc.includes(sentryOrigin)) {
    connectSrc.push(sentryOrigin);
  }
  if (options.isDevelopment) {
    // Turbopack's HMR socket is not covered by 'self' for ws:// schemes.
    connectSrc.push('ws:', 'wss:');
  }

  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
    ['frame-src', ["'none'"]],
    ['object-src', ["'none'"]],
    ['script-src', scriptSrc],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:']],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', connectSrc],
    ['media-src', ["'self'", 'blob:']],
    ['worker-src', ["'self'", 'blob:']],
    ['manifest-src', ["'self'"]],
  ];

  return directives
    .map(([directive, values]) => `${directive} ${values.join(' ')}`)
    .join('; ');
}
