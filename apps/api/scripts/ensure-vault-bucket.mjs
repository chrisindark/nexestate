#!/usr/bin/env node
/**
 * Creates the private `org-vault` Supabase Storage bucket via the Storage
 * REST API (requires SUPABASE_URL and SUPABASE_SECRET_KEY / service role key).
 * Run once during environment provisioning:
 *   pnpm --filter api exec node scripts/ensure-vault-bucket.mjs
 */

import { loadApiEnv } from './db-client.mjs';

loadApiEnv();

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const serviceKey =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error(
    'SUPABASE_URL and SUPABASE_SECRET_KEY must be set to create the org-vault bucket.',
  );
  process.exit(1);
}

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
};

const BUCKET_CONFIG = {
  id: 'org-vault',
  name: 'org-vault',
  public: false,
  file_size_limit: 15 * 1024 * 1024,
  allowed_mime_types: [
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/heic',
    'text/csv',
    'text/plain',
  ],
};

function hasMatchingMimeTypes(actual, expected) {
  if (!Array.isArray(actual) || actual.length !== expected.length) {
    return false;
  }
  const actualSet = new Set(actual);
  return expected.every((mime) => actualSet.has(mime));
}

const checkRes = await fetch(`${supabaseUrl}/storage/v1/bucket/org-vault`, {
  headers,
});

if (checkRes.ok) {
  const bucket = await checkRes.json();
  if (bucket.public) {
    console.error(
      "Bucket 'org-vault' exists but is PUBLIC. Document Vault files contain sensitive KYC & lease records — make the bucket private in Supabase Dashboard -> Storage before using the vault.",
    );
    process.exit(1);
  }

  const needsUpdate =
    bucket.file_size_limit !== BUCKET_CONFIG.file_size_limit ||
    !hasMatchingMimeTypes(
      bucket.allowed_mime_types,
      BUCKET_CONFIG.allowed_mime_types,
    );

  if (needsUpdate) {
    const updateRes = await fetch(`${supabaseUrl}/storage/v1/bucket/org-vault`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(BUCKET_CONFIG),
    });
    if (!updateRes.ok) {
      console.error(
        `Failed to update bucket org-vault (HTTP ${updateRes.status}): ${await updateRes.text()}`,
      );
      process.exit(1);
    }
    console.log(
      "Updated private bucket 'org-vault' (15 MB limit, allowed MIME types).",
    );
    process.exit(0);
  }

  console.log("Bucket 'org-vault' already exists (private) with expected limits.");
  process.exit(0);
}

const createRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
  method: 'POST',
  headers,
  body: JSON.stringify(BUCKET_CONFIG),
});

if (!createRes.ok) {
  console.error(
    `Failed to create bucket org-vault (HTTP ${createRes.status}): ${await createRes.text()}`,
  );
  process.exit(1);
}

console.log("Created private Supabase Storage bucket 'org-vault'.");
