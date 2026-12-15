/**
 * Redacts credentials from a request path before it is written to logs or an
 * error response. Sensitive top-level query parameters are replaced, and
 * path-like parameter values (for example `next=/invite?token=...`) are
 * sanitized recursively so a token cannot hide inside a redirect target.
 */
const SENSITIVE_PARAM_RE = /(token|secret|password|code|key)/i;
const MAX_NESTING_DEPTH = 3;

function looksLikeUrl(value: string): boolean {
  return (
    value.startsWith('/') ||
    value.startsWith('?') ||
    /^https?:\/\//i.test(value)
  );
}

function sanitizeUrlLike(rawUrl: string, depth: number): string {
  const queryIdx = rawUrl.indexOf('?');
  if (queryIdx === -1) return rawUrl;

  const prefix = rawUrl.slice(0, queryIdx);
  const params = new URLSearchParams(rawUrl.slice(queryIdx + 1));

  for (const key of Array.from(params.keys())) {
    if (SENSITIVE_PARAM_RE.test(key)) {
      params.set(key, '[REDACTED]');
      continue;
    }

    const values = params.getAll(key);
    if (!values.some((value) => value.includes('?') && looksLikeUrl(value))) {
      continue;
    }
    if (depth >= MAX_NESTING_DEPTH) {
      params.set(key, '[REDACTED]');
      continue;
    }

    params.delete(key);
    for (const value of values) {
      params.append(
        key,
        value.includes('?') && looksLikeUrl(value)
          ? sanitizeUrlLike(value, depth + 1)
          : value,
      );
    }
  }

  const query = params.toString();
  return query ? `${prefix}?${query}` : prefix;
}

export function sanitizeLogPath(rawUrl: string | undefined | null): string {
  if (!rawUrl) return '/';
  return sanitizeUrlLike(rawUrl, 0);
}
