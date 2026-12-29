#!/usr/bin/env node
/**
 * Verifies that the committed OpenAPI artifact and generated API client types
 * match what the current NestJS controllers produce. Runs without relying on
 * git state so it works locally and in CI after `apps/api` is built.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACT_PATH = path.join(ROOT_DIR, 'apps/api/openapi.json');
const TYPES_PATH = path.join(ROOT_DIR, 'packages/api-client/src/openapi.d.ts');
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const SCOPE_PREFIX = '/api/v1/';

function fail(message) {
  console.error(`[check:openapi] ${message}`);
  process.exit(1);
}

function assertCleanContract(spec) {
  const paths = Object.keys(spec.paths ?? {});
  if (paths.length === 0) fail('artifact has no paths');
  const badPaths = paths.filter((pathKey) => !pathKey.startsWith(SCOPE_PREFIX));
  if (badPaths.length > 0) {
    fail(`non-/api/v1/* paths in artifact: ${badPaths.slice(0, 5).join(', ')}`);
  }
  if (!Array.isArray(spec.servers) || spec.servers.length === 0) {
    fail('artifact must declare a deterministic server URL');
  }
  const operationIds = [];
  const emptyDescriptions = [];
  for (const [pathKey, pathItem] of Object.entries(spec.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem?.[method];
      if (!operation) continue;
      operationIds.push(operation.operationId);
      for (const [status, response] of Object.entries(operation.responses ?? {})) {
        if (!response?.description || !String(response.description).trim()) {
          emptyDescriptions.push(`${method.toUpperCase()} ${pathKey} -> ${status}`);
        }
      }
    }
  }
  if (operationIds.some((id) => typeof id !== 'string' || id.length === 0)) {
    fail('every operation must have a non-empty operationId');
  }
  if (new Set(operationIds).size !== operationIds.length) {
    fail('operationIds must be unique');
  }
  if (emptyDescriptions.length > 0) {
    fail(`empty response descriptions: ${emptyDescriptions.slice(0, 5).join(', ')}`);
  }
}

const tempDir = mkdtempSync(path.join(tmpdir(), 'nexestate-openapi-'));
try {
  const tempArtifact = path.join(tempDir, 'openapi.json');
  const tempTypes = path.join(tempDir, 'openapi.d.ts');

  execFileSync('pnpm', ['--filter', 'api', 'run', 'build'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });
  execFileSync('node', ['apps/api/scripts/generate-openapi.mjs', tempArtifact], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });
  const generatedSpec = JSON.parse(readFileSync(tempArtifact, 'utf8'));
  assertCleanContract(generatedSpec);

  const committedSpec = readFileSync(ARTIFACT_PATH, 'utf8');
  const freshSpec = readFileSync(tempArtifact, 'utf8');
  if (committedSpec !== freshSpec) {
    fail(
      'apps/api/openapi.json is stale. Run `pnpm generate:openapi` and commit the result.',
    );
  }

  execFileSync(
    'pnpm',
    [
      '--filter',
      '@nexestate/api-client',
      'exec',
      'openapi-typescript',
      tempArtifact,
      '-o',
      tempTypes,
    ],
    { cwd: ROOT_DIR, stdio: 'inherit' },
  );
  const committedTypes = readFileSync(TYPES_PATH, 'utf8');
  const freshTypes = readFileSync(tempTypes, 'utf8');
  if (committedTypes !== freshTypes) {
    fail(
      'packages/api-client/src/openapi.d.ts is stale. Run `pnpm generate:openapi` and commit the result.',
    );
  }

  console.log(
    `[check:openapi] OK — ${Object.keys(generatedSpec.paths).length} paths match committed artifact and client types.`,
  );
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
