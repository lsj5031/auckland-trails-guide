#!/usr/bin/env node
/**
 * crosscheck-elevation.mjs — compares the committed LINZ nzdem8m (LiDAR-derived)
 * elevation profiles in public/trails/<id>.json against the independent SRTM
 * 30m DEM (via OpenTopoData) and writes a per-trail disagreement report to
 * public/elevation-crosscheck.json.
 *
 * verify-trails.mjs reads that report and flags trails whose profile disagrees
 * with the reference DEM by more than the accepted thresholds, so a broken or
 * stale profile can't ship unnoticed.
 *
 * Usage:
 *   node scripts/crosscheck-elevation.mjs              # cross-check every trail
 *   node scripts/crosscheck-elevation.mjs --only <id>  # one trail
 *   node scripts/crosscheck-elevation.mjs --dry-run    # print, don't write
 */
import fs from 'node:fs';
import path from 'node:path';
import { haversineKm } from './lib/utils.mjs';
import { fetchReferenceElevations } from './lib/elevation-crosscheck.mjs';

const TRAILS_DIR = path.join(import.meta.dirname, '..', 'public', 'trails');
const OUTPUT_FILE = path.join(import.meta.dirname, '..', 'public', 'elevation-crosscheck.json');
const ONLY = process.argv.includes('--only')
  ? process.argv[process.argv.indexOf('--only') + 1]
  : null;
const DRY_RUN = process.argv.includes('--dry-run');

function loadTrails() {
  if (!fs.existsSync(TRAILS_DIR)) return [];
  return fs.readdirSync(TRAILS_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(fs.readFileSync(path.join(TRAILS_DIR, file), 'utf8')));
}

/**
 * Map each elevation-profile sample to the path vertex its elevation actually
 * came from. buildElevationProfile walks the path cumulatively and samples at
 * journey-distance targets; for out-and-back trails (distanceKm = 2× traced
 * length) targets beyond the path end are pinned at the last vertex. The
 * reference DEM must therefore be queried at min(profile.distance, pathLength)
 * — using the profile's own distance field keeps the alignment exact for
 * one-way, loop, and out-and-back trails alike (a plain relative-fraction
 * mapping is ~2× off for out-and-back trails).
 */
function resamplePathPoints(path, profile) {
  if (!Array.isArray(path) || path.length < 2 || profile.length < 1) return [];
  const cum = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + haversineKm(path[i - 1], path[i]));
  }
  const pathLength = cum[cum.length - 1];
  const points = [];
  for (const p of profile) {
    const target = Math.min(p.distance, pathLength);
    let j = 0;
    while (j < path.length - 1 && cum[j] < target) j++;
    points.push(path[j]);
  }
  return points;
}

function summarizeTrail(trail, samples) {
  // samples: array aligned to the profile; each is { elevation, point } or null
  let sum = 0;
  let max = 0;
  let compared = 0;
  let nullCount = 0;
  let worst = null;

  const profile = trail.elevationProfile ?? [];
  for (let k = 0; k < samples.length; k++) {
    const sample = samples[k];
    if (!sample || sample.elevation == null) { nullCount++; continue; }
    const diff = Math.abs(profile[k].elevation - sample.elevation);
    sum += diff;
    compared++;
    if (diff > max) {
      max = diff;
      worst = {
        distanceKm: profile[k].distance,
        lat: sample.point?.lat,
        lng: sample.point?.lng,
        profileElevation: profile[k].elevation,
        referenceElevation: Number(sample.elevation.toFixed(1)),
        absDiffM: Number(diff.toFixed(1)),
      };
    }
  }

  return {
    id: trail.id,
    meanAbsDiffM: compared ? Number((sum / compared).toFixed(1)) : null,
    maxAbsDiffM: compared ? Number(max.toFixed(1)) : null,
    comparedSamples: compared,
    nullSamples: nullCount,
    worst: worst ?? null,
  };
}

async function main() {
  const all = loadTrails();
  const trails = ONLY ? all.filter((t) => t.id === ONLY) : all;
  if (ONLY && trails.length === 0) {
    console.error(`Trail "${ONLY}" not found in ${TRAILS_DIR}`);
    process.exit(1);
  }

  // Flatten every profile sample into one list so the whole run is a handful of
  // batched API calls rather than one per trail.
  const flat = [];
  for (const trail of trails) {
    const profile = trail.elevationProfile ?? [];
    const points = resamplePathPoints(trail.path, profile);
    for (let k = 0; k < profile.length; k++) {
      flat.push({ trailId: trail.id, sampleIdx: k, point: points[k] });
    }
  }

  console.log(`Cross-checking ${trails.length} trail(s) against SRTM 30m (${flat.length} samples)…`);
  const elevations = flat.length
    ? await fetchReferenceElevations(flat.map((s) => s.point))
    : [];

  // Reassemble per-trail sample arrays ({ elevation, point } or null).
  const byTrail = new Map();
  for (const trail of trails) byTrail.set(trail.id, new Array(trail.elevationProfile?.length ?? 0).fill(null));
  for (let i = 0; i < flat.length; i++) {
    byTrail.get(flat[i].trailId)[flat[i].sampleIdx] = { elevation: elevations[i], point: flat[i].point };
  }

  const report = trails.map((trail) => summarizeTrail(trail, byTrail.get(trail.id)));
  const payload = {
    generatedOn: new Date().toISOString(),
    source: 'https://api.opentopodata.org/v1/srtm30m (SRTM GL1 30m DEM)',
    reference: 'committed LINZ nzdem8m elevation profiles',
    trails: report,
  };

  if (DRY_RUN) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(payload, null, 2)}\n`);
  const flagged = report.filter((r) => r.maxAbsDiffM != null && r.maxAbsDiffM > 50);
  console.log(`Wrote ${OUTPUT_FILE}: ${report.length} trail(s); ${flagged.length} with max diff > 50m`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
