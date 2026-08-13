#!/usr/bin/env node
/**
 * check-bundle.mjs — build-time guard that fails if the generated trail data
 * leaks back into the eager entry bundle.
 *
 * The trail data (src/generated-trails.ts) is meant to be code-split via the
 * dynamic import in src/trail-repository.ts. This script verifies that
 * invariant against the production build in dist/.
 *
 * Usage:
 *   node scripts/check-bundle.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');

const failures = [];
const fail = (message) => failures.push(message);

const indexHtmlPath = path.join(DIST, 'index.html');
if (!fs.existsSync(indexHtmlPath)) {
  console.error('✗ check-bundle: dist/index.html not found — run `npm run build` first');
  process.exit(1);
}

const html = fs.readFileSync(indexHtmlPath, 'utf8');
const entryMatch = html.match(/<script[^>]+src="\/assets\/(index-[^"]+\.js)"/);
if (!entryMatch) {
  console.error('✗ check-bundle: could not locate the entry script in dist/index.html');
  process.exit(1);
}

const entry = fs.readFileSync(path.join(DIST, 'assets', entryMatch[1]), 'utf8');

// 1. The generated-trails chunk must be loaded lazily (dynamic `import()`),
//    never via a static import statement in the entry bundle.
if (/(?:import|from)\s*["']\.\/generated-trails-[^"']+\.js["']/.test(entry)) {
  fail('entry bundle statically imports the generated-trails chunk');
}

// 2. The trail data itself must not be inlined into the entry bundle. Use the
//    actual trail ids from the generated source so the check stays current
//    after the data is regenerated.
const source = fs.readFileSync(path.join(ROOT, 'src', 'generated-trails.ts'), 'utf8');
const trailIds = [...source.matchAll(/^\s*id:\s*"([^"]+)"/gm)].map((match) => match[1]);
if (trailIds.length === 0) {
  fail('could not extract any trail ids from src/generated-trails.ts');
} else {
  const leakedIds = trailIds.filter((id) => entry.includes(`"${id}"`));
  if (leakedIds.length > 0) {
    const shown = leakedIds.slice(0, 5).join(', ');
    const more = leakedIds.length > 5 ? `, … (+${leakedIds.length - 5} more)` : '';
    fail(`trail data inlined into the entry bundle (ids: ${shown}${more})`);
  }
}

// 3. Geometry (path/elevation) lives only in the generated data; its structural
//    keys must never appear in the eager entry bundle either.
if (/elevationProfile/.test(entry)) {
  fail('trail geometry leaked into the entry bundle (elevationProfile)');
}

if (failures.length > 0) {
  console.error('✗ check-bundle failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('✓ check-bundle: trail data is code-split out of the eager entry bundle');
