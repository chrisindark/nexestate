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
  console.log("Bucket 'org-exports' already exists (private).");
  process.exit(0);
}

const createRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    id: 'org-exports',
    name: 'org-exports',
    public: false,
  }),
  signal: AbortSignal.timeout(10_000),
});

if (!createRes.ok) {
  console.error(
    `Failed to create bucket org-exports (HTTP ${createRes.status}): ${await createRes.text()}`,
  );
  process.exit(1);
}

console.log("Created private Supabase Storage bucket 'org-exports'.");
