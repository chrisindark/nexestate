#!/usr/bin/env node
/**
 * Evaluates Vitest coverage-summary.json against calibrated thresholds
 * in scripts/coverage-thresholds.mjs and writes a Markdown summary for PR comments.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COVERAGE_THRESHOLDS } from './coverage-thresholds.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SUMMARY_PATH = resolve(ROOT, 'apps/api/coverage/coverage-summary.json');
const MARKDOWN_PATH = resolve(ROOT, 'apps/api/coverage/coverage-summary.md');
const METRICS = ['lines', 'statements', 'functions', 'branches'];

function main() {
  const writeSummary = process.argv.includes('--summary');
  if (!existsSync(SUMMARY_PATH)) {
    console.error(`[coverage:check] Missing ${SUMMARY_PATH}. Run coverage tests first.`);
    return 1;
  }

  const summary = JSON.parse(readFileSync(SUMMARY_PATH, 'utf8'));
  const total = summary.total ?? {};
  const failures = [];
  const rows = [];

  for (const metric of METRICS) {
    const pct = total[metric]?.pct;
    const floor = COVERAGE_THRESHOLDS.global[metric];
    const ok = typeof pct === 'number' && pct >= floor;
    if (!ok) {
      failures.push(
        `api: ${metric} ${typeof pct === 'number' ? `${pct.toFixed(2)}%` : 'missing'} < ${floor}%`,
      );
    }
    rows.push(
      `| ${metric} | ${typeof pct === 'number' ? `${pct.toFixed(2)}%` : 'missing'} | ${floor}% | ${ok ? 'PASS' : 'FAIL'} |`,
    );
  }

  const status = failures.length === 0 ? 'PASS' : 'FAIL';
  const markdown = [
    '## Coverage gate',
    '',
    'Package: `apps/api` (Vitest v8)',
    '',
    '| Metric | Measured | Floor | Status |',
    '| --- | ---: | ---: | :---: |',
    ...rows,
    '',
    `Overall: **${status}**`,
    '',
  ].join('\n');

  if (writeSummary) {
    mkdirSync(dirname(MARKDOWN_PATH), { recursive: true });
    writeFileSync(MARKDOWN_PATH, markdown, 'utf8');
  }

  console.log(markdown);
  if (failures.length > 0) {
    console.error('[coverage:check] Threshold failures:');
    for (const f of failures) console.error(`  - ${f}`);
    return 1;
  }
  console.log('[coverage:check] All coverage floors met.');
  return 0;
}

process.exit(main());
