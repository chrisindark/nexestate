import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Client } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const API_ROOT = path.resolve(__dirname, '..');
export const MIGRATIONS_DIR = path.join(API_ROOT, 'migrations');

/**
 * Loads variables from apps/api/.env into process.env without overwriting
 * variables already supplied by the shell, Docker, or platform runtime.
 */
export function loadApiEnv() {
  const envPath = path.join(API_ROOT, '.env');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Resolves the application role whose password is rotated after migrations.
 * Role names cannot be bound as query parameters, so restrict this to a simple
 * PostgreSQL identifier before interpolating it as a quoted identifier.
 */
export function resolveAppDbRole() {
  loadApiEnv();
  const role = process.env.APP_DB_ROLE?.trim() || 'nexestate_app';
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(role) || role.length > 63) {
    throw new Error(
      'APP_DB_ROLE must be a simple PostgreSQL identifier of at most 63 characters.',
    );
  }
  return role;
}

/**
 * Resolves the Postgres connection URL, preferring direct/session URLs for
 * migrations (required for session advisory locks on Supabase).
 */
export function resolveMigrationDatabaseUrl() {
  loadApiEnv();
  const url =
    process.env.MIGRATION_DATABASE_URL ||
    process.env.DIRECT_URL ||
    process.env.DATABASE_URL;

  if (!url) {
    throw new Error(
      'Missing database connection string. Set MIGRATION_DATABASE_URL, DIRECT_URL, or DATABASE_URL.',
    );
  }
  return url;
}

function shouldUseSsl(connectionString) {
  const explicit = process.env.DATABASE_SSL?.toLowerCase();
  if (explicit === 'true' || explicit === '1') return true;
  if (explicit === 'false' || explicit === '0') return false;

  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') return false;
    if (
      sslMode === 'require' ||
      sslMode === 'verify-full' ||
      sslMode === 'verify-ca'
    ) {
      return true;
    }

    const host = parsed.hostname.toLowerCase();
    const isLocalOrDockerHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'postgres' ||
      host.endsWith('.orb.local') ||
      host.endsWith('.internal');

    return !isLocalOrDockerHost;
  } catch {
    return false;
  }
}

export function createMigrationClient(
  connectionString = resolveMigrationDatabaseUrl(),
) {
  const ssl = shouldUseSsl(connectionString)
    ? { rejectUnauthorized: false }
    : false;

  return new Client({
    connectionString,
    ssl,
    application_name: 'nexestate-migrator',
    connectionTimeoutMillis: 15000,
  });
}

const URL_PARAM_TO_LIBPQ_ENV = {
  sslmode: 'PGSSLMODE',
  connect_timeout: 'PGCONNECT_TIMEOUT',
  application_name: 'PGAPPNAME',
  options: 'PGOPTIONS',
  target_session_attrs: 'PGTARGETSESSIONATTRS',
  sslrootcert: 'PGSSLROOTCERT',
  sslcert: 'PGSSLCERT',
  sslkey: 'PGSSLKEY',
};

/**
 * Converts a postgres:// URL into libpq environment variables so CLI tools
 * (`pg_dump`, `pg_restore`) receive the password without exposing it in the
 * process list. Returns null for keyword/value connection strings or URLs with
 * parameters this mapping does not know; callers then pass `--dbname` instead.
 */
export function postgresEnvFromUrl(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return null;
  }

  const env = {};
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (host) env.PGHOST = host;
  if (parsed.port) env.PGPORT = parsed.port;
  if (parsed.username) env.PGUSER = decodeURIComponent(parsed.username);
  if (parsed.password) env.PGPASSWORD = decodeURIComponent(parsed.password);

  const database = parsed.pathname.replace(/^\/+/, '');
  if (database) env.PGDATABASE = decodeURIComponent(database);

  for (const [param, value] of parsed.searchParams) {
    const key = URL_PARAM_TO_LIBPQ_ENV[param];
    if (!key) return null;
    env[key] = value;
  }

  return env;
}

/**
 * Builds the `--dbname` argument and environment for pg_dump/pg_restore.
 * `pg_restore` requires an explicit `--dbname`, so pass only the database name
 * and keep the password in the environment.
 */
