/**
 * Elevation API client with validated, versioned on-disk caching.
 *
 * Uses the free OpenTopoData public API with the LINZ national 8m DEM
 * (`nzdem8m`) as the primary elevation source for trail profiles. Results are
 * cached per-coordinate in .elevation-cache/<dataset-namespace>/ so each
 * lat/lng pair is fetched only once.
 *
 * Provenance note (corrected — do not "fix" this back): OpenTopoData describes
 * `nzdem8m` as an interpolation of LINZ 1:50,000 20 m contours (downloaded May
 * 2020) — a cartographic product, NOT the modern LiDAR-derived DEM. Treat it
 * as suitable for visualisation, not terrain analysis. The comments elsewhere
 * in this repo that call it LiDAR-derived overstate the source quality; see
 * docs/improvement-plan.md A2.
 *
 * Missing data is represented explicitly as `null` and never coerced to a
 * numeric zero: a missing sample must not be able to masquerade as sea level.
 * A failed lookup is a hard error rather than a silent fallback.
 */
import fs from 'node:fs';
import path from 'node:path';
import { haversineKm } from './utils.mjs';

export const PRIMARY_DATASET = 'nzdem8m';
/** Contour-interpolated product; see the provenance note above. */
export const PRIMARY_DATASET_DESCRIPTION =
  'LINZ 1:50k 20m contour interpolation (nzdem8m via OpenTopoData; NOT LiDAR)';
const MAX_BATCH = 100; // OpenTopoData accepts up to 100 locations per request
const CACHE_ROOT = path.join(import.meta.dirname, '..', '..', '.elevation-cache');

/**
 * Cache namespace: coordinates are quantised to 1e-5 deg (~1.1 m lat) and the
 * key is namespaced by dataset id + processing version, so a different
 * dataset, interpolation, or processing change can never reuse stale values
 * and nearby samples cannot collide. Legacy unversioned batch files at the
 * cache root are intentionally left in place, isolated from this namespace.
 */
const CACHE_VERSION = 2;
/** Quantised `lat,lng` coordinate shared by cache keys and the gap-fill table. */
export function quantisedCoord(lat, lng) {
  const q = (v) => (Math.round(v * 1e5) / 1e5).toFixed(5);
  return `${q(lat)},${q(lng)}`;
}
export function cacheKey(lat, lng, dataset = PRIMARY_DATASET, version = CACHE_VERSION) {
  return `${dataset}-v${version}/${quantisedCoord(lat, lng)}`;
}

/** Hash function for cache-entry validation and retrieval-time records. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

fs.mkdirSync(path.join(CACHE_ROOT, `${PRIMARY_DATASET}-v${CACHE_VERSION}`), { recursive: true });

const _cache = new Map();

/**
 * Load the versioned cache. Returns entries as { elevation, retrievedAt,
 * sourceHash } | null (explicit no-data). Invalid entries (null elevation
 * that predates explicit null handling, non-finite numbers) are rejected and
 * treated as absent, never as 0.
 */
export function loadVersionedCache(dataset = PRIMARY_DATASET, version = CACHE_VERSION) {
  const dir = path.join(CACHE_ROOT, `${dataset}-v${version}`);
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch {
      continue; // corrupt cache file: skip, never trust
    }
    for (const [k, entry] of Object.entries(data.entries ?? {})) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.elevation === null) {
        _cache.set(k.includes('/') ? k : `${dataset}-v${version}/${k}`, { elevation: null, retrievedAt: entry.retrievedAt ?? null });
        continue;
      }
      if (typeof entry.elevation !== 'number' || !Number.isFinite(entry.elevation)) {
        continue; // reject invalid entry: non-finite cached value must not bypass validation
      }
      _cache.set(k.includes('/') ? k : `${dataset}-v${version}/${k}`, { elevation: entry.elevation, retrievedAt: entry.retrievedAt ?? null });
    }
  }
}

