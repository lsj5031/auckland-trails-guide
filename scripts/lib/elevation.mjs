/**
 * Open-Elevation API client with on-disk caching.
 *
 * Uses the free open-elevation.com API (SRTM 30m DEM).
 * Results are cached per-coordinate in .elevation-cache/ so each
 * lat/lng pair is fetched only once.
 */
import fs from 'node:fs';
import path from 'node:path';

const API_URL = 'https://api.open-elevation.com/api/v1/lookup';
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

/**
 * Fetch elevations for a path, returning an array of elevations (meters).
 * Batches requests in chunks of 200 (API limit).
 * Falls back to 0 if the API is unavailable.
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

  // Batch uncached points
  for (let batch = 0; batch < uncached.length; batch += 200) {
    const chunk = uncached.slice(batch, batch + 200);
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locations: chunk.map((c) => ({ latitude: c.point.lat, longitude: c.point.lng })),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      writeBatch(data.results ?? []);
      for (const r of data.results ?? []) {
        for (const ch of chunk) {
          if (Math.abs(ch.point.lat - r.latitude) < 0.0001 && Math.abs(ch.point.lng - r.longitude) < 0.0001) {
            results.set(ch.index, r.elevation);
          }
        }
      }
    } catch (err) {
      console.warn(`  elevation API unavailable: ${err.message}; using 0m fallback`);
    }
  }

  // Assemble in order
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

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
