#!/usr/bin/env node
/**
 * sync-trails.mjs — reads authored YAML files from trails/ and produces
 * public/trails/<id>.json (one file per trail, plus a lightweight
 * public/trail-summaries.json) with fully-resolved geometry (path, distance,
 * elevation profile) sourced from OSM, GPX files, or manual coordinates.
 *
 * Usage:
 *   node scripts/sync-trails.mjs                # sync all trails
 *   node scripts/sync-trails.mjs --only <id>    # sync one trail
 *   node scripts/sync-trails.mjs --no-elevation  # skip elevation API
 *   node scripts/sync-trails.mjs --offline       # deterministic regen, no network (uses committed JSON)
 *   node scripts/sync-trails.mjs --refresh-elevation  # reuse existing geometry,
 *                                                     # refresh elevation + duration only
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fetchRelation, fetchWaysById, fetchWaysForTrail } from './lib/overpass.mjs';
import { haversineKm, pathDistanceKm, simplifyPath } from './lib/utils.mjs';
import { chainWays, dedupePath } from './lib/stitch-ways.mjs';
import { parseGpx } from './lib/gpx.mjs';
import { fetchElevations, buildJourneyProfile, inferJourneyType, PRIMARY_DATASET, PRIMARY_DATASET_DESCRIPTION } from './lib/elevation.mjs';
import { fetchCouncilFeature, councilSourceId } from './lib/council.mjs';
import { parseTrailYaml } from './lib/schema.mjs';

const TRAILS_DIR = path.join(import.meta.dirname, '..', 'trails');
const OUTPUT_DIR = path.join(import.meta.dirname, '..', 'public', 'trails');
const SUMMARIES_FILE = path.join(import.meta.dirname, '..', 'public', 'trail-summaries.json');
const CROSSCHECK_FILE = path.join(import.meta.dirname, '..', 'public', 'elevation-crosscheck.json');
const ONLY = (process.argv.indexOf('--only') >= 0) ? process.argv[process.argv.indexOf('--only') + 1] : null;
const NO_ELEVATION = process.argv.includes('--no-elevation');
const OFFLINE = process.argv.includes('--offline');
const REFRESH_ELEVATION = process.argv.includes('--refresh-elevation');

// Pace map (min/km) by difficulty
const PACE = { Easy: 10, Moderate: 12, Hard: 15 };

/** Classification result from the most recent cross-check run, keyed by trail id. */
function loadCrosscheckClassifications() {
  try {
    const report = JSON.parse(fs.readFileSync(CROSSCHECK_FILE, 'utf8'));
    return new Map(report.trails.map((t) => [t.id, t.classification]));
  } catch {
    return new Map(); // report absent/ unreadable → no stamps (eligible stays false)
  }
}
const CROSSCHECK = loadCrosscheckClassifications();

/**
 * Terrain-3D eligibility (plan B5/D2): 3D is data-driven from the elevation
 * cross-check — a route whose profile evidence passed the independent reference
 * DEM comparison is eligible; everything else is not (false, not absent, so a
 * missing report can never look like approval).
 */
function deriveTerrain3d(classification) {
  return { eligible: classification === 'passed' };
}

/**
 * Extract the walking time that council-sourced descriptions embed
 * ("Walking time is about N minutes"). Returns null when absent.
 */
function councilWalkingMinutes(description) {
  const match = (description ?? '').match(/[Ww]alking time is about (\d+)\s*minutes?/);
  return match ? parseInt(match[1], 10) : null;
}

function loadYaml(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  return parseTrailYaml(text, filePath);
}

/** Canonical serialization of a trail, shared by the per-trail files and the
 *  version hash so the two can never disagree. */
function serializeTrail(trail) {
  return JSON.stringify(trail, null, 2) + '\n';
}

