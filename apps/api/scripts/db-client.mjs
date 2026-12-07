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
