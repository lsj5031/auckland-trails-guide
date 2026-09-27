/**
 * Second-DEM elevation client for cross-validation.
 *
 * Queries the SRTM GL1 30m DEM served by the OpenTopoData public API — the
 * independent second source used to check the committed profiles (a contour
 * interpolation via `nzdem8m`, not LiDAR). Large per-point disagreements between
 * the two flag likely errors in one of them.
 *
 * Results are cached per-coordinate in .srtm-cache/ under a versioned,
 * dataset-namespaced key (shared cacheKey implementation), so nearby samples
 * cannot collide and a dataset/processing change never reuses stale values.
 * Legacy unversioned batch files at the cache root are left in place, isolated.
 *
 * No-data is represented explicitly as null, never coerced to 0, so callers
 * can tell "unassessed" apart from "sea level".
 */
import fs from 'node:fs';
import path from 'node:path';
import { queryOpenTopoData, cacheKey } from './elevation.mjs';

export const REFERENCE_DATASET = 'srtm30m';
const MAX_BATCH = 100;
const CACHE_VERSION = 2;
const CACHE_ROOT = path.join(import.meta.dirname, '..', '..', '.srtm-cache');

fs.mkdirSync(path.join(CACHE_ROOT, `${REFERENCE_DATASET}-v${CACHE_VERSION}`), { recursive: true });

const _cache = new Map();

function loadCache() {
  if (_cache.size > 0) return;
  loadVersionedCacheInto(_cache, CACHE_ROOT, REFERENCE_DATASET, CACHE_VERSION);
}

/**
 * Local variant of the shared loader writing into our own map. The shared
 * loader serves the primary cache; here we mirror its validation rules
 * (explicit null kept as null, non-finite entries rejected) for the reference
 * dataset.
 */
function loadVersionedCacheInto(map, root, dataset, version) {
  const dir = path.join(root, `${dataset}-v${version}`);
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch {
      continue;
    }
    for (const [k, entry] of Object.entries(data.entries ?? {})) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.elevation === null) {
        map.set(k.includes('/') ? k : `${dataset}-v${version}/${k}`, { elevation: null, retrievedAt: entry.retrievedAt ?? null });
        continue;
      }
      if (typeof entry.elevation !== 'number' || !Number.isFinite(entry.elevation)) continue;
      map.set(k.includes('/') ? k : `${dataset}-v${version}/${k}`, { elevation: entry.elevation, retrievedAt: entry.retrievedAt ?? null });
    }
  }
}

function writeBatch(results, retrievedAt) {
  const dir = path.join(CACHE_ROOT, `${REFERENCE_DATASET}-v${CACHE_VERSION}`);
  fs.mkdirSync(dir, { recursive: true });
  const payload = { entries: {}, retrievedAt, dataset: REFERENCE_DATASET, version: CACHE_VERSION };
  for (const r of results) {
    const k = cacheKey(r.lat, r.lng, REFERENCE_DATASET, CACHE_VERSION);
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
 * Fetch SRTM reference elevations for an array of { lat, lng } points, aligned
 * to the input. Points outside the dataset return null (not 0), so callers can
 * tell "no data" apart from "sea level".
 */
export async function fetchReferenceElevations(points) {
  loadCache();

  const results = new Map();
  const uncached = [];
  for (let i = 0; i < points.length; i++) {
    const k = cacheKey(points[i].lat, points[i].lng, REFERENCE_DATASET, CACHE_VERSION);
    const cached = _cache.get(k);
    if (cached) {
      results.set(i, cached.elevation);
    } else {
      uncached.push({ index: i, point: points[i] });
    }
  }

  for (let batch = 0; batch < uncached.length; batch += MAX_BATCH) {
    const chunk = uncached.slice(batch, batch + MAX_BATCH);
    const locations = chunk.map((c) => `${c.point.lat.toFixed(6)},${c.point.lng.toFixed(6)}`).join('|');
    const data = await queryOpenTopoData(REFERENCE_DATASET, locations);

    const retrievedAt = new Date().toISOString();
    const toStore = [];
    for (let ci = 0; ci < chunk.length; ci++) {
      const r = data.results[ci];
      if (!r) continue;
      const elevation = r.elevation === null ? null : r.elevation;
      toStore.push({ lat: chunk[ci].point.lat, lng: chunk[ci].point.lng, elevation });
      results.set(chunk[ci].index, elevation);
    }
    writeBatch(toStore, retrievedAt);

    // Respect the public API's ~1 request/s limit between batches.
    if (batch + MAX_BATCH < uncached.length) await sleep(1100);
  }

  return points.map((_, i) => (results.has(i) ? results.get(i) : null));
}
