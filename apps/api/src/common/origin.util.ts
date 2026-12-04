const VERCEL_PREVIEW_PATTERN_RE = /^https:\/\/([a-z0-9-]+-)?\*\.vercel\.app$/i;

export function isOriginAllowed(origin: string, entries: string[]): boolean {
  return entries.some((entry) => {
    if (entry === '*') return true;
    if (entry === origin) return true;
    const vercelMatch = VERCEL_PREVIEW_PATTERN_RE.exec(entry);
    if (vercelMatch) {
      const prefix = vercelMatch[1] ?? '';
      const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(
        `^https://${escapedPrefix}[a-z0-9-]+\\.vercel\\.app$`,
        'i',
      ).test(origin);
    }
    return false;
  });
}

/**
 * Links in emails must point at the web app the caller is actually using.
 * Only origins already trusted by CORS are accepted, so a forged Origin header
 * cannot turn an invite link into an off-site redirect.
 */
export function resolveTrustedAppUrl(
  originHeader: string | string[] | undefined,
  allowedOrigins: string[] | undefined,
  configuredAppUrl: string,
): string {
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  const normalized = origin?.replace(/\/+$/, '');
  const allowed = (allowedOrigins ?? []).map((entry) =>
    entry.replace(/\/+$/, ''),
  );
  if (normalized && isOriginAllowed(normalized, allowed)) {
    return normalized;
  }
  return configuredAppUrl;
}
