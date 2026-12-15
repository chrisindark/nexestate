import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain ESM helper shared with the node migration scripts; no TS types.
import {
  parseMigrationArgs,
  resolveMigrationTarget,
  selectMigrationsUpTo,
} from './db-client.mjs';

const FILES = [
  '001_initial.sql',
  '025_jobs.sql',
  '026_organization_exports.sql',
  '027_dual_product_plans.sql',
];

describe('parseMigrationArgs', () => {
  it('defaults to applying all migrations', () => {
    expect(parseMigrationArgs([])).toEqual({
      statusOnly: false,
      target: null,
    });
  });

  it('parses --status', () => {
    expect(parseMigrationArgs(['--status'])).toEqual({
      statusOnly: true,
      target: null,
    });
  });

  it('parses --to=<target> and --to <target>', () => {
    expect(parseMigrationArgs(['--to=025'])).toEqual({
      statusOnly: false,
      target: '025',
    });
    expect(parseMigrationArgs(['--to=025_jobs.sql'])).toEqual({
      statusOnly: false,
      target: '025_jobs.sql',
    });
    expect(parseMigrationArgs(['--to', '026_organization_exports.sql'])).toEqual(
      {
        statusOnly: false,
        target: '026_organization_exports.sql',
      },
    );
  });

  it('tolerates the -- separator pnpm forwards from the root script', () => {
    expect(parseMigrationArgs(['--', '--to=025'])).toEqual({
      statusOnly: false,
      target: '025',
    });
    expect(parseMigrationArgs(['--', '--status'])).toEqual({
      statusOnly: true,
      target: null,
    });
  });

  it('rejects --to without a value', () => {
    expect(() => parseMigrationArgs(['--to='])).toThrow(
      /--to requires a migration target/,
    );
    expect(() => parseMigrationArgs(['--to'])).toThrow(
      /--to requires a migration target/,
    );
    expect(() => parseMigrationArgs(['--to', '--status'])).toThrow(
      /--to requires a migration target/,
    );
  });

  it('rejects unknown options instead of ignoring them', () => {
    expect(() => parseMigrationArgs(['--tp=025'])).toThrow(
      /Unknown migration option "--tp=025"/,
    );
  });

  it('rejects a bare positional filename and suggests --to', () => {
    expect(() => parseMigrationArgs(['025_jobs.sql'])).toThrow(
      /Did you mean --to=025_jobs\.sql/,
    );
  });

  it('rejects combining --to with --status', () => {
    expect(() => parseMigrationArgs(['--status', '--to=025'])).toThrow(
      /cannot be combined/,
    );
  });
});

describe('resolveMigrationTarget', () => {
  it('resolves a numeric prefix, with or without zero-padding', () => {
    expect(resolveMigrationTarget(FILES, '025')).toBe('025_jobs.sql');
    expect(resolveMigrationTarget(FILES, '25')).toBe('025_jobs.sql');
  });

  it('resolves a filename prefix and a full filename', () => {
    expect(resolveMigrationTarget(FILES, '025_jobs')).toBe('025_jobs.sql');
    expect(resolveMigrationTarget(FILES, '025_jobs.sql')).toBe('025_jobs.sql');
    expect(resolveMigrationTarget(FILES, '027_dual_product_plans.sql')).toBe(
      '027_dual_product_plans.sql',
    );
  });

  it('prefers an exact filename over longer prefix matches', () => {
    const files = [...FILES, '025_jobs_extra.sql'];
    expect(resolveMigrationTarget(files, '025_jobs.sql')).toBe('025_jobs.sql');
    expect(resolveMigrationTarget(files, '025_jobs')).toBe('025_jobs.sql');
    expect(() => resolveMigrationTarget(files, '025_job')).toThrow(
      /ambiguous/,
    );
  });

  it('throws for an ambiguous prefix, listing the matches', () => {
    expect(() => resolveMigrationTarget(FILES, '02')).toThrow(
      /ambiguous.*025_jobs\.sql.*026_organization_exports\.sql.*027_dual_product_plans\.sql/s,
    );
  });

  it('throws when no migration matches', () => {
    expect(() => resolveMigrationTarget(FILES, '999')).toThrow(/not found/);
    expect(() => resolveMigrationTarget(FILES, 'jobs')).toThrow(/not found/);
  });

  it('throws for an empty target', () => {
    expect(() => resolveMigrationTarget(FILES, '')).toThrow(/must not be empty/);
    expect(() => resolveMigrationTarget(FILES, '  ')).toThrow(
      /must not be empty/,
    );
  });
});

describe('selectMigrationsUpTo', () => {
  it('selects files up to and including the target only', () => {
    expect(selectMigrationsUpTo(FILES, '025')).toEqual([
      '001_initial.sql',
      '025_jobs.sql',
    ]);
    expect(selectMigrationsUpTo(FILES, '026_organization_exports.sql')).toEqual(
      ['001_initial.sql', '025_jobs.sql', '026_organization_exports.sql'],
    );
  });

  it('selects every file when the target is the last migration', () => {
    expect(selectMigrationsUpTo(FILES, '027')).toEqual(FILES);
  });
});
