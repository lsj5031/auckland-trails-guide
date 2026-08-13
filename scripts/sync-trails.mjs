#!/usr/bin/env node
/**
 * sync-trails.mjs — reads authored YAML files from trails/ and produces
 * src/generated-trails.ts with fully-resolved geometry (path, distance,
 * elevation profile) sourced from OSM, GPX files, or manual coordinates.
 *
 * Usage:
 *   node scripts/sync-trails.mjs                # sync all trails
 *   node scripts/sync-trails.mjs --only <id>    # sync one trail
 *   node scripts/sync-trails.mjs --no-elevation  # skip elevation API
 *   node scripts/sync-trails.mjs --offline       # cache only, no network
 */
import fs from 'node:fs';
import path from 'node:path';
import { fetchRelation, fetchWaysById, fetchWaysForTrail } from './lib/overpass.mjs';
import { haversineKm, pathDistanceKm, simplifyPath, formatPathArray } from './lib/utils.mjs';
import { chainWays, dedupePath } from './lib/stitch-ways.mjs';
import { parseGpx } from './lib/gpx.mjs';
import { fetchElevations, buildElevationProfile } from './lib/elevation.mjs';

const TRAILS_DIR = path.join(import.meta.dirname, '..', 'trails');
const OUTPUT_FILE = path.join(import.meta.dirname, '..', 'src', 'generated-trails.ts');
const SUMMARIES_FILE = path.join(import.meta.dirname, '..', 'src', 'generated-trail-summaries.ts');
const ONLY = (process.argv.indexOf('--only') >= 0) ? process.argv[process.argv.indexOf('--only') + 1] : null;
const NO_ELEVATION = process.argv.includes('--no-elevation');
const OFFLINE = process.argv.includes('--offline');

// Pace map (min/km) by difficulty
const PACE = { Easy: 10, Moderate: 12, Hard: 15 };

function loadYaml(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  return parseSimpleYaml(text);
}

/**
 * Minimal YAML parser for flat key: value lines and nested objects.
 * Handles the subset we need — no dependency on a YAML library.
 */
function parseSimpleYaml(text) {
  const result = {};
  const lines = text.split('\n');
  let i = 0;

  function parseValue(v) {
    v = v.trim();
    if (v === 'true') return true;
    if (v === 'false') return false;
    // Handle nested arrays and objects
    if (v.startsWith('[') && v.endsWith(']')) {
      const inner = v.slice(1, -1).trim();
      if (inner === '') return [];
      return inner.split(',').map((s) => parseValue(s.trim()));
    }
    if (v.startsWith('{') && v.endsWith('}')) {
      const inner = v.slice(1, -1).trim();
      if (inner === '') return {};
      const obj = {};
      for (const pair of inner.split(',')) {
        const c = pair.indexOf(':');
        if (c >= 0) obj[pair.slice(0, c).trim()] = parseValue(pair.slice(c + 1).trim());
      }
      return obj;
    }
    if (/^-?\d+\.?\d*$/.test(v)) return parseFloat(v);
    if (/^'.*'$/.test(v)) return v.slice(1, -1);
    if (/^".*"$/.test(v)) return v.slice(1, -1);
    return v;
  }

  function advance() {
    while (i < lines.length && (lines[i].trim() === '' || lines[i].trim().startsWith('#'))) i++;
    return i < lines.length;
  }

  function parseObject(indent = 0) {
    const obj = {};
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trimStart();
      if (trimmed === '' || trimmed.startsWith('#')) { i++; continue; }
      const lineIndent = line.length - trimmed.length;
      if (lineIndent < indent) break;
      if (lineIndent > indent) { i++; continue; }

      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) { i++; continue; }
      const key = trimmed.slice(0, colonIdx).trim();
      let value = trimmed.slice(colonIdx + 1).trim();

      if (value === '') {
        // Nested object or list
        i++;
        if (i < lines.length && (lines[i].trim().startsWith('-') || lines[i].includes(':'))) {
          if (lines[i].trim().startsWith('-')) {
            // Array
            const arr = [];
            while (i < lines.length && lines[i].trimStart().startsWith('-')) {
              const itemVal = lines[i].trimStart().slice(1).trim();
              arr.push(parseValue(itemVal));
              i++;
            }
            obj[key] = arr;
          } else {
            obj[key] = parseObject(lineIndent + 2);
          }
          continue;
        }
        obj[key] = null;
        continue;
      }

      // Handle inline arrays: [a, b, c]
      if (value.startsWith('[') && value.endsWith(']')) {
        obj[key] = value.slice(1, -1).split(',').map((s) => parseValue(s.trim()));
      } else if (value.startsWith('{') && value.endsWith('}')) {
        obj[key] = parseInlineObject(value);
      } else {
        obj[key] = parseValue(value);
      }
      i++;
    }
    return obj;
  }

  function parseInlineObject(str) {
    const inner = str.slice(1, -1).trim();
    const pairs = inner.split(',').map((s) => s.trim());
    const obj = {};
    for (const pair of pairs) {
      const c = pair.indexOf(':');
      if (c >= 0) obj[pair.slice(0, c).trim()] = parseValue(pair.slice(c + 1).trim());
    }
    return obj;
  }

  if (!advance()) return result;
  return parseObject(0);
}

