import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API_ROOT = path.resolve(
  fileURLToPath(new URL('../..', import.meta.url)),
);

/**
 * Resolves env file names in highest-to-lowest precedence order for a given
 * NODE_ENV. Values already present in the process environment always win.
 *
 * - test:       .env.test.local, .env.test
 * - production: .env.production.local, .env.production, .env
 * - otherwise:  .env.development.local, .env.development, .env.local, .env
 *
 * An explicit ENV_FILE override restricts loading to that single file.
 */
export function resolveEnvFileNames(
  nodeEnv = process.env.NODE_ENV,
  explicitEnvFile = process.env.ENV_FILE,
): string[] {
  const override = explicitEnvFile?.trim();
  if (override) {
    return [override];
  }
  const normalized = nodeEnv?.trim().toLowerCase() || 'development';
  if (normalized === 'test') {
    return ['.env.test.local', '.env.test'];
  }
  if (normalized === 'production') {
    return ['.env.production.local', '.env.production', '.env'];
  }
  return ['.env.development.local', '.env.development', '.env.local', '.env'];
}

export function resolveEnvFiles(
  nodeEnv = process.env.NODE_ENV,
  explicitEnvFile = process.env.ENV_FILE,
  rootDir = API_ROOT,
): string[] {
  return resolveEnvFileNames(nodeEnv, explicitEnvFile).map((filename) =>
    path.resolve(rootDir, filename),
  );
}
