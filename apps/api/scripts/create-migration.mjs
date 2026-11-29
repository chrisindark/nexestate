import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR, listMigrationFiles } from './db-client.mjs';

const rawName = process.argv.slice(2).join('_').trim();
if (!rawName) {
  console.error('Usage: pnpm db:create <migration_name>');
  process.exit(1);
}

const slug = rawName
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

if (!slug) {
  console.error('Migration name must contain alphanumeric characters.');
  process.exit(1);
}

fs.mkdirSync(MIGRATIONS_DIR, { recursive: true });
const existing = listMigrationFiles();
const lastNum = existing.reduce((max, file) => {
  const match = file.match(/^(\d+)/);
  return match ? Math.max(max, Number.parseInt(match[1], 10)) : max;
}, 0);

const nextPrefix = String(lastNum + 1).padStart(3, '0');
const filename = `${nextPrefix}_${slug}.sql`;
const fullPath = path.join(MIGRATIONS_DIR, filename);

const template = `-- ============================================================================
-- Migration: ${filename}
-- Notes:
--   - Runs inside a transaction by default with lock_timeout bounded (default 5s).
--   - For large-table CONCURRENTLY indexes, add "-- migrate:no-transaction" on
--     line 1 and run each CONCURRENTLY statement separately.
-- ============================================================================

`;

fs.writeFileSync(fullPath, template, 'utf8');
console.log(`Created migration: ${fullPath}`);
