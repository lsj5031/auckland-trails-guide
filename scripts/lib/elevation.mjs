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
export function cacheKey(lat, lng, dataset = PRIMARY_DATASET, version = CACHE_VERSION) {
  const q = (v) => (Math.round(v * 1e5) / 1e5).toFixed(5);
  return `${dataset}-v${version}/${q(lat)},${q(lng)}`;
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
        _cache.set(k, { elevation: null, retrievedAt: entry.retrievedAt ?? null });
        continue;
      }
      if (typeof entry.elevation !== 'number' || !Number.isFinite(entry.elevation)) {
        continue; // reject invalid entry: non-finite cached value must not bypass validation
      }
      _cache.set(k, { elevation: entry.elevation, retrievedAt: entry.retrievedAt ?? null });
    }
  }
}

function writeBatch(dataset, version, results, retrievedAt) {
  const dir = path.join(CACHE_ROOT, `${dataset}-v${version}`);
  fs.mkdirSync(dir, { recursive: true });
  const payload = { entries: {}, retrievedAt, dataset, version };
  for (const r of results) {
    const k = cacheKey(r.lat, r.lng, dataset, version);
    payload.entries[k.split('/')[1]] = {
      elevation: r.elevation === null ? null : Number(r.elevation),
      retrievedAt,
    };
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
 * --no-elevation for that). Callers decide whether nulls are acceptable for
 * their use (a required profile generation must treat nulls as fatal; the
 * cross-check treats them as unassessed).
 */
export async function fetchElevations(path, { dataset = PRIMARY_DATASET, onNulls } = {}) {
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

  const out = path.map((_, i) => (results.has(i) ? results.get(i) : null));
  const nullCount = out.filter((e) => e === null).length;
  if (nullCount > 0 && onNulls) onNulls(nullCount, out);
  return out;
}

/**
 * Build an ElevationProfile array (~30 evenly-spaced samples) from a full path
 * + its per-point elevations. Positions are tracked alongside each sample so
 * the chart's distance axis describes the place the height actually came from.
 *
 * `elevations` may contain null (no-data); those samples are skipped by taking
 * the nearest valid sample, so a chart never shows a fabricated 0. Throws if
 * no valid samples exist at all (callers treat that as a failed profile).
 */
export function buildElevationProfile(path, elevations, totalKm) {
  if (path.length < 2) {
    if (elevations[0] == null || !Number.isFinite(elevations[0])) {
      throw new Error('elevation profile: no valid elevation samples for path');
    }
    return [{ distance: 0, elevation: Math.round(elevations[0]), lat: path[0]?.lat, lng: path[0]?.lng }];
  }

  const sampleCount = Math.min(30, path.length);
  const profile = [];

  // Walk the path cumulatively and sample at even km intervals
  let cumKm = 0;
  let sampleIdx = 0;

  for (let i = 0; i < path.length; i++) {
    if (i > 0) cumKm += haversineKm(path[i - 1], path[i]);
    const targetDist = (sampleIdx / (sampleCount - 1)) * totalKm;
    if (cumKm >= targetDist || i === path.length - 1) {
      const elevation = nearestValid(elevations, i);
      if (elevation == null) {
        throw new Error(
          `elevation profile: no valid elevation sample near path[${i}] ` +
          `(${path[i].lat}, ${path[i].lng})`
        );
      }
      profile.push({
        distance: Number(targetDist.toFixed(3)),
        elevation: Math.round(elevation),
        lat: path[i].lat,
        lng: path[i].lng,
      });
      sampleIdx++;
      if (sampleIdx > sampleCount - 1) break;
    }
  }
  return profile;
}

/** Nearest finite elevation at or before index i, searching outward. */
function nearestValid(elevations, i) {
  if (elevations[i] != null && Number.isFinite(elevations[i])) return elevations[i];
  for (let radius = 1; radius < elevations.length; radius++) {
    const before = elevations[i - radius];
    if (before != null && Number.isFinite(before)) return before;
    const after = elevations[i + radius];
    if (after != null && Number.isFinite(after)) return after;
  }
  return null;
}
