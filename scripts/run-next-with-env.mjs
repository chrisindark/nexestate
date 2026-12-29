#!/usr/bin/env node
import { spawn } from 'node:child_process';
import path from 'node:path';
import { loadEnvFiles, resolveEnvFiles } from './env.mjs';

const [command, ...args] = process.argv.slice(2);
if (!command || !['dev', 'build', 'start'].includes(command)) {
  console.error(
    'Usage: run-next-with-env.mjs <dev|build|start> [...next args]',
  );
  process.exit(1);
}

const appRoot = process.cwd();
const nodeEnv =
  process.env.NODE_ENV?.trim().toLowerCase() ||
  (command === 'dev' ? 'development' : 'production');
const candidates = resolveEnvFiles(nodeEnv, process.env.ENV_FILE);
const loaded = loadEnvFiles({
  rootDir: appRoot,
  env: process.env,
  nodeEnv,
  explicitEnvFile: process.env.ENV_FILE,
});

const envLabel = process.env.ENV_FILE?.trim()
  ? `ENV_FILE=${process.env.ENV_FILE.trim()}`
  : loaded.length > 0
    ? candidates.join(' -> ')
    : `${nodeEnv} defaults (no env files found)`;
console.log(
  `[env] next ${command} (NODE_ENV=${nodeEnv}, env: ${envLabel})`,
);

const nextBin = path.join(appRoot, 'node_modules', 'next', 'dist', 'bin', 'next');
const child = spawn(process.execPath, [nextBin, command, ...args], {
  cwd: appRoot,
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: nodeEnv },
});

let exiting = false;
function shutdown(signal) {
  if (exiting) return;
  exiting = true;
  child.kill(signal);
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => shutdown(signal));
}
child.on('exit', (code, signal) => {
  if (signal) {
    process.exit(0);
  }
  process.exit(code ?? 1);
});