export function postgresCliConnection(connectionString) {
  const env = postgresEnvFromUrl(connectionString);
  if (!env) {
    return { env: {}, args: ['--dbname', connectionString] };
  }
  return {
    env,
    args: ['--dbname', env.PGDATABASE || env.PGUSER || 'postgres'],
  };
}

export function listMigrationFiles() {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    return [];
  }

  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d+.*\.sql$/i.test(file))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

const MIGRATION_ARGS_USAGE =
  'Usage: migrate.mjs [--status] [--to=<migration-prefix-or-filename>]';

/**
 * Parses migrate.mjs CLI arguments (`--status`, `--to=<target>` or
 * `--to <target>`). Unknown options are rejected rather than ignored, so a
 * typo like `--tp=025` can never silently fall through to applying every
 * pending migration.
 */
export function parseMigrationArgs(args = []) {
  let statusOnly = false;
  let target = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    // pnpm forwards the `--` separator through every script layer, so
    // `pnpm db:migrate -- --to=025` arrives here as `-- --to=025`.
    if (arg === '--') {
      continue;
    } else if (arg === '--status') {
      statusOnly = true;
    } else if (arg === '--to') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`--to requires a migration target. ${MIGRATION_ARGS_USAGE}`);
      }
      target = value;
      i += 1;
    } else if (arg.startsWith('--to=')) {
      const value = arg.slice('--to='.length).trim();
      if (!value) {
        throw new Error(`--to requires a migration target. ${MIGRATION_ARGS_USAGE}`);
      }
      target = value;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown migration option "${arg}". ${MIGRATION_ARGS_USAGE}`);
    } else {
      throw new Error(
        `Unexpected argument "${arg}". Did you mean --to=${arg}? ${MIGRATION_ARGS_USAGE}`,
      );
    }
  }

  if (statusOnly && target) {
    throw new Error(
      `--to cannot be combined with --status. ${MIGRATION_ARGS_USAGE}`,
    );
  }

  return { statusOnly, target };
}

/**
 * Resolves a `--to` target (numeric prefix such as `025`, filename prefix
 * such as `025_jobs`, or full filename such as `025_jobs.sql`) to exactly
 * one migration file. Throws when nothing matches or the prefix is
 * ambiguous, so callers fail before touching the database.
 */
export function resolveMigrationTarget(files, target) {
  const raw = String(target ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.sql$/, '');
  if (!raw) {
    throw new Error(
      'Migration target must not be empty. Pass a numeric prefix (e.g. --to=025) or a full filename (e.g. --to=025_jobs.sql).',
    );
  }

  // An exact filename (with or without `.sql`) wins over prefix matches,
  // so `025_jobs.sql` still resolves if `025_jobs_extra.sql` also exists.
  const exact = files.filter(
    (file) => file.toLowerCase().replace(/\.sql$/, '') === raw,
  );
  if (exact.length === 1) {
    return exact[0];
  }

  let needle = raw;
  let matches = files.filter((file) =>
    file.toLowerCase().replace(/\.sql$/, '').startsWith(needle),
  );
  // Fall back to the zero-padded form only when the literal prefix matches
  // nothing, so `25` resolves to `025_*.sql` while `02` stays ambiguous.
  if (matches.length === 0 && /^\d+$/.test(raw)) {
    needle = raw.padStart(3, '0');
    matches = files.filter((file) =>
      file.toLowerCase().replace(/\.sql$/, '').startsWith(needle),
    );
  }

  if (matches.length === 0) {
    throw new Error(
      `Migration target "${target}" not found: no migration filename starts with "${needle}". Run "pnpm db:status" to list migrations.`,
    );
  }
  if (matches.length > 1) {
    throw new Error(
      `Migration target "${target}" is ambiguous; it matches: ${matches.join(', ')}. Pass a more specific prefix or the full filename.`,
    );
  }

  return matches[0];
}

/**
 * Returns the files up to and including the resolved target, preserving the
 * order given (callers pass the numerically sorted `listMigrationFiles()`).
 */
export function selectMigrationsUpTo(files, target) {
  const targetFile = resolveMigrationTarget(files, target);
  return files.slice(0, files.indexOf(targetFile) + 1);
}
