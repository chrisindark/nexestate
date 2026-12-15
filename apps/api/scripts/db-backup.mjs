import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  API_ROOT,
  loadApiEnv,
  postgresCliConnection,
  resolveMigrationDatabaseUrl,
} from './db-client.mjs';

const DUMP_PREFIX = 'nexestate';
const DUMP_SUFFIX = '.dump';
const AUTH_PREFIX = 'auth-users';
const DEFAULT_RETENTION_DAYS = 30;
const AUTH_PAGE_SIZE = 1000;
const AUTH_FETCH_TIMEOUT_MS = 30_000;

export function backupStamp(date = new Date()) {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

export function backupFileName(date = new Date()) {
  return `${DUMP_PREFIX}-${backupStamp(date)}${DUMP_SUFFIX}`;
}

export function authBackupFileName(date = new Date()) {
  return `${AUTH_PREFIX}-${backupStamp(date)}.json`;
}

export function resolveRetentionDays() {
  const raw = process.env.BACKUP_RETENTION_DAYS?.trim();
  if (!raw) return DEFAULT_RETENTION_DAYS;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('BACKUP_RETENTION_DAYS must be a positive integer.');
  }
  return value;
}

export function resolveBackupDir() {
  const raw = process.env.BACKUP_DIR?.trim();
  return raw ? path.resolve(raw) : path.join(API_ROOT, '.backups');
}

/** Deletes dumps, checksum sidecars, and Auth exports older than retention. */
export function pruneBackups(dir, retentionDays, now = Date.now()) {
  if (!fs.existsSync(dir)) return [];
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const name of fs.readdirSync(dir)) {
    const isBackupArtifact =
      (name.startsWith(`${DUMP_PREFIX}-`) || name.startsWith(`${AUTH_PREFIX}-`)) &&
      (name.endsWith(DUMP_SUFFIX) ||
        name.endsWith(`${DUMP_SUFFIX}.sha256`) ||
        name.endsWith('.json') ||
        name.endsWith('.json.sha256'));
    if (!isBackupArtifact) continue;
    const filePath = path.join(dir, name);
    const stat = fs.statSync(filePath);
    if (stat.isFile() && stat.mtimeMs < cutoff) {
      fs.unlinkSync(filePath);
      removed.push(name);
    }
  }
  return removed;
}

