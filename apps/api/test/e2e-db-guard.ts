import fs from 'node:fs';
import path from 'node:path';
import { resolveEnvFileNames } from '../src/config/env-files.js';

/**
 * Safety guard for the e2e suites.
 *
 * The e2e specs boot the real Nest app against a real database and exercise
 * write endpoints: they create organizations, properties, tenants, leases,
 * rent payments, finance transactions, POS checkouts, and more, then delete
 * the test organizations in `afterAll`. That is only safe against a local or
 * dedicated test database. When `apps/api/.env` points `DATABASE_URL` at the
 * production Supabase pooler (its current state on dev machines), running
 * `pnpm test:e2e` would create and delete records in production.
 *
 * This module resolves the database URL exactly the way the app will
 * (`DATABASE_URL`, then `DIRECT_URL`, then the local fallback in
 * `src/config/configuration.ts`) with the same env precedence Nest applies
 * (`ConfigModule` loads env files in NODE_ENV-aware order without overriding
 * values already set, and shell env wins over all of them). If the effective
 * host is not local, the e2e run is refused before any spec can connect.
 *
 * Set `TEST_E2E_ALLOW_REMOTE_DB=true` to deliberately override the guard for
 * a dedicated staging/test database on a remote host.
 */

export const E2E_ALLOW_REMOTE_DB_ENV = 'TEST_E2E_ALLOW_REMOTE_DB';

const LOCAL_DATABASE_KEYS = ['DATABASE_URL', 'DIRECT_URL'] as const;

const LOCAL_HOST_EXACT = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  'postgres',
  'host.docker.internal',
]);

const LOCAL_HOST_SUFFIXES = ['.orb.local', '.internal', '.local'];

export interface E2eDatabaseRisk {
  key: (typeof LOCAL_DATABASE_KEYS)[number];
  url: string;
  host: string | undefined;
  reason: 'remote-host' | 'unparseable-url';
}

type EnvSource = Record<string, string | undefined>;

function isTruthy(value: string | undefined): boolean {
  const raw = value?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export function isAllowRemoteDatabaseEnabled(env: EnvSource): boolean {
  return isTruthy(env[E2E_ALLOW_REMOTE_DB_ENV]);
}

/**
 * Local hosts mirror the non-SSL local detection in `resolveSsl`
 * (`src/config/configuration.ts`): loopback, the OrbStack `.orb.local`
 * hostname, docker-compose service names, and `*.internal` names. Bare
 * single-label hosts (no dot) are container/service names, never public
 * database endpoints, so they count as local too.
 */
export function isLocalDatabaseHost(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/\.$/, '');
  if (!host) return false;
  if (LOCAL_HOST_EXACT.has(host)) return true;
  if (!host.includes('.')) return true;
  return LOCAL_HOST_SUFFIXES.some(
    (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
  );
}

/** Minimal dotenv parser sufficient for the committed env files. */
export function parseEnvFile(content: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key) continue;
    let value = line.slice(eq + 1).trim();
    const quote = value[0];
    if (
      (quote === '"' || quote === "'") &&
      value.length >= 2 &&
      value.endsWith(quote)
    ) {
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
      }
    } else {
      value = value.split(/\s+#/)[0]?.trim() ?? '';
    }
    values[key] = value;
  }
  return values;
}

/** Merge env sources; earlier sources win, matching dotenv no-override. */
export function mergeEnvPrecedence(
  ...sources: EnvSource[]
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const source of sources) {
    for (const [key, value] of Object.entries(source)) {
      if (value !== undefined && !(key in merged)) {
        merged[key] = value;
      }
    }
  }
  return merged;
}

export function resolveEffectiveDatabaseUrl(
  env: EnvSource,
): { key: (typeof LOCAL_DATABASE_KEYS)[number]; url: string } | undefined {
  for (const key of LOCAL_DATABASE_KEYS) {
    const url = env[key]?.trim();
    if (url) return { key, url };
  }
  return undefined;
}

/**
 * Returns the risk posed by the effective database URL, or `null` when it is
 * safe for e2e (local host, or the local OrbStack fallback when no URL is
 * configured at all).
 */
export function getE2eDatabaseRisk(env: EnvSource): E2eDatabaseRisk | null {
  const resolved = resolveEffectiveDatabaseUrl(env);
  if (!resolved) return null;
  let host: string | undefined;
  try {
    host = new URL(resolved.url).hostname || undefined;
  } catch {
    return { ...resolved, host: undefined, reason: 'unparseable-url' };
  }
  if (!host) {
    return { ...resolved, host: undefined, reason: 'unparseable-url' };
  }
  if (isLocalDatabaseHost(host)) return null;
  return { ...resolved, host, reason: 'remote-host' };
}

export function assertE2eDatabaseIsSafe(env: EnvSource): void {
  if (isAllowRemoteDatabaseEnabled(env)) return;
  const risk = getE2eDatabaseRisk(env);
  if (!risk) return;
  const hostDescription = risk.host
    ? ` (${risk.key} host: ${risk.host})`
    : ` (${risk.key} is not a parseable URL)`;
  throw new Error(
    [
      `Refusing to run e2e tests against a non-local database${hostDescription}.`,
      '',
      'The e2e suites create and delete real records (organizations, properties,',
      'tenants, leases, rent payments, POS checkouts). Point DATABASE_URL at a',
      'local or dedicated test database, e.g.',
      'postgresql://nexestate_app:nexestate_app@localhost:5432/nexestate',
      `or set ${E2E_ALLOW_REMOTE_DB_ENV}=true to override for a dedicated staging database.`,
    ].join('\n'),
  );
}

function readEnvFileIfPresent(filePath: string): Record<string, string> {
  try {
    return parseEnvFile(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Effective env for the guard: shell env first, then the same NODE_ENV-aware
 * env file order Nest's `ConfigModule` applies in this app
 * (`src/config/config.module.ts`).
 */
export function loadE2eGuardEnv(): Record<string, string> {
  const apiRoot = path.resolve(import.meta.dirname, '..');
  const files = resolveEnvFileNames(process.env.NODE_ENV, process.env.ENV_FILE);
  return mergeEnvPrecedence(
    process.env,
    ...files.map((file) => readEnvFileIfPresent(path.join(apiRoot, file))),
  );
}

export function assertE2eDatabaseIsSafeFromDisk(): void {
  assertE2eDatabaseIsSafe(loadE2eGuardEnv());
}