/** 12-char hex content hash, matching what vite.config.ts injects. */
function contentHash(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

/** Write one public/trails/<id>.json per trail, staging to a temp dir first so
 *  an interrupted write can never destroy the previously published files. */
function writeGenerated(trails) {
  const stagingDir = `${OUTPUT_DIR}.staging`;
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  for (const trail of trails) {
    fs.writeFileSync(path.join(stagingDir, `${trail.id}.json`), serializeTrail(trail));
  }
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  fs.renameSync(stagingDir, OUTPUT_DIR);
}

/** Write public/trail-summaries.json (lightweight list metadata, no geometry).
 *  Each entry carries its trail's content hash so editing one trail only
 *  invalidates that trail's fetch. */
function writeSummaries(trails) {
  const summaries = trails.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    durationMinutes: t.durationMinutes,
    distanceKm: t.distanceKm,
    familyBiking: t.familyBiking,
    difficulty: t.difficulty,
    parking: t.parking,
    version: contentHash(serializeTrail(t)),
  }));
  fs.writeFileSync(`${SUMMARIES_FILE}.tmp`, JSON.stringify(summaries, null, 2) + '\n');
  fs.renameSync(`${SUMMARIES_FILE}.tmp`, SUMMARIES_FILE);
}

// ── Resolve geometry from a TrailInput source ──

async function resolveFromOsmRelation(relationId) {
  const { coords, memberRefs } = await fetchRelation(relationId);
  return {
    path: simplifyPath(coords),
    sourceKind: 'osm-relation',
    sourceRef: `OSM relation/${relationId}`,
    sourceIds: memberRefs.map((ref) => `way/${ref}`),
  };
}

async function resolveFromOsmWays(wayIds, parking, pathKm) {
  const numericIds = wayIds.map((id) => Number(id));
  const ways = await fetchWaysById(numericIds);
  if (ways.length === 0) throw new Error(`No ways found for ids: ${numericIds.join(',')}`);

  // Chain from parking toward the farthest point
  const allCoords = ways.flatMap((w) => w.path);
  const farthest = allCoords.reduce((best, p) => {
    const d = haversineKm(parking, p);
    return d > (best?.d ?? 0) ? { p, d } : best;
  }, null)?.p;

  // Shared options: direction-continuity scoring to avoid zigzag
  // between small parallel OSM fragments (common in NZ bush tracks).
  const baseOpts = { directionWeight: 0.2 };

  // Two complementary chain attempts:
  //
  // 1. **targeted** (out-and-back / one-way): target = farthest point,
  //    closeLoop = false. Safely extends outward without being pulled
  //    back to parking mid-chain. Suits trails like Omanawanui Track
  //    which walk out to an endpoint and retrace.
  //
  // 2. **targetless + closeLoop** (true loops): no geometric target,
  //    closeLoop = true. After a fraction of ways consumed, a fade-in
  //    progress weight pulls the chain back toward parking. Suits
  //    branching loops like Slip/Pipeline/Beveridge where the farthest
  //    point lies along only one branch.
  const targeted = chainWays(ways, parking, farthest, 500, { ...baseOpts, closeLoop: false });
  const targetless = chainWays(ways, parking, null, 500, { ...baseOpts, closeLoop: true });

  // Pick the better of the two: prefer the chain whose endpoint actually
  // closed back to parking (strongest loop-success signal), otherwise fall
  // back to targeted for a clean out-and-back. We deliberately do NOT use
  // "more usedIds wins" anymore — a targetless run can zigzag through many
  // nearby fragments without producing a meaningful loop.
  const best = pickBestChain(targeted, targetless, parking);
  const { path: chained, usedIds } = best;
  if (chained.length < 2) throw new Error('Failed to chain OSM ways');
  return {
    path: simplifyPath(dedupePath(chained)),
    sourceKind: 'osm-ways',
    sourceRef: `OSM ways: ${usedIds.join(', ')}`,
    sourceIds: usedIds,
  };
}

/**
 * Decide which of the two chainWays attempts to keep.
 *
 * Loop closure (path-end near parking) is the strongest signal that
 * targetless+closeLoop produced a valid loop. We only prefer targetless
 * when that signal is present — falling back to targeted for out-and-back
 * trails. The old "more usedIds wins" tie-breaker was misleading because
 * a targetless run can zigzag through many small fragments without ever
 * closing the loop.
 *
 * @param {{path: Array, usedIds: Array}} targeted
 * @param {{path: Array, usedIds: Array}} targetless
 * @param {{lng:number, lat:number}} parking
 */
