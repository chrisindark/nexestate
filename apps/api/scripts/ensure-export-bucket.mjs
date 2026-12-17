import { loadApiEnv } from './db-client.mjs';

/**
 * Creates the private `org-exports` Supabase Storage bucket via the Storage
 * Admin API if it does not already exist.
 *
 * Usage:
 *   pnpm --filter api exec node scripts/ensure-export-bucket.mjs
 *
 * Requires SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)
 * in apps/api/.env or environment.
 */
loadApiEnv();

const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const secretKey =
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!supabaseUrl || !secretKey) {
  console.error(
    'SUPABASE_URL and SUPABASE_SECRET_KEY must be set to create the org-exports bucket.',
  );
  process.exit(1);
}

const headers = {
  apikey: secretKey,
  'Content-Type': 'application/json',
  ...(!secretKey.startsWith('sb_secret_') &&
  !secretKey.startsWith('sb_publishable_')
    ? { Authorization: `Bearer ${secretKey}` }
    : {}),
};

const BUCKET_CONFIG = {
  id: 'org-exports',
  name: 'org-exports',
  public: false,
  allowed_mime_types: ['application/zip'],
};

function hasMatchingMimeTypes(actual, expected) {
  if (!Array.isArray(actual) || actual.length !== expected.length) {
    return false;
  }
  const actualSet = new Set(actual);
  return expected.every((mime) => actualSet.has(mime));
}

const checkRes = await fetch(`${supabaseUrl}/storage/v1/bucket/org-exports`, {
  headers,
  signal: AbortSignal.timeout(10_000),
});

if (checkRes.ok) {
  const existing = await checkRes.json().catch(() => ({}));
  if (existing.public) {
    console.error(
      "Bucket 'org-exports' exists but is PUBLIC. Export archives contain full workspace data — make the bucket private in Supabase Dashboard → Storage before using exports.",
    );
    process.exit(1);
  }

  if (
    !hasMatchingMimeTypes(
      existing.allowed_mime_types,
      BUCKET_CONFIG.allowed_mime_types,
    )
  ) {
    const updateRes = await fetch(
      `${supabaseUrl}/storage/v1/bucket/org-exports`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          ...BUCKET_CONFIG,
          ...(existing.file_size_limit != null
            ? { file_size_limit: existing.file_size_limit }
            : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!updateRes.ok) {
      console.error(
        `Failed to update bucket org-exports (HTTP ${updateRes.status}): ${await updateRes.text()}`,
      );
      process.exit(1);
    }
    console.log(
      "Updated private bucket 'org-exports' (allowed MIME types: application/zip).",
    );
    process.exit(0);
  }

  console.log("Bucket 'org-exports' already exists (private) with expected limits.");
  process.exit(0);
}

const createRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
  method: 'POST',
  headers,
  body: JSON.stringify(BUCKET_CONFIG),
  signal: AbortSignal.timeout(10_000),
});

if (!createRes.ok) {
  console.error(
    `Failed to create bucket org-exports (HTTP ${createRes.status}): ${await createRes.text()}`,
  );
  process.exit(1);
}

console.log("Created private Supabase Storage bucket 'org-exports'.");