/** Write generated-trails.ts */
function writeGenerated(trails) {
  // Import trails from data.ts for legacy compatibility
  const lines = [
    '// AUTO-GENERATED by scripts/sync-trails.mjs — do not edit.',
    '// To regenerate: node scripts/sync-trails.mjs',
    `// Generated: ${new Date().toISOString()}`,
    '',
    "import type { Trail } from './types';",
    '',
    '/** Trails whose geometry is derived from OSM, GPX, or manual coordinates via sync-trails. */',
    'export const GENERATED_TRAILS: Trail[] = [',
  ];

  for (const t of trails) {
    const indent = '  ';
    lines.push(`${indent}{`);
    lines.push(`${indent}  id: "${t.id}",`);
    lines.push(`${indent}  name: "${esc(t.name)}",`);
    lines.push(`${indent}  description: "${esc(t.description)}",`);
    lines.push(`${indent}  durationMinutes: ${t.durationMinutes},`);
    lines.push(`${indent}  distanceKm: ${t.distanceKm},`);
    lines.push(`${indent}  familyBiking: ${t.familyBiking},`);
    lines.push(`${indent}  difficulty: "${t.difficulty}",`);
    lines.push(`${indent}  parking: {`);
    lines.push(`${indent}    name: "${esc(t.parking.name)}",`);
    lines.push(`${indent}    description: "${esc(t.parking.description)}",`);
    lines.push(`${indent}    coordinate: { lng: ${t.parking.coordinate.lng}, lat: ${t.parking.coordinate.lat} },`);
    lines.push(`${indent}  },`);
    lines.push(`${indent}  path: [`);
    lines.push(formatPathArray(t.path));
    lines.push(`${indent}  ],`);
    lines.push(`${indent}  geometry: {`);
    lines.push(`${indent}    source: "${t.geometry.source}",`);
    lines.push(`${indent}    quality: "${t.geometry.quality}",`);
    lines.push(`${indent}    reviewedOn: "${t.geometry.reviewedOn}",`);
    lines.push(`${indent}    sourceIds: [${t.geometry.sourceIds.map((id) => `"${id}"`).join(', ')}],`);
    if (t.geometry.sourceUrl) lines.push(`${indent}    sourceUrl: "${esc(t.geometry.sourceUrl)}",`);
    if (t.geometry.notes) lines.push(`${indent}    notes: "${esc(t.geometry.notes)}",`);
    lines.push(`${indent}  },`);
    lines.push(`${indent}  elevationProfile: [`);
    for (const ep of t.elevationProfile) {
      lines.push(`${indent}    { distance: ${ep.distance}, elevation: ${ep.elevation} },`);
    }
    lines.push(`${indent}  ],`);
    lines.push(`${indent}},`);
  }

  lines.push('];');
  fs.writeFileSync(OUTPUT_FILE, lines.join('\n') + '\n');
}

/** Write generated-trail-summaries.ts (lightweight list metadata, no geometry). */
function writeSummaries(trails) {
  const lines = [
    '// AUTO-GENERATED by scripts/sync-trails.mjs — do not edit.',
    '// To regenerate: node scripts/sync-trails.mjs',
    `// Generated: ${new Date().toISOString()}`,
    '',
    "import type { TrailSummary } from './types';",
    '',
    '/** Lightweight per-trail metadata for the list view (no path/elevation). */',
    'export const TRAIL_SUMMARIES: TrailSummary[] = [',
  ];

  for (const t of trails) {
    const indent = '  ';
    lines.push(`${indent}{`);
    lines.push(`${indent}  id: "${t.id}",`);
    lines.push(`${indent}  name: "${esc(t.name)}",`);
    lines.push(`${indent}  description: "${esc(t.description)}",`);
    lines.push(`${indent}  durationMinutes: ${t.durationMinutes},`);
    lines.push(`${indent}  distanceKm: ${t.distanceKm},`);
    lines.push(`${indent}  familyBiking: ${t.familyBiking},`);
    lines.push(`${indent}  difficulty: "${t.difficulty}",`);
    lines.push(`${indent}  parking: {`);
    lines.push(`${indent}    name: "${esc(t.parking.name)}",`);
    lines.push(`${indent}    description: "${esc(t.parking.description)}",`);
    lines.push(`${indent}    coordinate: { lng: ${t.parking.coordinate.lng}, lat: ${t.parking.coordinate.lat} },`);
    lines.push(`${indent}  },`);
    lines.push(`${indent}},`);
  }

  lines.push('];');
  fs.writeFileSync(SUMMARIES_FILE, lines.join('\n') + '\n');
}

