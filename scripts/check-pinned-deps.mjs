#!/usr/bin/env node
/**
 * Enforce Nexestate's strict version-pinning policy across workspace package.json files:
 * no carets (^), tildes (~), wildcards (*), comparators (<, >, =, ||), or floating tags.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFESTS = [
  'package.json',
  'apps/api/package.json',
  'apps/pms-web/package.json',
  'apps/pos-web/package.json',
  'apps/property-web/package.json',
  'packages/types/package.json',
  'packages/supabase/package.json',
  'packages/api-client/package.json',
  'packages/auth/package.json',
  'packages/pos-ui/package.json',
  'packages/pms-ui/package.json',
  'packages/ui/package.json',
];
const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const UNPINNED_RE = /(^[\^~*<>=]|^\s*latest\s*$|\|\||\s+x(\.|$)|\.x(\.|$))/i;

function isAllowedProtocol(spec) {
  return spec.startsWith('workspace:') || spec.startsWith('file:') || spec.startsWith('link:');
}

function main() {
  const violations = [];

  for (const rel of MANIFESTS) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) {
      violations.push(`${rel}: missing manifest`);
      continue;
    }
    const pkg = JSON.parse(fs.readFileSync(full, 'utf8'));
    for (const section of SECTIONS) {
      const deps = pkg[section];
      if (!deps || typeof deps !== 'object') continue;
      for (const [name, version] of Object.entries(deps)) {
        if (typeof version !== 'string') continue;
        if (isAllowedProtocol(version)) continue;
        if (UNPINNED_RE.test(version.trim())) {
          violations.push(`${rel} [${section}] ${name}: "${version}" is not strictly pinned`);
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error('[pins:FAILURE] Unpinned dependency versions found:');
    for (const v of violations) {
      console.error(`  - ${v}`);
    }
    return 1;
  }

  console.log(`[pins:SUCCESS] All dependencies across ${MANIFESTS.length} manifests are strictly pinned.`);
  return 0;
}

process.exit(main());