function writeBatch(dataset, version, results, retrievedAt) {
  const dir = path.join(CACHE_ROOT, `${dataset}-v${version}`);
  fs.mkdirSync(dir, { recursive: true });
  const payload = { entries: {}, retrievedAt, dataset, version };
  for (const r of results) {
    const k = cacheKey(r.lat, r.lng, dataset, version);
    payload.entries[k] = {
      elevation: r.elevation === null ? null : Number(r.elevation),
      retrievedAt,
    };
    _cache.set(k, payload.entries[k]);
  }
  fs.writeFileSync(
    path.join(dir, `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`),
    JSON.stringify(payload, null, 2),
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Query a single OpenTopoData dataset with retry/backoff for its ~1 req/s rate
 * limit. Validates status, payload shape, expected sample count and finite
 * numeric heights before returning. Throws a readable error after exhausting
 * retries. Exported so the elevation cross-check can query the reference
 * dataset through the same retry + validation policy.
 */
export async function queryOpenTopoData(dataset, locations) {
  const expectedCount = locations.split('|').length;
  const url = `https://api.opentopodata.org/v1/${dataset}?locations=${encodeURIComponent(locations)}`;
  let lastError;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'auckland-trails-guide',
        },
        // Node's fetch never times out by default; a stalled connection must
        // not hang the pipeline forever.
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
      } else {
        const data = await res.json();
        if (data.status !== 'OK' || !Array.isArray(data.results)) {
          throw new Error(`unexpected response: ${JSON.stringify(data).slice(0, 120)}`);
        }
        if (data.results.length !== expectedCount) {
          throw new Error(
            `expected ${expectedCount} results, got ${data.results.length} ` +
            `(${JSON.stringify(data).slice(0, 120)})`,
          );
        }
        for (const r of data.results) {
          if (
            !r?.location || typeof r.location.lat !== 'number' || typeof r.location.lng !== 'number' ||
            (r.elevation !== null && typeof r.elevation !== 'number') ||
            (r.elevation !== null && !Number.isFinite(r.elevation))
          ) {
            throw new Error(`malformed result entry: ${JSON.stringify(r).slice(0, 120)}`);
          }
        }
        return data;
      }
    } catch (err) {
      lastError = err;
    }
    // Exponential backoff; the last attempt rethrows below.
    if (attempt < 4) await sleep(2000 * 2 ** attempt);
  }
  throw new Error(
    `${dataset} elevation lookup failed (${lastError?.message ?? 'unknown error'}). ` +
    `Fix the network issue and re-run.`
  );
}

/**
 * Fetch elevations for a path of {lat, lng} points.
 *
 * Returns an array aligned to the input where each element is a finite number
 * (metres) or `null` for an explicit no-data result (e.g. offshore). Missing
 * API results are NOT coerced to 0.
 *
 * Throws when the API cannot provide a response at all — callers that want to
 * proceed without elevation data must opt in explicitly (sync-trails uses
 * --no-elevation for that). Nulls are acceptable only where a caller decides
 * they are (profile generation rejects null samples; the
 * cross-check queries the reference dataset via queryOpenTopoData directly).
 */
/**
 * Measured gap fills (data/elevation-gap-fills.json, generated by
 * scripts/pilot/lidar-gap-fill.py): heights sampled from the LINZ LiDAR 1m
 * bare-earth DEM at coordinates where the primary source reports explicit
 * no-data (mudflats and estuary edges the contour interpolation cannot
 * resolve). These are measurements from a finer survey — not interpolations
 * from neighbouring vertices, which this pipeline refuses to fabricate.
 * A missing file or entry leaves the cell no-data and profile generation then
 * fails closed.
 */
const GAP_FILLS_FILE = path.join(import.meta.dirname, '..', '..', 'data', 'elevation-gap-fills.json');

export function loadMeasuredGapFills() {
  try {
    const data = JSON.parse(fs.readFileSync(GAP_FILLS_FILE, 'utf8'));
    const fills = new Map();
    for (const [k, v] of Object.entries(data.entries ?? {})) {
      if (typeof v?.elev === 'number' && Number.isFinite(v.elev)) fills.set(k, v.elev);
    }
    return fills;
  } catch {
    return new Map(); // absent/unreadable table -> cells stay no-data (fail closed)
  }
}

/**
 * Replace explicit no-data elevations with measured gap fills, keyed by the
 * same quantised coordinate as the elevation cache. Cells without a measured
 * fill are left untouched (still no-data). Returns the new array plus the
 * number of cells filled.
 */
export function applyMeasuredGapFills(pathPoints, elevations, fills) {
  let gapSamples = 0;
  const out = elevations.map((e, i) => {
    if (typeof e === 'number' && Number.isFinite(e)) return e;
    const filled = fills.get(quantisedCoord(pathPoints[i].lat, pathPoints[i].lng));
    if (filled === undefined) return e;
    gapSamples++;
    return filled;
  });
  return { elevations: out, gapSamples };
}

