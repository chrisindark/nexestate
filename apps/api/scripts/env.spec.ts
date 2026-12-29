import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- plain ESM helper shared with the node scripts; no TS types.
import { loadApiEnv, resolveEnvFiles } from './env.mjs';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function makeTempEnvDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nexestate-env-test-'));
  tempDirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(dir, name), content, 'utf8');
  }
  return dir;
}

describe('API script env loading', () => {
  it('resolves env files strictly per NODE_ENV', () => {
    expect(resolveEnvFiles('development', undefined)).toEqual([
      '.env.development.local',
      '.env.development',
      '.env.local',
      '.env',
    ]);
    expect(resolveEnvFiles('production', undefined)).toEqual([
      '.env.production.local',
      '.env.production',
      '.env',
    ]);
    expect(resolveEnvFiles('test', undefined)).toEqual([
      '.env.test.local',
      '.env.test',
    ]);
    expect(resolveEnvFiles('production', '.env.staging')).toEqual([
      '.env.staging',
    ]);
  });

  it('loads dev files in order, keeps shell env, and skips prod/test files', async () => {
    const dir = await makeTempEnvDir({
      '.env': 'SHARED=base\nONLY_BASE=yes\n',
      '.env.local': 'SHARED=local\nONLY_LOCAL=yes\n',
      '.env.development': 'SHARED=dev\nONLY_DEV=yes\n',
      '.env.development.local': 'SHARED=dev-local\nONLY_DEV_LOCAL=yes\n',
      '.env.test': 'SHARED=test\nONLY_TEST=yes\n',
    });

    const devEnv: Record<string, string | undefined> = { SHARED: 'shell' };
    loadApiEnv({ rootDir: dir, env: devEnv, nodeEnv: 'development' });
    expect(devEnv.SHARED).toBe('shell');
    expect(devEnv.ONLY_DEV_LOCAL).toBe('yes');
    expect(devEnv.ONLY_DEV).toBe('yes');
    expect(devEnv.ONLY_LOCAL).toBe('yes');
    expect(devEnv.ONLY_BASE).toBe('yes');
    expect(devEnv.ONLY_TEST).toBeUndefined();

    const withoutShell: Record<string, string | undefined> = {};
    loadApiEnv({ rootDir: dir, env: withoutShell, nodeEnv: 'development' });
    expect(withoutShell.SHARED).toBe('dev-local');

    const prodEnv: Record<string, string | undefined> = {};
    loadApiEnv({ rootDir: dir, env: prodEnv, nodeEnv: 'production' });
    expect(prodEnv.SHARED).toBe('base');
    expect(prodEnv.ONLY_BASE).toBe('yes');
    expect(prodEnv.ONLY_DEV).toBeUndefined();
    expect(prodEnv.ONLY_LOCAL).toBeUndefined();

    const testEnv: Record<string, string | undefined> = {};
    loadApiEnv({ rootDir: dir, env: testEnv, nodeEnv: 'test' });
    expect(testEnv.SHARED).toBe('test');
    expect(testEnv.ONLY_TEST).toBe('yes');
    expect(testEnv.ONLY_BASE).toBeUndefined();
    expect(testEnv.ONLY_DEV).toBeUndefined();
  });

  it('leaves defaults untouched when no env files exist', async () => {
    const dir = await makeTempEnvDir({});
    const env: Record<string, string | undefined> = {};
    expect(loadApiEnv({ rootDir: dir, env, nodeEnv: 'development' })).toEqual(
      [],
    );
    expect(env).toEqual({});
  });
});