function pickBestChain(targeted, targetless, parking) {
  if (targeted.path.length < 2) return targetless;
  if (targetless.path.length < 2) return targeted;

  const targetlessClosedGapKm = haversineKm(
    targetless.path[targetless.path.length - 1],
    parking,
  );
  // 150 m is well below maxGapKm=0.5 and consistent with the loop detector
  // in syncTrail that treats <100 m as "looks loop".
  if (targetlessClosedGapKm < 0.15) return targetless;

  return targeted;
}

async function resolveFromGpx(gpxFile, parking) {
  const filePath = path.join(TRAILS_DIR, gpxFile);
  if (!fs.existsSync(filePath)) throw new Error(`GPX file not found: ${filePath}`);
  const { path: rawPath, embeddedElevation } = parseGpx(filePath);
  if (rawPath.length < 2) throw new Error(`GPX file has < 2 points: ${filePath}`);
  return {
    path: simplifyPath(rawPath),
    sourceKind: 'gpx',
    sourceRef: `trails/${gpxFile}`,
    sourceIds: [],
    embeddedElevation,
  };
}

async function resolveFromCouncil(council) {
  const feature = await fetchCouncilFeature(council.objectId);
  return {
    path: simplifyPath(dedupePath(feature.path)),
    sourceKind: 'council',
    sourceRef: `Auckland Council OBJECTID ${feature.objectId}`,
    sourceIds: [councilSourceId(feature.objectId, feature.itemId)],
  };
}

function resolveFromManual(coords) {
  if (!Array.isArray(coords) || coords.length < 2) throw new Error('Manual coords must have ≥2 points');
  // Convert [lng, lat] arrays to { lng, lat } objects if needed
  const raw = coords.map((c) =>
    Array.isArray(c) ? { lng: c[0], lat: c[1] } : c
  );
  const path = simplifyPath(dedupePath(raw));
  return {
    path,
    sourceKind: 'manual',
    sourceRef: 'manual coordinates',
    sourceIds: [],
  };
}

/**
 * Derive the journey distance and walking time from a resolved path + authored
 * input. Shared by the online sync and the offline drift-check paths so they
 * can never disagree on these calculations.
 *
 * Journey type: an explicitly authored `journeyType` wins; otherwise geometry
 * decides (loop closes on itself; an endpoint at the farthest point is an
 * outward-only out-and-back). The advertised-distance ratio is NEVER used as
 * evidence (plan C2) — a mismatch with the authored distanceKm is the
 * reviewer's signal, surfaced by verify-trails instead of being silently
 * reconciled here.
 */
function deriveDistanceDuration(input, path) {
  const geometryKm = pathDistanceKm(path);
  const journeyType = input.journeyType ?? inferJourneyType(path);
  const journeyKm = journeyType === 'out-and-back' ? geometryKm * 2 : geometryKm;
  // Round to 2 decimal places.
  const distanceKm = Math.round(journeyKm * 100) / 100;

  const pace = input.paceMinPerKm ?? PACE[input.difficulty] ?? 12;
  // Prefer an explicitly-authored duration, then the walking time stated in the
  // description (council trails embed "Walking time is about N minutes"), then
  // a pace × distance estimate.
  const durationMinutes = input.durationMinutes
    ?? councilWalkingMinutes(input.description)
    ?? Math.round(distanceKm * pace / 5) * 5; // round to 5 min

  return { distanceKm, durationMinutes, journeyType, geometryKm };
}

// ── Main ──

