#!/usr/bin/env node
/**
 * crosscheck-elevation.mjs — compares the committed elevation profiles in
 * public/trails/<id>.json against the independent SRTM 30m DEM (via
 * OpenTopoData) and writes a per-trail disagreement report to
 * public/elevation-crosscheck.json.
 *
 * verify-trails.mjs reads that report and flags trails whose profile disagrees
 * with the reference DEM by more than the accepted thresholds, so a broken or
 * stale profile can't ship unnoticed.
 *
 * The report is bound to its evidence: each trail entry records a hash of the
 * geometry + profile the judgement was made against (see
 * scripts/lib/audit-meta.mjs). If the trail JSON changes afterwards, the hash
 * no longer matches and verify-trails treats the result as unassessed rather
 * than letting stale evidence pass.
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
import { reportHeader, elevationInputHash } from './lib/audit-meta.mjs';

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
 * came from. Samples now carry their own {lat, lng} (written by
 * buildElevationProfile); we use those when present and fall back to the
 * cumulative-distance mapping for legacy profiles.
 */
function resamplePathPoints(path, profile) {
  if (!Array.isArray(path) || path.length < 2 || profile.length < 1) return [];
  if (profile.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))) {
    return profile.map((p) => ({ lat: p.lat, lng: p.lng }));
  }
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

  // Classification: 'passed' | 'flagged' | 'unassessed'. Sparse or missing
  // reference coverage is unassessed — never an implicit pass.
  const THRESHOLD_MAX_M = 50;
  const THRESHOLD_MEAN_M = 25;
  const MIN_SAMPLES = 8;
  let classification;
  if (compared < MIN_SAMPLES) {
    classification = 'unassessed';
  } else if (max > THRESHOLD_MAX_M || mean(sum, compared) > THRESHOLD_MEAN_M) {
    classification = 'flagged';
  } else {
    classification = 'passed';
  }

  return {
    id: trail.id,
    inputHash: elevationInputHash(trail),
    classification,
    meanAbsDiffM: compared ? Number((sum / compared).toFixed(1)) : null,
    maxAbsDiffM: compared ? Number(max.toFixed(1)) : null,
    comparedSamples: compared,
    nullSamples: nullCount,
    worst: worst ?? null,
  };
}

function mean(sum, count) {
  return count ? sum / count : Infinity;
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
    ...reportHeader('scripts/crosscheck-elevation.mjs'),
    source: 'https://api.opentopodata.org/v1/srtm30m (SRTM GL1 30m DEM)',
    reference: 'committed elevation profiles (LINZ 20m contour interpolation via nzdem8m)',
    classificationThresholds: { maxAbsDiffM: 50, meanAbsDiffM: 25, minSamples: 8 },
    trails: report,
  };

  if (DRY_RUN) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  // Stage before replacing: a failed or interrupted write must not destroy the
  // previous published report.
  const tmp = `${OUTPUT_FILE}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`);
  fs.renameSync(tmp, OUTPUT_FILE);
  const flagged = report.filter((r) => r.classification === 'flagged');
  const unassessed = report.filter((r) => r.classification === 'unassessed');
  console.log(
    `Wrote ${OUTPUT_FILE}: ${report.length} trail(s) — ` +
    `${report.length - flagged.length - unassessed.length} passed, ${flagged.length} flagged, ${unassessed.length} unassessed`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
