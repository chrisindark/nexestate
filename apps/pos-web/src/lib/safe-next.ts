const SAFE_NEXT_ORIGIN = 'https://nexestate.invalid';

/**
 * Validates a `next`/return-to query value before redirecting to it.
 * Defaults to `/pos` inside the standalone POS frontend.
 */
export function getSafeNextPath(
  nextParam: string | null | undefined,
  fallback = '/pos',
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
