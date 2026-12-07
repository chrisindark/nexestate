import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createMigrationClient,
  loadApiEnv,
  postgresCliConnection,
} from './db-client.mjs';

export function redactConnectionString(connectionString) {
  try {
    const parsed = new URL(connectionString);
    if (parsed.password) parsed.password = '***';
    return parsed.toString();
  } catch {
    return connectionString.replace(/:[^:@/]*@/, ':***@');
  }
}

/**
 * Groups a URL by the database it points at. Supabase's shared pooler puts the
 * project ref in the user name (`role.<ref>`), so include it; two projects on
 * the same pooler host otherwise look identical.
 */
export function connectionIdentity(connectionString) {
  try {
    const parsed = new URL(connectionString);
    const database = parsed.pathname.replace(/^\/+/, '');
    const user = decodeURIComponent(parsed.username).toLowerCase();
    const ref = user.includes('.') ? user.split('.').pop() : '';
    return `${ref}@${parsed.hostname.toLowerCase()}:${parsed.port || '5432'}/${database}`;
  } catch {
    return connectionString.trim();
  }
}

/**
 * Restores must target a scratch database. Refuse a URL that matches one of
 * the configured application databases unless explicitly overridden.
 */
export function assertRestoreTarget(target) {
  const configured = [
    process.env.DATABASE_URL,
    process.env.MIGRATION_DATABASE_URL,
    process.env.DIRECT_URL,
  ]
    .map((value) => value?.trim())
    .filter(Boolean);

  const targetIdentity = connectionIdentity(target);
  if (
    configured.some((url) => connectionIdentity(url) === targetIdentity) &&
    process.env.RESTORE_ALLOW_SAME_TARGET !== '1'
  ) {
    throw new Error(
      'RESTORE_DATABASE_URL matches a configured application database; refusing to restore into it. Set RESTORE_ALLOW_SAME_TARGET=1 only if you really mean to overwrite it.',
    );
  }
}

/**
 * Tables with data in the archive, minus migration bookkeeping (which the
 * target already owns after `db:migrate`). `pg_restore` has no
 * `--exclude-table-data`, so select the rest explicitly.
 */
export function listDataTables(filePath) {
  const listing = spawnSync('pg_restore', ['--list', filePath], {
    encoding: 'utf8',
  });
  if (listing.error || listing.status !== 0) {
    throw new Error(
      `pg_restore --list failed: ${listing.error?.message ?? listing.stderr?.trim()}`,
    );
  }
  const tables = new Set();
  for (const line of listing.stdout.split(/\r?\n/)) {
    const match = /^\d+;\s+\d+\s+\d+\s+TABLE DATA\s+(\S+)\s+(\S+)\s/.exec(line);
    // pg_restore's --table matches the bare table name, not schema.table.
    if (match) tables.add(match[2]);
  }
  tables.delete('schema_migrations');
  return [...tables];
}

/** Orders tables so every referenced table is restored before its dependents. */
async function orderTablesByDependencies(target, tables) {
  const client = createMigrationClient(target);
  let rows;
  try {
    await client.connect();
    ({ rows } = await client.query(`
      SELECT conrelid::regclass::text AS child,
             confrelid::regclass::text AS parent
        FROM pg_constraint
       WHERE contype = 'f'
         AND connamespace = 'public'::regnamespace
    `));
  } finally {
    await client.end();
  }

  const inScope = new Set(tables);
  const parents = new Map(tables.map((name) => [name, new Set()]));
  for (const row of rows) {
    const child = String(row.child).replace(/^public\./, '');
    const parent = String(row.parent).replace(/^public\./, '');
    if (child === parent || !inScope.has(child) || !inScope.has(parent)) {
      continue;
    }
    parents.get(child).add(parent);
  }

  const remaining = new Set(tables);
  const ordered = [];
  while (remaining.size > 0) {
    const ready = [...remaining]
      .filter((name) => [...parents.get(name)].every((p) => !remaining.has(p)))
      .sort();
    if (ready.length === 0) {
      throw new Error(
        `Cannot order tables because of cyclic foreign keys: ${[...remaining].sort().join(', ')}.`,
      );
    }
    for (const name of ready) {
      ordered.push(name);
      remaining.delete(name);
    }
  }
  return ordered;
}

async function main() {
  loadApiEnv();

  const argv = process.argv.slice(2);
  const dataOnly = argv.includes('--data-only');
  const fileArg = argv.find((arg) => !arg.startsWith('-'));
  if (!fileArg) {
    throw new Error('Usage: pnpm db:restore [--data-only] <path-to-dump-file>');
  }
  const filePath = path.resolve(fileArg);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Backup file not found: ${filePath}`);
  }

  const target = process.env.RESTORE_DATABASE_URL?.trim();
  if (!target) {
    throw new Error(
      'RESTORE_DATABASE_URL is required and must point at a scratch database, never the production one.',
    );
  }
  if (process.env.RESTORE_CONFIRM?.trim() !== 'restore') {
    throw new Error(
      'Set RESTORE_CONFIRM=restore to confirm that the target database will be overwritten.',
    );
  }
  assertRestoreTarget(target);

  console.warn(
    dataOnly
      ? `Restoring data from ${filePath} into ${redactConnectionString(target)}. The existing schema is kept and its rows are added.`
      : `Restoring ${filePath} into ${redactConnectionString(target)}. The public schema in that database is dropped and recreated.`,
  );

  if (!dataOnly) {
    // Recreate the schema instead of using `pg_restore --clean`: dropping a
    // policy with IF EXISTS still fails when its table is absent, so `--clean`
    // cannot restore into an empty database. The dump itself recreates
    // `public`.
    const reset = createMigrationClient(target);
    try {
      await reset.connect();
      await reset.query('DROP SCHEMA IF EXISTS public CASCADE;');
    } finally {
      await reset.end();
    }
  }

  const connection = postgresCliConnection(target);
  const env = { ...process.env, ...connection.env };

  if (dataOnly) {
    // Recovery path: run `pnpm db:migrate` on a fresh project first so schema,
    // roles and grants exist, then load only the rows. Supabase's postgres role
    // cannot disable triggers, so insert tables in foreign-key order instead.
    const tables = listDataTables(filePath);
    if (tables.length === 0) {
      throw new Error('The archive contains no table data to restore.');
    }
    const ordered = await orderTablesByDependencies(target, tables);
    console.warn(`Restoring ${ordered.length} table(s) in dependency order.`);
    for (const table of ordered) {
      const result = spawnSync(
        'pg_restore',
        [
          ...connection.args,
          '--data-only',
          '--single-transaction',
          `--table=${table}`,
          filePath,
        ],
        { env, stdio: ['ignore', 'inherit', 'inherit'] },
      );
      if (result.error) {
        throw new Error(`pg_restore could not start: ${result.error.message}`);
      }
      if (result.status !== 0) {
        throw new Error(
          `pg_restore failed for table "${table}" (status ${result.status}).`,
        );
      }
    }
    console.log(
      'Restore complete. Run the verification queries in docs/backups.md.',
    );
    return;
  }

  const result = spawnSync(
    'pg_restore',
    [...connection.args, '--no-owner', '--single-transaction', filePath],
    { env, stdio: ['ignore', 'inherit', 'inherit'] },
  );

  if (result.error) {
    throw new Error(`pg_restore could not start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`pg_restore exited with status ${result.status}.`);
  }
  console.log(
    'Restore complete. Run the verification queries in docs/backups.md.',
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(
      `Restore failed: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  });
}
