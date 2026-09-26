/**
 * Elevation API client with on-disk caching.
 *
 * Uses the free OpenTopoData public API with the LINZ national 8m DEM
 * (`nzdem8m`), the LiDAR-derived New Zealand elevation model — the primary
 * elevation source for trail profiles. Results are cached per-coordinate in
 * .elevation-cache/ so each lat/lng pair is fetched only once.
 *
 * A failed lookup is a hard error rather than a silent 0m fallback: writing a
 * flat elevation profile for a trail that was never sampled is worse than
 * failing loudly, because it looks correct and is indistinguishable from real
 * data.
 */
import fs from 'node:fs';
import path from 'node:path';
import { haversineKm } from './utils.mjs';

// LINZ national 8m DEM (LiDAR-derived where available), served by OpenTopoData.
const DATASET = 'nzdem8m';
const MAX_BATCH = 100; // OpenTopoData accepts up to 100 locations per request
const CACHE_DIR = path.join(import.meta.dirname, '..', '..', '.elevation-cache');

fs.mkdirSync(CACHE_DIR, { recursive: true });

/** Simple hash for cache keys */
function key(lat, lng) {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

const _cache = new Map();

function loadCache() {
  if (_cache.size > 0) return;
  const dir = CACHE_DIR;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      for (const r of data.results ?? []) {
        _cache.set(key(r.latitude, r.longitude), r.elevation);
      }
    } catch { /* skip corrupt cache files */ }
  }
}

function writeBatch(results) {
  const ts = Date.now();
  fs.writeFileSync(
    path.join(CACHE_DIR, `batch-${ts}.json`),
    JSON.stringify({ results, queriedAt: new Date().toISOString() }, null, 2)
  );
  for (const r of results) {
    _cache.set(key(r.latitude, r.longitude), r.elevation);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Query a single OpenTopoData dataset with retry/backoff for its ~1 req/s rate
 * limit. Returns the parsed JSON body or throws a readable error after
 * exhausting the retries. Exported so the elevation cross-check can query the
 * LINZ `nzdem8m` dataset through the same retry policy.
 */
export async function queryOpenTopoData(dataset, locations) {
  const url = `https://api.opentopodata.org/v1/${dataset}?locations=${encodeURIComponent(locations)}`;
  let lastError;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'auckland-trails-guide',
        },
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status}`);
      } else if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
      } else {
        const data = await res.json();
        if (data.status !== 'OK' || !Array.isArray(data.results)) {
          throw new Error(`unexpected response: ${JSON.stringify(data).slice(0, 120)}`);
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

async function lookupElevations(locations) {
  return queryOpenTopoData(DATASET, locations);
}

/**
 * Fetch elevations for a path, returning an array of elevations (meters).
 *
 * Batches uncached points in chunks of MAX_BATCH. Points outside the nzdem8m
 * dataset (e.g. offshore) return 0. Throws if the API cannot provide
 * elevations — callers that want to proceed without elevation data must opt in
 * explicitly (sync-trails uses --no-elevation for that).
 */
export async function fetchElevations(path) {
  loadCache();

  const results = new Map();
  const uncached = [];

  for (let i = 0; i < path.length; i++) {
    const k = key(path[i].lat, path[i].lng);
    if (_cache.has(k)) {
      results.set(i, _cache.get(k));
    } else {
      uncached.push({ index: i, point: path[i] });
    }
  }

  for (let batch = 0; batch < uncached.length; batch += MAX_BATCH) {
    const chunk = uncached.slice(batch, batch + MAX_BATCH);
    const locations = chunk.map((c) => `${c.point.lat},${c.point.lng}`).join('|');

    const data = await lookupElevations(locations);

    // Normalize to the cache's legacy shape so old and new cache files coexist.
    const normalized = data.results.map((r) => ({
      latitude: r.location?.lat,
      longitude: r.location?.lng,
      elevation: r.elevation,
    }));
    writeBatch(normalized);

    for (const ch of chunk) {
      const match = data.results.find(
        (r) =>
          Math.abs(ch.point.lat - r.location.lat) < 1e-6 &&
          Math.abs(ch.point.lng - r.location.lng) < 1e-6
      );
      if (match && Number.isFinite(match.elevation)) {
        results.set(ch.index, match.elevation);
      }
    }

    // Respect the public API's ~1 request/s limit between batches.
    if (batch + MAX_BATCH < uncached.length) await sleep(1100);
  }

  return path.map((_, i) => results.get(i) ?? 0);
}

/**
 * Build an ElevationProfile array (~30 evenly-spaced samples)
 * from a full path + its per-point elevations.
 */
export function buildElevationProfile(path, elevations, totalKm) {
  if (path.length < 2) return [{ distance: 0, elevation: elevations[0] ?? 0 }];

  const sampleCount = Math.min(30, path.length);
  const profile = [];

  // Walk the path cumulatively and sample at even km intervals
  let cumKm = 0;
  let sampleIdx = 0;

  for (let i = 0; i < path.length; i++) {
    if (i > 0) cumKm += haversineKm(path[i - 1], path[i]);
    const targetDist = (sampleIdx / (sampleCount - 1)) * totalKm;
    if (cumKm >= targetDist || i === path.length - 1) {
      profile.push({ distance: Number(targetDist.toFixed(3)), elevation: Math.round(elevations[i] ?? 0) });
      sampleIdx++;
      if (sampleIdx > sampleCount - 1) break;
    }
  }
  return profile;
}