export async function fetchElevations(path) {
  // Single dataset by design; the cross-check queries its reference via
  // queryOpenTopoData directly rather than through this client.
  const dataset = PRIMARY_DATASET;
  loadVersionedCache(dataset);

  const results = new Map();
  const uncached = [];

  for (let i = 0; i < path.length; i++) {
    const k = cacheKey(path[i].lat, path[i].lng, dataset);
    const cached = _cache.get(k);
    if (cached) {
      results.set(i, cached.elevation);
    } else {
      uncached.push({ index: i, point: path[i] });
    }
  }

  for (let batch = 0; batch < uncached.length; batch += MAX_BATCH) {
    const chunk = uncached.slice(batch, batch + MAX_BATCH);
    const locations = chunk.map((c) => `${c.point.lat.toFixed(6)},${c.point.lng.toFixed(6)}`).join('|');

    const data = await queryOpenTopoData(dataset, locations);

    // Align results to the request by position: OpenTopoData returns one
    // result per requested location in order, and queryOpenTopoData validates
    // the count. The cache key is the canonical quantised request coordinate.
    const retrievedAt = new Date().toISOString();
    const toStore = [];
    for (let ci = 0; ci < chunk.length; ci++) {
      const r = data.results[ci];
      if (!r) continue; // validated count match guarantees alignment
      const elevation = r.elevation === null ? null : r.elevation;
      toStore.push({ lat: chunk[ci].point.lat, lng: chunk[ci].point.lng, elevation });
      results.set(chunk[ci].index, elevation);
    }
    writeBatch(dataset, CACHE_VERSION, toStore, retrievedAt);

    // Respect the public API's ~1 request/s limit between batches.
    if (batch + MAX_BATCH < uncached.length) await sleep(1100);
  }

  return path.map((_, i) => (results.has(i) ? results.get(i) : null));
}

/**
 * Journey type for a trail:
 *  - 'loop': circuit returning to its start without retracing;
 *  - 'one-way': open A→B journey;
 *  - 'out-and-back': geometry is ONLY the outward leg — the walked journey
 *    doubles it, and the profile constructs the return leg;
 *  - 'out-and-back-traced': geometry already contains both legs — never doubled;
 *  - 'unknown': evidence does not establish the shape.
 *
 * @typedef {'loop' | 'one-way' | 'out-and-back' | 'out-and-back-traced' | 'unknown'} JourneyType
 */

/** Shared projection helpers for the retrace check (local equirectangular). */
function projectForRetrace(path) {
  const M_PER_DEG_LAT = 111132;
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const p of path) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const lat0 = (minLat + maxLat) / 2;
  const kLng = 111320 * Math.cos((lat0 * Math.PI) / 180);
  return path.map((p) => ({
    x: (p.lng - (minLng + maxLng) / 2) * kLng,
    y: (p.lat - lat0) * M_PER_DEG_LAT,
  }));
}

function pointToPolylineMeters(px, py, xy) {
  let best = Infinity;
  for (let i = 1; i < xy.length; i++) {
    const ax = xy[i - 1].x, ay = xy[i - 1].y, bx = xy[i].x, by = xy[i].y;
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) best = d;
  }
  return best;
}

/**
 * Fraction of the second half of the path lying within `corridorM` of the
 * first half — the retraced-corridor signal that separates a genuine circuit
 * from a there-and-back spike that also "closes the loop".
 */
export function retraceFraction(path, corridorM = 30) {
  if (!Array.isArray(path) || path.length < 8) return 0;
  const xy = projectForRetrace(path);
  const half = Math.floor(xy.length / 2);
  const firstHalf = xy.slice(0, half);
  let close = 0;
  let total = 0;
  for (let i = half; i < xy.length; i++) {
    total++;
    if (pointToPolylineMeters(xy[i].x, xy[i].y, firstHalf) <= corridorM) close++;
  }
  return total ? close / total : 0;
}

/**
 * Infer the journey type from geometry, with the authored distance used only
 * as corroboration (never as the sole evidence — plan C2):
 *  - closes on its start + retraces its own corridor → 'out-and-back-traced';
 *  - closes on its start without retracing → 'loop';
 *  - open path whose endpoint is essentially its farthest point AND whose
 *    authored distance corroborates a doubled journey → 'out-and-back'
 *    (outward-only leg); shape alone is insufficient because any monotonic
 *    one-way path also ends at its farthest point;
 *  - otherwise 'one-way'.
 *
 * @param {number | null} [authoredDistanceKm]
 */
