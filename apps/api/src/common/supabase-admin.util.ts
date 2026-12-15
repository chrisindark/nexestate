/**
 * Supabase Admin API helpers. Modern opaque keys (`sb_secret_...`) are sent
 * only in `apikey`; legacy `service_role` JWTs also need `Authorization`.
 */
export function isOpaqueSupabaseApiKey(key: string): boolean {
  return key.startsWith('sb_secret_') || key.startsWith('sb_publishable_');
}

export function buildSupabaseAdminHeaders(
  secretKey: string,
): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: secretKey,
    'Content-Type': 'application/json',
  };
  if (!isOpaqueSupabaseApiKey(secretKey)) {
    headers['Authorization'] = `Bearer ${secretKey}`;
  }
  return headers;
}
