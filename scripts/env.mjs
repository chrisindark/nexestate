import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolves env file candidates in highest-to-lowest precedence order for a
 * given NODE_ENV. Already-set process.env variables always win.
 *
 * - test:       .env.test.local, .env.test
 * - production: .env.production.local, .env.production, .env
 * - otherwise:  .env.development.local, .env.development, .env.local, .env
 *
 * An explicit ENV_FILE override restricts loading to that single file. When
 * none of the candidate files exist the caller keeps its in-code defaults.
 */
export function resolveEnvFiles(
  nodeEnv = process.env.NODE_ENV,
  explicitEnvFile = process.env.ENV_FILE,
) {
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

/**
 * Parses dotenv files into targetEnv without overriding keys that are already
 * defined. Earlier files win over later files. Returns loaded file paths.
 */
export function loadEnvFiles(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const targetEnv = options.env ?? process.env;
  const nodeEnv = options.nodeEnv ?? targetEnv.NODE_ENV;
  const explicitEnvFile = options.explicitEnvFile ?? targetEnv.ENV_FILE;
  const candidates = resolveEnvFiles(nodeEnv, explicitEnvFile);
  const loaded = [];

  for (const filename of candidates) {
    const envPath = path.resolve(rootDir, filename);
    if (!fs.existsSync(envPath)) continue;

    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim().replace(/^export\s+/, '');
      if (!line || line.startsWith('#')) continue;

      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = line.slice(0, eqIdx).trim();
      if (!key) continue;
      let value = line.slice(eqIdx + 1).trim();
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

      if (targetEnv[key] === undefined) {
        targetEnv[key] = value;
      }
    }
    loaded.push(envPath);
  }

  return loaded;
}