export function sha256File(filePath) {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function writeChecksumSidecar(filePath) {
  const sidecarPath = `${filePath}.sha256`;
  fs.writeFileSync(sidecarPath, `${sha256File(filePath)}  ${path.basename(filePath)}\n`);
  return sidecarPath;
}

/** Fails loudly when pg_restore cannot read the dump (truncated/corrupt). */
export function verifyDumpFile(filePath) {
  const result = spawnSync('pg_restore', ['--list', filePath], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) {
    throw new Error(`pg_restore could not start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `pg_restore --list failed for ${path.basename(filePath)}: ${result.stderr?.toString().trim() || 'unknown error'}`,
    );
  }
}

// --- Auth users export -------------------------------------------------------
// Mirrors apps/api/src/common/supabase-admin.util.ts (scripts cannot import
// the TypeScript sources): modern opaque sb_secret_ keys go in `apikey` only;
// legacy service_role JWTs also need Authorization.
export function isOpaqueSupabaseApiKey(key) {
  return key.startsWith('sb_secret_') || key.startsWith('sb_publishable_');
}

export function buildSupabaseAdminHeaders(secretKey) {
  const headers = { apikey: secretKey, 'Content-Type': 'application/json' };
  if (!isOpaqueSupabaseApiKey(secretKey)) {
    headers.Authorization = `Bearer ${secretKey}`;
  }
  return headers;
}

export function resolveAuthBackupConfig() {
  loadApiEnv();
  const baseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') || null;
  const secretKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    null;
  return { baseUrl, secretKey };
}

const AUTH_USER_FIELDS = [
  'id',
  'email',
  'phone',
  'aud',
  'role',
  'app_metadata',
  'user_metadata',
  'created_at',
  'updated_at',
  'email_confirmed_at',
  'phone_confirmed_at',
  'last_sign_in_at',
  'banned_until',
];

/**
 * Keeps only the fields needed to recreate users (with the SAME ids, so
 * organization_members.user_id still matches) after a full project loss.
 * Password hashes are never returned by the Admin API and are stripped here
 * defensively; recovered users must reset passwords.
 */
export function sanitizeAuthUser(user) {
  const sanitized = {};
  for (const field of AUTH_USER_FIELDS) {
    if (user[field] !== undefined) sanitized[field] = user[field];
  }
  if (Array.isArray(user.identities)) {
    sanitized.identities = user.identities.map((identity) => ({
      id: identity.id,
      provider: identity.provider,
      identity_data: identity.identity_data ?? null,
      created_at: identity.created_at ?? null,
      updated_at: identity.updated_at ?? null,
    }));
  }
  return sanitized;
}

export async function fetchAllAuthUsers({ baseUrl, secretKey, fetchImpl = fetch }) {
  const headers = buildSupabaseAdminHeaders(secretKey);
  const users = [];
  for (let page = 1; ; page += 1) {
    const response = await fetchImpl(
      `${baseUrl}/auth/v1/admin/users?page=${page}&per_page=${AUTH_PAGE_SIZE}`,
      { headers, signal: AbortSignal.timeout(AUTH_FETCH_TIMEOUT_MS) },
    );
    if (!response.ok) {
      throw new Error(
        `Auth users export failed: HTTP ${response.status} from ${baseUrl}/auth/v1/admin/users`,
      );
    }
    const body = await response.json();
    const batch = Array.isArray(body?.users) ? body.users : [];
    users.push(...batch.map(sanitizeAuthUser));
    if (batch.length < AUTH_PAGE_SIZE) break;
  }
  return users;
}

/**
 * Exports Supabase Auth users to `auth-users-<stamp>.json` (+ checksum) in
 * the backup dir. Returns null when Auth is not configured at all (local-only
 * development) or explicitly disabled via BACKUP_AUTH_EXPORT=false. Throws
 * when partially configured or the API fails, so a scheduled run that silently
 * skips Auth users cannot look successful.
 */
export async function exportAuthUsers(backupDir, date = new Date()) {
  if (process.env.BACKUP_AUTH_EXPORT?.trim().toLowerCase() === 'false') {
    console.log('Auth users export disabled (BACKUP_AUTH_EXPORT=false); skipping.');
    return null;
  }
  const { baseUrl, secretKey } = resolveAuthBackupConfig();
  if (!baseUrl && !secretKey) {
    console.log(
      'SUPABASE_URL/SUPABASE_SECRET_KEY not configured; skipping Auth users export (local-only database).',
    );
    return null;
  }
  if (!baseUrl || !secretKey) {
    throw new Error(
      'Auth users export partially configured: set both SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY), or set BACKUP_AUTH_EXPORT=false.',
    );
  }
  const users = await fetchAllAuthUsers({ baseUrl, secretKey });
  const fileName = authBackupFileName(date);
  const filePath = path.join(backupDir, fileName);
  fs.writeFileSync(
    filePath,
    `${JSON.stringify({ exportedAt: date.toISOString(), projectUrl: baseUrl, userCount: users.length, users }, null, 2)}\n`,
  );
  writeChecksumSidecar(filePath);
  console.log(`Auth users backup complete: ${fileName} (${users.length} user(s)).`);
  return { filePath, userCount: users.length };
}

// --- Main --------------------------------------------------------------------

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

async function main() {
  loadApiEnv();
  const databaseUrl = resolveMigrationDatabaseUrl();
  const backupDir = resolveBackupDir();
  const retentionDays = resolveRetentionDays();
  fs.mkdirSync(backupDir, { recursive: true });

  const now = new Date();
  const fileName = backupFileName(now);
  const filePath = path.join(backupDir, fileName);

  console.log(`Backing up the database to ${filePath} ...`);
  // Prefer libpq env vars so the password never appears in the process list.
  const args = [
    '--schema=public',
    '--format=custom',
    '--compress=9',
    '--no-owner',
    '--no-privileges',
    '--file',
    filePath,
  ];
  const connection = postgresCliConnection(databaseUrl);
  const result = spawnSync('pg_dump', [...connection.args, ...args], {
    env: { ...process.env, ...connection.env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });

  if (result.error) {
    throw new Error(`pg_dump could not start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    fs.rmSync(filePath, { force: true });
    throw new Error(`pg_dump exited with status ${result.status}.`);
  }

  const { size } = fs.statSync(filePath);
  if (size < 1024) {
    fs.rmSync(filePath, { force: true });
    throw new Error('pg_dump produced an empty or truncated file.');
  }

  verifyDumpFile(filePath);
  writeChecksumSidecar(filePath);
  console.log(
    `Backup complete: ${fileName} (${formatBytes(size)}), verified with pg_restore --list.`,
  );

  // Auth export shares this run (same frequency, negligible size). A failure
  // here must fail the run so schedulers/alerts notice — the DB dump above is
  // already safely on disk either way.
  const authBackup = await exportAuthUsers(backupDir, now);

  const removed = pruneBackups(backupDir, retentionDays);
  if (removed.length > 0) {
    console.log(
      `Pruned ${removed.length} backup artifact(s) older than ${retentionDays} day(s).`,
    );
  }
  console.log(
    'Store an encrypted copy off this machine; a dump on the database host (or only on one laptop) is not a backup.',
  );
  return { filePath, authBackup };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(
      `Backup failed: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  });
}