async function syncTrail(input, existingTrail) {
  const src = input.source;
  let resolved;

  if (existingTrail) {
    // Reuse the previously-generated geometry so refreshing derived fields
    // (elevation, duration) never requires re-downloading OSM/GPX data.
    resolved = {
      path: existingTrail.path,
      sourceKind: 'existing',
      sourceRef: 'existing generated geometry',
      sourceIds: existingTrail.geometry?.sourceIds ?? [],
    };
  } else if (src.osmRelation) {
    resolved = await resolveFromOsmRelation(src.osmRelation);
  } else if (src.osmWays) {
    resolved = await resolveFromOsmWays(src.osmWays, input.parking.coordinate, input.distanceKm);
  } else if (src.gpxFile) {
    resolved = await resolveFromGpx(src.gpxFile, input.parking.coordinate);
  } else if (src.manual) {
    resolved = resolveFromManual(src.manual);
  } else if (src.council) {
    resolved = await resolveFromCouncil(src.council);
  } else {
    throw new Error('No source defined — set one of osmRelation, osmWays, gpxFile, manual, or council');
  }

  const path = resolved.path;
  const { distanceKm, durationMinutes, journeyType, geometryKm } = deriveDistanceDuration(input, path);

  // Elevation. fetchElevations returns null for explicit no-data samples.
  // Waterfront and estuary paths legitimately cross cells where the contour
  // DEM has no land data; those gaps are filled from the nearest valid sample
  // and RECORDED in elevationSource.gapSamples — never silently coerced to 0.
  // A profile with no valid samples at all still fails generation.
  let elevations;
  let gapSamples = 0;
  if (NO_ELEVATION) {
    elevations = path.map(() => 0);
  } else if (resolved.embeddedElevation) {
    elevations = resolved.embeddedElevation;
  } else {
    elevations = await fetchElevations(path);
    const missing = elevations.map((e, i) => (e === null ? i : -1)).filter((i) => i >= 0);
    if (missing.length === elevations.length) {
      throw new Error(
        `${input.id}: every elevation sample has no data — refusing to generate a profile.`
      );
    }
    for (const i of missing) {
      // Nearest valid elevation by vertex distance (search outward from i).
      let filled = null;
      for (let r = 1; r < elevations.length && filled === null; r++) {
        filled = elevations[i - r] ?? elevations[i + r] ?? null;
      }
      if (filled === null) break;
      elevations[i] = filled;
      gapSamples++;
    }
    if (gapSamples > 0) {
      const first = missing[0];
      console.log(
        `note: ${input.id}: ${gapSamples} no-data sample(s) filled from nearest valid ` +
        `(water/coverage gap, first at path[${first}])`
      );
    }
  }
  const elevationProfile = buildJourneyProfile(path, elevations, journeyType, distanceKm);

  // Belt-and-braces: never ship a silently-degraded flat profile. The elevation
  // client already throws on API failure, but this catches any other path that
  // would produce all-zero data while pretending the trail has elevation.
  if (!NO_ELEVATION && distanceKm > 0.1 && elevations.every((e) => e === 0)) {
    throw new Error(
      `Resolved elevation is all zeros for ${input.id} — refusing to write a flat elevation profile. ` +
      `Re-run with a working elevation API, or explicitly pass --no-elevation.`
    );
  }

  // Geometry metadata: prefer YAML-declared values, fall back to computed
  const declaredSource = input.geometrySource;
  const computedSource = resolved.sourceKind === 'gpx'
    ? 'official-map-trace'
    : resolved.sourceKind === 'osm-relation'
      ? 'osm'
      : resolved.sourceKind === 'osm-ways'
        ? 'osm'
        : resolved.sourceKind === 'council'
          ? 'council'
          : 'manual';

  let quality = input.quality;
  if (!quality) {
    quality = 'partial';
    if (resolved.sourceKind === 'osm-relation') quality = 'verified';
    if (resolved.sourceKind === 'manual') quality = 'manual-review-needed';
  }

  const reviewedOn = input.reviewedOn ?? new Date().toISOString().slice(0, 10);

  // Use YAML-declared sourceIds if present, otherwise resolved sourceIds (or empty)
  const sourceIds = input.sourceIds?.length ? input.sourceIds : resolved.sourceIds;

  // Use YAML-declared reviewNotes if present, otherwise auto-generate
  const notes = input.reviewNotes
    ?? `Synced via ${resolved.sourceRef} | ${path.length} pts, ${distanceKm.toFixed(2)} km journey (${journeyType})`;

  const geometry = existingTrail?.geometry ?? {
    source: declaredSource ?? computedSource,
    quality,
    reviewedOn,
    sourceIds,
    sourceUrl: input.source?.sourceUrl ?? undefined,
    notes,
  };

  return {
    id: input.id,
    name: input.name,
    description: input.description,
    durationMinutes,
    distanceKm,
    familyBiking: input.familyBiking,
    difficulty: input.difficulty,
    parking: input.parking,
    path,
    geometry,
    elevationProfile,
    journey: {
      type: journeyType,
      geometryKm: Math.round(geometryKm * 100) / 100,
      // Distance the chart spans: geometry length, doubled for outward-only
      // out-and-backs whose return leg is constructed in the profile.
      journeyKm: distanceKm,
    },
    // Provenance for the profile heights. Absent under --no-elevation (no
    // meaningful heights were written); every other path declares its source.
    elevationSource: NO_ELEVATION
      ? undefined
      : resolved.embeddedElevation
        ? { dataset: 'gpx-embedded', description: 'Elevations embedded in the source GPX trace', retrievedOn: reviewedOn }
        : {
            dataset: PRIMARY_DATASET,
            description: PRIMARY_DATASET_DESCRIPTION,
            retrievedOn: reviewedOn,
            ...(gapSamples > 0 ? { gapSamples, gapNote: 'no-data cells (water/coverage) filled from nearest valid sample' } : {}),
          },
    terrain3d: deriveTerrain3d(CROSSCHECK.get(input.id)),
  };
}

