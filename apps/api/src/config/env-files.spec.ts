import { describe, expect, it } from 'vitest';
import { API_ROOT, resolveEnvFileNames, resolveEnvFiles } from './env-files.js';

describe('env-file resolution', () => {
  it('uses the chain-mcp order per NODE_ENV', () => {
    expect(resolveEnvFileNames('development', undefined)).toEqual([
      '.env.development.local',
      '.env.development',
      '.env.local',
      '.env',
    ]);
    expect(resolveEnvFileNames('production', undefined)).toEqual([
      '.env.production.local',
      '.env.production',
      '.env',
    ]);
    expect(resolveEnvFileNames('test', undefined)).toEqual([
      '.env.test.local',
      '.env.test',
    ]);
  });

  it('defaults to development when NODE_ENV is unset', () => {
    expect(resolveEnvFileNames('', undefined)[0]).toBe(
      '.env.development.local',
    );
  });

  it('honors an explicit ENV_FILE override for all environments', () => {
    expect(resolveEnvFileNames('production', '.env.ci')).toEqual(['.env.ci']);
    expect(resolveEnvFileNames('development', '  .env.local  ')).toEqual([
      '.env.local',
    ]);
  });

  it('resolves files against the API root regardless of cwd', () => {
    const files = resolveEnvFiles('development', undefined);
    expect(API_ROOT.endsWith('apps/api')).toBe(true);
    expect(files[0]).toBe(`${API_ROOT}/.env.development.local`);
    expect(files[3]).toBe(`${API_ROOT}/.env`);
  });
});
