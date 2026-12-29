#!/usr/bin/env node
/**
 * Validates that documented Nexestate capabilities in docs/capability-evidence.json
 * point to real source symbols, doc claims, and test files.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY_PATH = resolve(ROOT, 'docs/capability-evidence.json');

function fail(message) {
  console.error(`[docs:check] ERROR: ${message}`);
  process.exit(1);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function main() {
  if (!existsSync(REGISTRY_PATH)) fail(`Missing ${REGISTRY_PATH}`);
  let registry;
  try {
    registry = JSON.parse(readFileSync(REGISTRY_PATH, 'utf8'));
  } catch (err) {
    fail(`Invalid JSON in ${REGISTRY_PATH}: ${err.message}`);
  }

  const capabilities = registry.capabilities;
  if (!Array.isArray(capabilities) || capabilities.length === 0) {
    fail('docs/capability-evidence.json must contain a non-empty capabilities array');
  }

  const errors = [];
  for (const entry of capabilities) {
    const id = entry.id ?? '(unknown)';
    if (entry.doc && entry.claim) {
      const docPath = resolve(ROOT, entry.doc);
      if (!existsSync(docPath)) {
        errors.push(`${id}: missing doc file ${entry.doc}`);
      } else if (!readFileSync(docPath, 'utf8').includes(entry.claim)) {
        errors.push(`${id}: claim "${entry.claim}" not found in ${entry.doc}`);
      }
    }
    if (entry.source && entry.export) {
      const srcPath = resolve(ROOT, entry.source);
      if (!existsSync(srcPath)) {
        errors.push(`${id}: missing source file ${entry.source}`);
      } else {
        const re = new RegExp(`\\b${escapeRegExp(entry.export)}\\b`);
        if (!re.test(readFileSync(srcPath, 'utf8'))) {
          errors.push(`${id}: symbol "${entry.export}" not found in ${entry.source}`);
        }
      }
    }
    if (entry.test && entry.testNeedle) {
      const testPath = resolve(ROOT, entry.test);
      if (!existsSync(testPath)) {
        errors.push(`${id}: missing test file ${entry.test}`);
      } else if (!readFileSync(testPath, 'utf8').includes(entry.testNeedle)) {
        errors.push(`${id}: test needle "${entry.testNeedle}" not found in ${entry.test}`);
      }
    }
  }

  if (errors.length > 0) {
    for (const err of errors) console.error(`  - ${err}`);
    fail(`${errors.length} capability drift(s) detected.`);
  }
  console.log(
    `[docs:check] ${capabilities.length} documented capabilities checked; all point to real code and tests.`,
  );
}

main();
