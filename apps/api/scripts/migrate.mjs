import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  MIGRATIONS_DIR,
  createMigrationClient,
  listMigrationFiles,
  loadApiEnv,
  parseMigrationArgs,
  resolveMigrationTarget,
  selectMigrationsUpTo,
} from './db-client.mjs';

loadApiEnv();

// Fixed 64-bit advisory lock key unique to Nexestate schema migrations.
const ADVISORY_LOCK_KEY = '8472910462819';
const DEFAULT_LOCK_TIMEOUT = process.env.MIGRATION_LOCK_TIMEOUT || '5s';

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * Splits a SQL script into individual statements for non-transactional runs
 * (e.g. CREATE INDEX CONCURRENTLY), respecting comments, string literals,
 * and PostgreSQL dollar-quoted blocks ($tag$...$tag$).
 */
function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let i = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag = null;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      i += 1;
      continue;
    }

    if (inBlockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        inBlockComment = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length;
        dollarTag = null;
        continue;
      }
      current += ch;
      i += 1;
      continue;
    }

    if (inSingleQuote) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingleQuote = false;
      i += 1;
      continue;
    }

    if (inDoubleQuote) {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDoubleQuote = false;
      i += 1;
      continue;
    }

    if (ch === '-' && next === '-') {
      current += '--';
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      current += '/*';
      inBlockComment = true;
      i += 2;
      continue;
    }

    if (ch === "'") {
      current += ch;
      inSingleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '"') {
      current += ch;
      inDoubleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '$') {
      const rest = sql.slice(i);
      const match = rest.match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (match) {
        dollarTag = match[0];
        current += dollarTag;
        i += dollarTag.length;
        continue;
      }
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      execution_ms INTEGER NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

async function fetchAppliedMigrations(client) {
  const { rows } = await client.query(
    'SELECT filename, checksum, applied_at FROM schema_migrations ORDER BY filename ASC',
  );
  return new Map(rows.map((r) => [r.filename, r]));
}

async function printStatus(client) {
  const files = listMigrationFiles();
  const { rows } = await client.query(`
    SELECT to_regclass('public.schema_migrations') AS tbl;
  `);

  const applied = rows[0]?.tbl
    ? await fetchAppliedMigrations(client)
    : new Map();

  if (files.length === 0) {
    console.log(`No migration files found in ${MIGRATIONS_DIR}`);
    return;
  }

  console.log('Migration status:');
  for (const file of files) {
    const content = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const checksum = sha256(content);
    const record = applied.get(file);
    if (!record) {
      console.log(`  [PENDING] ${file}`);
    } else if (record.checksum !== checksum) {
      console.log(`  [DRIFT!]  ${file} (applied ${record.applied_at.toISOString()}, checksum mismatch)`);
    } else {
      console.log(`  [APPLIED] ${file} (${record.applied_at.toISOString()})`);
    }
  }
}

async function runMigrations(client, targetFile = null) {
  const allFiles = listMigrationFiles();
  const files = targetFile
    ? selectMigrationsUpTo(allFiles, targetFile)
    : allFiles;
  if (files.length === 0) {
    console.log(`No migration files found in ${MIGRATIONS_DIR}`);
    return;
  }

  // Allow long backfills/index builds without hitting default statement timeouts,
  // while bounding lock waits so DDL never piles up behind production queries.
  await client.query('SET statement_timeout = 0;');
  await client.query(`SET lock_timeout = '${DEFAULT_LOCK_TIMEOUT.replace(/'/g, "''")}';`);

  console.log(`Acquiring migration advisory lock (${ADVISORY_LOCK_KEY})...`);
  await client.query('SELECT pg_advisory_lock($1::bigint);', [ADVISORY_LOCK_KEY]);

  try {
    await ensureMigrationsTable(client);
    const applied = await fetchAppliedMigrations(client);
    let appliedCount = 0;

    if (targetFile) {
      console.log(
        `Applying migrations up to ${targetFile} (${files.length} file(s) in range)...`,
      );
    }

    for (const file of files) {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const checksum = sha256(sql);
      const existing = applied.get(file);

      if (existing) {
        if (existing.checksum !== checksum) {
          throw new Error(
            `Checksum mismatch for already-applied migration "${file}". Never edit an applied migration; add a new numbered migration instead.`,
          );
        }
        continue;
      }

      const noTransaction = /^--\s*migrate:no-transaction\b/im.test(sql);
      const startedAt = Date.now();
      console.log(
        `Applying ${file}${noTransaction ? ' (non-transactional mode)' : ''}...`,
      );

      if (noTransaction) {
        // Non-transactional migrations (e.g. CREATE INDEX CONCURRENTLY) run statement-by-statement.
        const statements = splitSqlStatements(sql);
        for (const stmt of statements) {
          await client.query(stmt);
        }
        const elapsedMs = Date.now() - startedAt;
        await client.query(
          'INSERT INTO schema_migrations (filename, checksum, execution_ms) VALUES ($1, $2, $3);',
          [file, checksum, elapsedMs],
        );
      } else {
        await client.query('BEGIN;');
        try {
          await client.query(sql);
          const elapsedMs = Date.now() - startedAt;
          await client.query(
            'INSERT INTO schema_migrations (filename, checksum, execution_ms) VALUES ($1, $2, $3);',
            [file, checksum, elapsedMs],
          );
          await client.query('COMMIT;');
        } catch (err) {
          await client.query('ROLLBACK;');
          throw err;
        }
      }

      appliedCount += 1;
      console.log(`Applied ${file} in ${Date.now() - startedAt}ms.`);
    }

    if (appliedCount === 0) {
      console.log(
        targetFile
          ? `No pending migrations up to ${targetFile}.`
          : 'Database schema is up to date (0 pending migrations).',
      );
    } else {
      console.log(
        `Successfully applied ${appliedCount} migration(s)${targetFile ? ` up to ${targetFile}` : ''}.`,
      );
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1::bigint);', [ADVISORY_LOCK_KEY]).catch(() => {});
  }
}

async function main() {
  const { statusOnly, target } = parseMigrationArgs(process.argv.slice(2));
  // Resolve/validate the --to target before connecting, so an unknown or
  // ambiguous target fails fast and can never run every pending migration.
  const targetFile = target
    ? resolveMigrationTarget(listMigrationFiles(), target)
    : null;

  const client = createMigrationClient();
  await client.connect();

  try {
    if (statusOnly) {
      await printStatus(client);
    } else {
      await runMigrations(client, targetFile);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
});