async function main() {
  if (!fs.existsSync(TRAILS_DIR)) {
    console.error(`trails/ directory not found at ${TRAILS_DIR}`);
    process.exit(1);
  }

  const files = fs.readdirSync(TRAILS_DIR).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'));
  const inputs = [];

  for (const file of files) {
    const input = loadYaml(path.join(TRAILS_DIR, file));
    if (!input.id) { console.warn(`Skipping ${file}: no id field`); continue; }
    inputs.push(input);
  }
  // Deterministic output order regardless of how the filesystem returns names.
  inputs.sort((a, b) => a.id.localeCompare(b.id));

  const toSync = ONLY ? inputs.filter((i) => i.id === ONLY) : inputs;
  if (ONLY && toSync.length === 0) {
    console.error(`Trail "${ONLY}" not found in trails/`);
    process.exit(1);
  }

  if (REFRESH_ELEVATION) {
    await refreshElevations(inputs, toSync);
    return;
  }

  // Offline mode regenerates from the committed JSON, so load it once up front.
  const existingById = new Map();
  if (OFFLINE) {
    for (const trail of await loadExistingGenerated()) {
      existingById.set(trail.id, trail);
    }
  }

  const trails = [];
  const failures = [];
  for (const [idx, input] of toSync.entries()) {
    const label = `[${idx + 1}/${toSync.length}] ${input.id}`;
    try {
      process.stdout.write(`${label} … `);
      const trail = OFFLINE
        ? await syncTrailOffline(input, existingById.get(input.id))
        : await syncTrail(input);
      trails.push(trail);
      console.log(`${trail.distanceKm.toFixed(1)}km ${trail.path.length}pts ${trail.geometry.quality}`);
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
      failures.push({ id: input.id, error: err });
    }
  }

  // Never write a generated file that silently dropped trails.
  if (failures.length > 0) {
    console.error(`\n${failures.length} trail(s) failed to sync — refusing to write output.`);
    console.error(`Fix the errors above and re-run. (Affected: ${failures.map((f) => f.id).join(', ')})`);
    process.exit(1);
  }

  // Merge with existing generated trails if we're doing --only
  if (ONLY) {
    const existing = await loadExistingGenerated();
    const filtered = existing.filter((t) => t.id !== ONLY);
    trails.push(...filtered);
    // Sort by original order
    const order = inputs.map((i) => i.id);
    trails.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }

  writeGenerated(trails);
  writeSummaries(trails);
  console.log(`\nWrote ${trails.length} trails to ${OUTPUT_DIR} and ${SUMMARIES_FILE}`);
}

