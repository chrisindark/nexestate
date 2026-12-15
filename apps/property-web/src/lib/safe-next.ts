const SAFE_NEXT_ORIGIN = 'https://nexestate.invalid';

/**
 * Validates a `next`/return-to query value before redirecting to it.
 *
 * Only same-origin, absolute paths are accepted. Backslashes and control
 * characters are rejected because the WHATWG URL parser treats them as slashes
 * (`/\\evil.com` and `/<tab>/evil.com` both become `https://evil.com`), and the
 * resolved path is rejected when it would itself become protocol-relative.
 */
export function getSafeNextPath(
  nextParam: string | null | undefined,
  fallback = '/dashboard',
): string {
  if (!nextParam || !nextParam.startsWith('/')) return fallback;
  if (nextParam.includes('\\') || /[\u0000-\u001f\u007f]/.test(nextParam)) {
    return fallback;
  }

  try {
    const resolved = new URL(nextParam, SAFE_NEXT_ORIGIN);
    if (resolved.origin !== SAFE_NEXT_ORIGIN) return fallback;

    const target = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    if (target.startsWith('//')) return fallback;
    return target;
  } catch {
    return fallback;
  }
}
