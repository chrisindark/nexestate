import crypto from 'node:crypto';
import pg from 'pg';
import { loadApiEnv } from './env.mjs';

loadApiEnv();

/**
 * Idempotent PII encryption backfill script.
 * Encrypts legacy plaintext `id_proof_number` values into `id_proof_encrypted`,
 * `id_proof_masked`, `id_proof_hash`, and `id_proof_last4` across:
 *   - public.lodge_guests
 *   - public.dorm_residents
 *   - public.tenants
 *
 * Usage:
 *   PII_ENCRYPTION_KEY=... MIGRATION_DATABASE_URL=... node apps/api/scripts/backfill-pii-encryption.mjs
 *   (add --clear-plaintext only after verifying encrypted rows & backups)
 */

const CLEAR_PLAINTEXT = process.argv.includes('--clear-plaintext');
const DB_URL =
  process.env.MIGRATION_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL?.trim();
const SECRET = process.env.PII_ENCRYPTION_KEY?.trim();
const KEY_VERSION = Number.parseInt(process.env.PII_KEY_VERSION || '1', 10) || 1;

if (!DB_URL) {
  console.error('Missing MIGRATION_DATABASE_URL or DATABASE_URL');
  process.exit(1);
}
if (!SECRET || SECRET.length < 16) {
  console.error('Missing or too-short PII_ENCRYPTION_KEY (min 16 chars)');
  process.exit(1);
}

const encKey = crypto.createSecretKey(
  crypto.scryptSync(SECRET, 'nexestate-pii-enc-v1', 32),
);
const hashKey = crypto.scryptSync(SECRET, 'nexestate-pii-hash-v1', 32);

function normalize(raw) {
  return String(raw).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function mask(raw, type) {
  const cleaned = normalize(raw);
  if (!cleaned) return '••••';
  const t = String(type || '').toLowerCase();
  const last4 = cleaned.length >= 4 ? cleaned.slice(-4) : cleaned.slice(-2);
  if (/^\d{12}$/.test(cleaned) || t.includes('aadhaar') || t.includes('aadhar')) {
    return `XXXX-XXXX-${cleaned.slice(-4)}`;
  }
  if (/^[A-Z]{5}\d{4}[A-Z]$/.test(cleaned) || t === 'pan') {
    return cleaned.length === 10
      ? `${cleaned.slice(0, 2)}•••••${cleaned.slice(-3)}`
      : `••••••${last4}`;
  }
  if (cleaned.length <= 4) return `••${cleaned.slice(-1)}`;
  return `${'•'.repeat(Math.min(8, Math.max(4, cleaned.length - 4)))}${last4}`;
}

function encryptId(raw, type) {
  const trimmed = String(raw).trim();
  const normalized = normalize(trimmed);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const payload = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  return {
    encrypted: `enc:v1:${[
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      payload.toString('base64url'),
    ].join('.')}`,
    masked: mask(trimmed, type),
    hash: crypto.createHmac('sha256', hashKey).update(normalized).digest('hex'),
    last4: normalized.length >= 4 ? normalized.slice(-4) : normalized,
  };
}

const TABLES = ['lodge_guests', 'dorm_residents', 'tenants'];

async function run() {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    for (const table of TABLES) {
      let updated = 0;
      const res = await client.query(
        `SELECT id, id_proof_type, id_proof_number
         FROM public.${table}
         WHERE id_proof_number IS NOT NULL
           AND TRIM(id_proof_number) <> ''
           AND id_proof_encrypted IS NULL;`,
      );
      for (const row of res.rows) {
        const enc = encryptId(row.id_proof_number, row.id_proof_type);
        await client.query(
          `UPDATE public.${table}
           SET id_proof_encrypted = $1,
               id_proof_masked = $2,
               id_proof_hash = $3,
               id_proof_last4 = $4,
               id_key_version = $5
               ${CLEAR_PLAINTEXT ? ', id_proof_number = NULL' : ''}
           WHERE id = $6;`,
          [enc.encrypted, enc.masked, enc.hash, enc.last4, KEY_VERSION, row.id],
        );
        updated += 1;
      }

      if (CLEAR_PLAINTEXT) {
        const cleared = await client.query(
          `UPDATE public.${table}
           SET id_proof_number = NULL
           WHERE id_proof_encrypted IS NOT NULL
             AND id_proof_number IS NOT NULL;`,
        );
        console.log(
          `[${table}] encrypted ${updated} row(s), cleared ${cleared.rowCount ?? 0} already-encrypted plaintext row(s).`,
        );
      } else {
        console.log(`[${table}] encrypted ${updated} row(s).`);
      }
    }
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