function esc(s) {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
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

// ── Main ──

async function syncTrail(input) {
  const src = input.source;
  let resolved;

  if (src.osmRelation) {
    resolved = await resolveFromOsmRelation(src.osmRelation);
  } else if (src.osmWays) {
    resolved = await resolveFromOsmWays(src.osmWays, input.parking.coordinate, input.distanceKm);
  } else if (src.gpxFile) {
    resolved = await resolveFromGpx(src.gpxFile, input.parking.coordinate);
  } else if (src.manual) {
    resolved = resolveFromManual(src.manual);
  } else {
    throw new Error('No source defined — set one of osmRelation, osmWays, gpxFile, or manual');
  }

  const path = resolved.path;
  const oneWayKm = pathDistanceKm(path);
  const start = path[0], end = path[path.length - 1];
  const startEndKm = haversineKm(start, end);
  const looksLoop = startEndKm < 0.1;

  // Detect out-and-back vs loop vs one-way.
  // Only treat as a loop if the path actually returns near its start
  // AND the path has enough points to represent a full circuit.
  const authDistance = input.distanceKm;
  const effectiveLoop = looksLoop && path.length >= 15;
  // Out-and-back: one-way is roughly half the authored distance (tolerance 45%)
  const isOutAndBack = !effectiveLoop && authDistance > 0
    && Math.abs(oneWayKm / (authDistance / 2) - 1) < 0.45;
  // Round to 2 decimal places; double for out-and-back
  const distanceKm = Math.round((isOutAndBack ? oneWayKm * 2 : oneWayKm) * 100) / 100;

  const pace = input.paceMinPerKm ?? PACE[input.difficulty] ?? 12;
  const durationMinutes = Math.round(distanceKm * pace / 5) * 5; // round to 5 min

  // Elevation
  let elevations;
  if (NO_ELEVATION) {
    elevations = path.map(() => 0);
  } else if (resolved.embeddedElevation) {
    elevations = resolved.embeddedElevation;
  } else {
    elevations = await fetchElevations(path);
  }
  const elevationProfile = buildElevationProfile(path, elevations, distanceKm);

  // Geometry metadata: prefer YAML-declared values, fall back to computed
  const declaredSource = input.geometrySource;
  const computedSource = resolved.sourceKind === 'gpx'
    ? 'official-map-trace'
    : resolved.sourceKind === 'osm-relation'
      ? 'osm'
      : resolved.sourceKind === 'osm-ways'
        ? 'osm'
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
    ?? `Synced via ${resolved.sourceRef} | ${path.length} pts, ${distanceKm.toFixed(2)} km${looksLoop ? ' loop' : isOutAndBack ? ' out-and-back' : ' one-way'}`;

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
    geometry: {
      source: declaredSource ?? computedSource,
      quality,
      reviewedOn,
      sourceIds,
      sourceUrl: input.sourceUrl ?? undefined,
      notes,
    },
    elevationProfile,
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

  const toSync = ONLY ? inputs.filter((i) => i.id === ONLY) : inputs;
  if (ONLY && toSync.length === 0) {
    console.error(`Trail "${ONLY}" not found in trails/`);
    process.exit(1);
  }

  const trails = [];
  for (const [idx, input] of toSync.entries()) {
    const label = `[${idx + 1}/${toSync.length}] ${input.id}`;
    try {
      process.stdout.write(`${label} … `);
      const trail = OFFLINE
        ? await syncTrailOffline(input)
        : await syncTrail(input);
      trails.push(trail);
      console.log(`${trail.distanceKm.toFixed(1)}km ${trail.path.length}pts ${trail.geometry.quality}`);
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
    }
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
  console.log(`\nWrote ${trails.length} trails to ${OUTPUT_FILE} and ${SUMMARIES_FILE}`);
}

async function loadExistingGenerated() {
  if (!fs.existsSync(OUTPUT_FILE)) return [];
  let src = fs.readFileSync(OUTPUT_FILE, 'utf8')
    .replace(/import[^\n]+/g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/export\s+const\s+GENERATED_TRAILS\s*:\s*Trail\[\]\s*=\s*/, 'globalThis.__G =');
  const ctx = { globalThis: {} };
  const vm = await import('node:vm');
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.globalThis.__G ?? [];
}

async function syncTrailOffline(input) {
  // Offline fallback: fall back to manual coords if available, preserving other source fields
  if (input.source?.manual) {
    return syncTrail({
      ...input,
      source: { ...input.source, osmRelation: undefined, osmWays: undefined, gpxFile: undefined },
    });
  }
  return syncTrail(input);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
