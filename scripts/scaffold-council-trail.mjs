#!/usr/bin/env node
/**
 * scaffold-council-trail.mjs — generates a trails/<id>.yaml from a single
 * Auckland Council AKL Paths feature, so a new council trail starts from the
 * authoritative geometry instead of a hand trace.
 *
 * The generated YAML uses `source.council` (see scripts/lib/schema.mjs), so
 * `sync-trails.mjs` fetches the geometry directly from the council ArcGIS layer
 * — no coordinates are copied into the YAML.
 *
 * Usage:
 *   node scripts/scaffold-council-trail.mjs --objectid 433
 *   node scripts/scaffold-council-trail.mjs --objectid 433 --id tawhitokino-beach-path
 *   node scripts/scaffold-council-trail.mjs --objectid 433 --dry-run
 */
import fs from 'node:fs';
import path from 'node:path';
import { stringify } from 'yaml';
import { parseTrailYaml } from './lib/schema.mjs';
import {
  fetchCouncilFeature,
  councilSourceId,
  councilSourceUrl,
  slugify,
} from './lib/council.mjs';

const TRAILS_DIR = path.join(import.meta.dirname, '..', 'trails');

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
}

const OBJECT_ID = argValue('--objectid');
const ID = argValue('--id');
const DRY_RUN = process.argv.includes('--dry-run');
const FORCE = process.argv.includes('--force');

/** Build the council-style description the rest of the data already uses. */
function buildDescription(feature) {
  const kind = (feature.typeB ?? '').toLowerCase().includes('loop') ? 'loop' : 'there and back';
  const parts = [`${feature.name} is an Auckland Council AKL Paths ${kind}.`];
  if (feature.pathStart) parts.push(`Suggested start: ${feature.pathStart}.`);
  if (feature.walkingTime != null) parts.push(`Walking time is about ${feature.walkingTime} minutes.`);
  if (feature.cycleTime != null) parts.push(`Cycling time is about ${feature.cycleTime} minutes.`);
  if (feature.typeA) parts.push(`Path type: ${feature.typeA}.`);
  parts.push(`Council start marker: ${feature.name}.`);
  return parts.join(' ');
}

function buildYaml(feature, id) {
  const distanceMeters = feature.distanceMeters ?? feature.shapeLengthMeters;
  const distanceKm = distanceMeters != null
    ? Number((distanceMeters / 1000).toFixed(2))
    : null;

  const start = feature.path[0];
  const input = {
    id,
    name: feature.name,
    description: buildDescription(feature),
    distanceKm,
    difficulty: 'Moderate', // TODO: review
    familyBiking: feature.cycleTime != null || (feature.typeA ?? '').toLowerCase() === 'shared',
    parking: {
      name: feature.pathStart ?? feature.name,
      description: `Auckland Council suggested start for ${feature.name}.`,
      coordinate: { lng: Number(start.lng.toFixed(6)), lat: Number(start.lat.toFixed(6)) },
    },
    source: {
      council: feature.itemId != null
        ? { objectId: feature.objectId, itemId: feature.itemId }
        : { objectId: feature.objectId },
      sourceUrl: councilSourceUrl(feature.objectId),
    },
    geometrySource: 'council',
    quality: 'manual-review-needed',
    sourceIds: [councilSourceId(feature.objectId, feature.itemId)],
    reviewNotes: `${feature.name} scaffolded from Auckland Council GIS data ` +
      `(OBJECTID ${feature.objectId}); review difficulty, family biking, parking, and description before marking verified.`,
  };

  // A null distanceKm would fail schema validation; fall back to the trace length.
  if (input.distanceKm == null) {
    const shapeLengthKm = feature.shapeLengthMeters != null
      ? Number((feature.shapeLengthMeters / 1000).toFixed(2))
      : null;
    input.distanceKm = shapeLengthKm ?? 1;
  }

  return input;
}

function headerComment(feature, objectId) {
  const date = new Date().toISOString().slice(0, 10);
  return [
    `# ${feature.name}`,
    `# Scaffolded from Auckland Council AKL Paths (OBJECTID ${objectId}) on ${date}.`,
    '#',
    '# Review before publishing:',
    '#   - difficulty (scaffolded as Moderate) and familyBiking (derived from cycling time)',
    '#   - parking coordinate is the first vertex of the council geometry',
    '#   - description; then set quality: verified and reviewedOn',
  ].join('\n');
}

async function main() {
  if (!OBJECT_ID) {
    console.error('Usage: node scripts/scaffold-council-trail.mjs --objectid <n> [--id <slug>] [--dry-run] [--force]');
    process.exit(1);
  }
  const objectId = Number(OBJECT_ID);
  if (!Number.isInteger(objectId) || objectId <= 0) {
    console.error(`Invalid OBJECTID: ${OBJECT_ID}`);
    process.exit(1);
  }

  const feature = await fetchCouncilFeature(objectId, { useCache: false });
  if (!feature.name) throw new Error(`ArcGIS feature ${objectId} has no Name attribute`);

  const id = ID ?? slugify(feature.name);
  if (!id) throw new Error(`Could not derive a trail id from "${feature.name}" — pass --id <slug>`);

  const input = buildYaml(feature, id);
  // Validate the scaffold against the shared schema before writing anything.
  const yamlText = `${headerComment(feature, objectId)}\n\n${stringify(input)}\n`;
  parseTrailYaml(yamlText, `<scaffold:${id}>`);

  const target = path.join(TRAILS_DIR, `${id}.yaml`);
  if (fs.existsSync(target) && !FORCE) {
    console.error(`Refusing to overwrite ${target} — pass --force to replace it.`);
    process.exit(1);
  }

  if (DRY_RUN) {
    process.stdout.write(yamlText);
    return;
  }

  fs.writeFileSync(target, yamlText);
  console.log(`Wrote ${target}`);
  console.log(`  ${feature.name} (OBJECTID ${objectId}) → ${id}, ${input.distanceKm} km, ${feature.path.length} council points`);
  console.log('\nNext: review difficulty/familyBiking/parking, then run:');
  console.log(`  node scripts/sync-trails.mjs --only ${id}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
