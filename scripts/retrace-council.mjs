#!/usr/bin/env node
/**
 * retrace-council.mjs — replaces a trail's `source.manual` coordinates with the
 * full geometry from the Auckland Council AKL Paths ArcGIS layer, using the
 * OBJECTID recorded in the trail's YAML (sourceIds or sourceUrl).
 *
 * The council layer is the authoritative source for AKL Paths trails and is
 * often denser than a hand-simplified trace, so this removes artificial
 * straight-line gaps (long segments) that would otherwise fail `npm run verify`.
 *
 * Usage:
 *   node scripts/retrace-council.mjs --only <id>   # retrace one trail
 *   node scripts/retrace-council.mjs --dry-run --only <id>  # print without writing
 */
import fs from 'node:fs';
import path from 'node:path';
import { fetchCouncilFeature } from './lib/council.mjs';

const TRAILS_DIR = path.join(import.meta.dirname, '..', 'trails');
const ONLY = process.argv.includes('--only')
  ? process.argv[process.argv.indexOf('--only') + 1]
  : null;
const DRY_RUN = process.argv.includes('--dry-run');

/** Find the council OBJECTID referenced by a trail's YAML. */
function findObjectId(yamlText) {
  const inSourceIds = yamlText.match(/objectid\/(\d+)/i);
  if (inSourceIds) return inSourceIds[1];
  const inUrl = yamlText.match(/OBJECTID%3D(\d+)/i);
  if (inUrl) return inUrl[1];
  return null;
}

/**
 * Replace the inline `manual:` list under a trail's `source:` with new coords.
 * The manual block is a series of `  - [lng, lat]` lines; it ends at the next
 * line whose indentation is no deeper than the `manual:` key.
 */
function replaceManualList(yamlText, coordLines) {
  const lines = yamlText.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const match = line.match(/^(\s*)manual:\s*$/);
    if (match) {
      const indent = match[1];
      out.push(line);
      i++;
      // Drop the old list items.
      while (i < lines.length) {
        const l = lines[i];
        const trimmed = l.trimStart();
        const ind = l.length - trimmed.length;
        if (ind > indent.length && trimmed.startsWith('-')) { i++; continue; }
        break;
      }
      const itemIndent = `${indent}  `;
      for (const c of coordLines) out.push(`${itemIndent}- ${c}`);
      continue;
    }
    out.push(line);
    i++;
  }
  return out.join('\n');
}

function formatCoord([lng, lat]) {
  return `[${lng.toFixed(6)}, ${lat.toFixed(6)}]`;
}

function main() {
  if (!ONLY) {
    console.error('Usage: node scripts/retrace-council.mjs --only <id> [--dry-run]');
    process.exit(1);
  }

  const yamlPath = path.join(TRAILS_DIR, `${ONLY}.yaml`);
  if (!fs.existsSync(yamlPath)) {
    console.error(`Trail "${ONLY}" not found at ${yamlPath}`);
    process.exit(1);
  }

  const yamlText = fs.readFileSync(yamlPath, 'utf8');
  const objectId = findObjectId(yamlText);
  if (!objectId) {
    console.error(`No council OBJECTID found in ${yamlPath} (sourceIds or sourceUrl)`);
    process.exit(1);
  }

  fetchCouncilFeature(objectId)
    .then((feature) => {
      const coordLines = feature.path.map(({ lng, lat }) => formatCoord([lng, lat]));
      const updated = replaceManualList(yamlText, coordLines);
      console.log(`${ONLY}: replaced manual geometry with ${feature.path.length} council points (OBJECTID ${objectId})`);

      if (DRY_RUN) {
        process.stdout.write(updated);
        return;
      }
      fs.writeFileSync(yamlPath, updated);
      console.log(`Wrote ${yamlPath}`);
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}

main();
