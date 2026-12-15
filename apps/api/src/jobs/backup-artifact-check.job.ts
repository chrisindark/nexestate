import fs from 'node:fs/promises';
import path from 'node:path';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { JobRunnerService } from './job-runner.service.js';

export const BACKUP_ARTIFACT_CHECK_JOB = 'backup-artifact-check';

/**
 * Conservative health-style verification of local backup artifacts & config.
 * Never fakes success: if no verified .dump + .sha256 pair exists on disk
 * (e.g. on ephemeral serverless without local backup storage), it throws so
 * the job run records `failed` with an explicit diagnostic reason.
 */
@Injectable()
export class BackupArtifactCheckJob implements OnModuleInit {
  constructor(private readonly runner: JobRunnerService) {}

  onModuleInit(): void {
    this.runner.registerJob(BACKUP_ARTIFACT_CHECK_JOB, () => this.execute());
  }

  async execute(): Promise<{
    backupDir: string;
    latestDump: string;
    sizeBytes: number;
    modifiedAt: string;
    hasSha256Sidecar: boolean;
    encryptionPassphraseConfigured: boolean;
  }> {
    const configuredDir = process.env.BACKUP_DIR?.trim();
    const backupDir = configuredDir
      ? path.resolve(configuredDir)
      : path.resolve(import.meta.dirname, '../../.backups');

    let entries: string[];
    try {
      entries = await fs.readdir(backupDir);
    } catch {
      throw new Error(
        `Backup directory not accessible (${backupDir}); local dump artifacts cannot be verified in this runtime.`,
      );
    }

    const dumps = entries
      .filter((name) => name.endsWith('.dump') || name.endsWith('.dump.enc'))
      .sort();
    if (dumps.length === 0) {
      throw new Error(
        `No .dump backup artifacts found in ${backupDir}. Run \`pnpm db:backup\` or configure BACKUP_DIR.`,
      );
    }

    const latestDump = dumps[dumps.length - 1]!;
    const dumpPath = path.join(backupDir, latestDump);
    // Encrypted dumps keep the sidecar of the plaintext dump
    // (`<name>.dump.sha256` beside `<name>.dump.enc`), matching db-backup.
    const sidecarBase = dumpPath.endsWith('.enc')
      ? dumpPath.slice(0, -'.enc'.length)
      : dumpPath;
    const sidecarPath = `${sidecarBase}.sha256`;

    const stat = await fs.stat(dumpPath);
    if (stat.size <= 0) {
      throw new Error(`Latest backup dump ${latestDump} is empty (0 bytes).`);
    }

    let hasSha256Sidecar = false;
    try {
      const sidecarStat = await fs.stat(sidecarPath);
      hasSha256Sidecar = sidecarStat.size > 0;
    } catch {
      hasSha256Sidecar = false;
    }

    if (!hasSha256Sidecar) {
      throw new Error(
        `Latest backup dump ${latestDump} is missing its .sha256 verification sidecar.`,
      );
    }

    return {
      backupDir,
      latestDump,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      hasSha256Sidecar,
      encryptionPassphraseConfigured: Boolean(
        process.env.BACKUP_ENCRYPTION_PASSPHRASE?.trim(),
      ),
    };
  }
}