async function refreshElevations(inputs, toSync) {
  const existing = await loadExistingGenerated();
  const existingById = new Map(existing.map((t) => [t.id, t]));

  const trails = [];
  const failures = [];
  for (const input of toSync) {
    const existingTrail = existingById.get(input.id);
    if (!existingTrail) {
      console.log(`${input.id} … ERROR: no existing generated trail — run a full sync first`);
      failures.push({ id: input.id, error: new Error('no existing generated trail') });
      continue;
    }
    try {
      process.stdout.write(`${input.id} … `);
      const trail = await syncTrail(input, existingTrail);
      trails.push(trail);
      console.log(`${trail.distanceKm.toFixed(1)}km elevation refreshed (${trail.elevationProfile.length} pts)`);
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
      failures.push({ id: input.id, error: err });
    }
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} trail(s) failed — refusing to write output.`);
    console.error(`(Affected: ${failures.map((f) => f.id).join(', ')})`);
    process.exit(1);
  }

  if (ONLY) {
    const refreshedIds = new Set(trails.map((t) => t.id));
    trails.push(...existing.filter((t) => !refreshedIds.has(t.id)));
  }

  const order = inputs.map((i) => i.id);
  trails.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  writeGenerated(trails);
  writeSummaries(trails);
  console.log(`\nRefreshed elevations for ${trails.length} trails.`);
}

function loadExistingGenerated() {
  if (!fs.existsSync(OUTPUT_DIR)) return [];
  return fs.readdirSync(OUTPUT_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(fs.readFileSync(path.join(OUTPUT_DIR, file), 'utf8')));
}

/**
 * Regenerate a trail deterministically with no network. Manual/GPX geometry is
 * re-derived from the committed files; OSM geometry and every elevation profile
 * are reused from the committed JSON. All YAML-authored fields are recomputed,
 * so the output differs from the committed JSON exactly when the YAML drifted.
 */
async function syncTrailOffline(input, existingTrail) {
  if (!existingTrail) {
    throw new Error(`offline: no committed geometry for ${input.id} — run a full sync first`);
  }

  const src = input.source;
  let resolved;
  if (src.manual) {
    resolved = resolveFromManual(src.manual);
  } else if (src.gpxFile) {
    resolved = await resolveFromGpx(src.gpxFile, input.parking.coordinate);
  } else if (src.osmRelation || src.osmWays || src.council) {
    const sourceIds = existingTrail.geometry?.sourceIds ?? [];
    resolved = {
      path: existingTrail.path,
      sourceKind: src.osmRelation ? 'osm-relation' : src.osmWays ? 'osm-ways' : 'council',
      sourceRef: src.osmRelation
        ? `OSM relation/${src.osmRelation}`
        : src.osmWays
          ? `OSM ways: ${sourceIds.join(', ')}`
          : `Auckland Council OBJECTID ${src.council.objectId}`,
      sourceIds,
    };
  } else {
    throw new Error('No source defined — set one of osmRelation, osmWays, gpxFile, manual, or council');
  }

  const { distanceKm, durationMinutes, journeyType, geometryKm } = deriveDistanceDuration(input, resolved.path);

  // Geometry metadata: YAML-declared values win; otherwise preserve what the
  // committed JSON already has (auto-derived values are not recomputed here).
  const committed = existingTrail.geometry ?? {};
  const geometry = {
    source: input.geometrySource ?? committed.source,
    quality: input.quality ?? committed.quality,
    reviewedOn: input.reviewedOn ?? committed.reviewedOn,
    sourceIds: input.sourceIds?.length ? input.sourceIds : committed.sourceIds ?? [],
    sourceUrl: input.source?.sourceUrl ?? committed.sourceUrl,
    notes: input.reviewNotes ?? committed.notes,
  };

  return {
    id: input.id,
    name: input.name,
    description: input.description,
    durationMinutes,
    distanceKm,
    familyBiking: input.familyBiking,
    difficulty: input.difficulty,
    parking: input.parking,
    path: resolved.path,
    geometry,
    elevationProfile: existingTrail.elevationProfile,
    journey: {
      type: journeyType,
      geometryKm: Math.round(geometryKm * 100) / 100,
      journeyKm: distanceKm,
    },
    // Preserve committed provenance verbatim (offline never re-queries sources).
    elevationSource: existingTrail.elevationSource,
    terrain3d: deriveTerrain3d(CROSSCHECK.get(input.id)),
  };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
