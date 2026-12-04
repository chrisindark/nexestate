#!/usr/bin/env node
/**
 * Audit Node/pnpm workspace dependencies for known vulnerabilities, enforcing strict gating.
 *
 * 1. Production runtime dependencies (`pnpm audit --prod --json`) allow ZERO high or
 *    critical advisories.
 * 2. Full workspace dependencies (`pnpm audit --json`, including build/lint dev toolchains)
 *    fail on any high or critical advisory unless explicitly tracked with justification in
 *    EXEMPT_ADVISORIES. Stale exemptions are reported so they do not linger.
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATING_SEVERITIES = new Set(['high', 'critical']);

// Advisories reachable ONLY through dev/build/lint toolchains with no patched upstream
// release or without affecting shipped runtime code. Remove an entry once fixed upstream.
const EXEMPT_ADVISORIES = {
  'GHSA-ghv9-86vm-4v8m':
    'cross-spawn command injection on Windows; reached only through apps/property-web eslint dev toolchain, never bundled or executed in runtime.',
  'GHSA-f269-vfmq-vjvj':
    'undici WebSocket 64-bit length overflow; reached only through dev-only @nestjs/mau dependency in apps/api.',
  'GHSA-vrm6-8vpv-qv8q':
    'undici WebSocket permessage-deflate DoS; reached only through dev-only @nestjs/mau dependency in apps/api.',
  'GHSA-v9p9-hfj2-hcw8':
    'undici WebSocket server_max_window_bits exception; reached only through dev-only @nestjs/mau dependency in apps/api.',
  'GHSA-rfgv-xxqx-mfg5':
    'undici WebSocket subprotocol DoS; reached only through dev-only @nestjs/mau dependency in apps/api.',
  'GHSA-2m5v-pch6-74hx':
    'undici Agent TLS options drop; reached only through dev-only @nestjs/mau dependency in apps/api.',
  'GHSA-qrxm-fqhp-jwvm':
    'undici TLS 1.2 renegotiation DoS; reached only through dev-only @nestjs/mau dependency in apps/api.',
  'GHSA-vxpw-j846-p89q':
    'undici WebSocket fragment count bypass DoS; reached only through dev-only @nestjs/mau dependency in apps/api.',
  'GHSA-ph9p-34f9-6g65':
    'tmp path traversal via unsanitized prefix/postfix; reached only through dev-only @nestjs/mau > inquirer > external-editor > tmp.',
};

function runPnpmAudit(args) {
  const proc = spawnSync('pnpm', ['audit', ...args, '--json'], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });

  if (proc.error) {
    console.error(`[audit:ERROR] Failed to invoke pnpm audit: ${proc.error.message}`);
    return { ok: false, advisories: {} };
  }

  let data;
  try {
    data = JSON.parse(proc.stdout || '{}');
  } catch {
    console.error(proc.stderr || proc.stdout || 'pnpm audit produced invalid JSON output');
    return { ok: false, advisories: {} };
  }

  if (data.error) {
    console.error(JSON.stringify(data.error, null, 2));
    return { ok: false, advisories: {} };
  }

  return { ok: true, advisories: data.advisories ?? {} };
}

function collectGatingAdvisories(advisoriesMap) {
  const results = new Map();
  for (const adv of Object.values(advisoriesMap)) {
    const severity = String(adv.severity || '').toLowerCase();
    if (!GATING_SEVERITIES.has(severity)) {
      continue;
    }
    const id = adv.github_advisory_id || String(adv.id || '');
    if (!id) continue;
    const paths = new Set();
    for (const finding of adv.findings ?? []) {
      for (const p of finding.paths ?? []) {
        paths.add(p);
      }
    }
    results.set(id, {
      id,
      severity,
      module: adv.module_name || 'unknown',
      title: adv.title || '',
      patched: adv.patched_versions || 'unknown',
      paths: [...paths].sort(),
    });
  }
  return results;
}

function main() {
  // 1. Strict zero-exemption check on production runtime dependencies.
  const prod = runPnpmAudit(['--prod']);
  if (!prod.ok) return 1;

  const prodViolations = [...collectGatingAdvisories(prod.advisories).values()];
  if (prodViolations.length > 0) {
    console.error('[audit:FAILURE] High/critical advisories found in production dependencies:');
    for (const v of prodViolations) {
      console.error(`  - ${v.id} (${v.severity}) [${v.module}]: ${v.title}`);
      console.error(`    Patched: ${v.patched}`);
      console.error(`    Paths: ${v.paths.slice(0, 5).join(', ')}`);
    }
    return 1;
  }

  // 2. Full workspace audit (including devDependencies) with tracked exemptions.
  const full = runPnpmAudit([]);
  if (!full.ok) return 1;

  const advisories = collectGatingAdvisories(full.advisories);
  const exempted = [];
  const violations = [];

  for (const id of [...advisories.keys()].sort()) {
    const adv = advisories.get(id);
    if (Object.hasOwn(EXEMPT_ADVISORIES, id)) {
      exempted.push(adv);
    } else {
      violations.push(adv);
    }
  }

  for (const adv of exempted) {
    console.log(
      `[audit:exempt] ${adv.id} (${adv.severity}) [${adv.module}]: ${adv.title}\n` +
        `               Reason: ${EXEMPT_ADVISORIES[adv.id]}`,
    );
  }

  const seenIds = new Set(exempted.map((a) => a.id));
  for (const id of Object.keys(EXEMPT_ADVISORIES).sort()) {
    if (!seenIds.has(id)) {
      console.log(
        `[audit:stale] ${id} is exempted but no longer reported; remove it from EXEMPT_ADVISORIES.`,
      );
    }
  }

  if (violations.length > 0) {
    console.error('[audit:FAILURE] Found vulnerabilities in non-exempt dependencies:');
    for (const v of violations) {
      console.error(
        `  - ${v.id} (${v.severity}) [${v.module}]: ${v.title}\n` +
          `    Patched: ${v.patched}\n` +
          `    Paths: ${v.paths.slice(0, 5).join(', ')}`,
      );
    }
    return 1;
  }

  console.log('[audit:SUCCESS] Production dependencies clean; all workspace advisories accounted for.');
  return 0;
}

process.exit(main());