export function inferJourneyType(path, authoredDistanceKm = undefined) {
  if (!Array.isArray(path) || path.length < 2) return 'unknown';
  const start = path[0];
  const end = path[path.length - 1];
  const startEndKm = haversineKm(start, end);
  if (startEndKm < 0.1 && path.length >= 15) {
    // Closes on itself: loop, unless the second half just retraces the first.
    return retraceFraction(path) > 0.6 ? 'out-and-back-traced' : 'loop';
  }
  if (startEndKm >= 0.1) {
    let farthest = 0;
    for (const p of path) {
      const d = haversineKm(start, p);
      if (d > farthest) farthest = d;
    }
    const endFromStart = haversineKm(start, end);
    const endsAtFarthest = farthest > 0 && endFromStart / farthest > 0.95;
    if (endsAtFarthest && authoredDistanceKm > 0) {
      const geometryKm = pathDistanceKm(path);
      const doubled = Math.abs(geometryKm * 2 / authoredDistanceKm - 1) < 0.35;
      if (doubled) return 'out-and-back';
    }
  }
  return 'one-way';
}

function pathDistanceKm(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += haversineKm(path[i - 1], path[i]);
  return total;
}

/**
 * Build an ElevationProfile array (~30 evenly-spaced samples) over the
 * journey distance.
 *
 * For an out-and-back whose geometry is only the outward leg, the return leg
 * is constructed explicitly by mirroring the path (excluding the duplicated
 * turnaround vertex), so the chart extends to the represented journey
 * distance with real sampled elevations instead of a pinned tail. A fully
 * traced return journey ('out-and-back-traced') is used as-is — never doubled.
 *
 * Sampling is target-driven: each chart sample sits at its exact target
 * journey distance, with position AND elevation interpolated along the
 * geometry (sparse vertices therefore still fill every interval, and the
 * chart always ends exactly at the journey distance). Missing or invalid
 * elevations block profile generation; zero and negative heights remain valid.
 */
export function buildJourneyProfile(path, elevations, journeyType, totalKm) {
  const outwardOnly = journeyType === 'out-and-back';
  const virtualPath = outwardOnly
    ? [...path, ...path.slice(0, -1).reverse().map((p) => ({ lat: p.lat, lng: p.lng }))]
    : path;
  const virtualElevations = outwardOnly
    ? [...elevations, ...elevations.slice(0, -1).reverse()]
    : elevations;

  if (virtualPath.length < 2) {
    if (virtualElevations[0] == null || !Number.isFinite(virtualElevations[0])) {
      throw new Error('elevation profile: no valid elevation samples for path');
    }
    return [{ distance: 0, elevation: Math.round(virtualElevations[0]), lat: virtualPath[0]?.lat, lng: virtualPath[0]?.lng }];
  }

  // A missing height is not evidence for a neighbouring height.
  if (virtualElevations.length !== virtualPath.length ||
      virtualElevations.some((e) => typeof e !== 'number' || !Number.isFinite(e))) {
    throw new Error('elevation profile: missing or invalid elevation samples; refresh with a source covering the route');
  }
  const filled = virtualElevations;

  // Cumulative journey distances per vertex.
  const cum = [0];
  for (let i = 1; i < virtualPath.length; i++) {
    cum.push(cum[i - 1] + haversineKm(virtualPath[i - 1], virtualPath[i]));
  }
  const geometryKm = cum[cum.length - 1];
  if (geometryKm === 0) {
    return [{ distance: 0, elevation: Math.round(filled[0]), lat: virtualPath[0].lat, lng: virtualPath[0].lng }];
  }

  const sampleCount = 30;
  const profile = [];
  for (let k = 0; k < sampleCount; k++) {
    // The final sample is pinned to the journey distance; everything in
    // between is evenly spaced. Targets clamp to the traced geometry so an
    // authored journeyKm shorter than the trace cannot fabricate positions.
    const target = k === sampleCount - 1
      ? Math.min(totalKm, geometryKm)
      : Math.min((k / (sampleCount - 1)) * totalKm, geometryKm);

    // Find the segment containing the target and interpolate within it.
    let j = 1;
    while (j < cum.length - 1 && cum[j] < target) j++;
    const segStart = cum[j - 1];
    const segLen = cum[j] - segStart;
    const t = segLen > 0 ? (target - segStart) / segLen : 0;
    const a = virtualPath[j - 1], b = virtualPath[j];
    profile.push({
      distance: Number(target.toFixed(3)),
      elevation: Math.round(filled[j - 1] + (filled[j] - filled[j - 1]) * t),
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
    });
  }
  return profile;
}
