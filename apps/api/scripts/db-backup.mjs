import { spawnSync } from 'node:child_process';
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
const DEFAULT_RETENTION_DAYS = 14;

export function backupFileName(date = new Date()) {
  const stamp = date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  return `${DUMP_PREFIX}-${stamp}${DUMP_SUFFIX}`;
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

/** Deletes dumps older than the retention window. Returns the removed names. */
export function pruneBackups(dir, retentionDays, now = Date.now()) {
  if (!fs.existsSync(dir)) return [];
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith(`${DUMP_PREFIX}-`) || !name.endsWith(DUMP_SUFFIX)) {
      continue;
    }
    const filePath = path.join(dir, name);
    const stat = fs.statSync(filePath);
    if (stat.isFile() && stat.mtimeMs < cutoff) {
      fs.unlinkSync(filePath);
      removed.push(name);
    }
  }
  return removed;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function main() {
  loadApiEnv();
  const databaseUrl = resolveMigrationDatabaseUrl();
  const backupDir = resolveBackupDir();
  const retentionDays = resolveRetentionDays();
  fs.mkdirSync(backupDir, { recursive: true });

  const fileName = backupFileName();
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

  const removed = pruneBackups(backupDir, retentionDays);
  console.log(`Backup complete: ${fileName} (${formatBytes(size)}).`);
  if (removed.length > 0) {
    console.log(
      `Pruned ${removed.length} backup(s) older than ${retentionDays} day(s).`,
    );
  }
  console.log(
    'Upload this file to off-site storage; a dump on the database host is not a backup.',
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    main();
  } catch (error) {
    console.error(
      `Backup failed: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  }
}
