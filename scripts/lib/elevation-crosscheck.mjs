/**
 * Second-DEM elevation client for cross-validation.
 *
 * Queries the SRTM GL1 30m DEM served by the OpenTopoData public API — the
 * independent second source used to check the LINZ nzdem8m (LiDAR-derived)
 * profiles the app ships. Large per-point disagreements between the two flag
 * likely errors in one of them.
 *
 * Results are cached per-coordinate in .srtm-cache/ (separate from the primary
 * nzdem8m cache in .elevation-cache/ so the two datasets never collide).
 */
import fs from 'node:fs';
import path from 'node:path';
import { queryOpenTopoData } from './elevation.mjs';

const DATASET = 'srtm30m';
const MAX_BATCH = 100;
const CACHE_DIR = path.join(import.meta.dirname, '..', '..', '.srtm-cache');

fs.mkdirSync(CACHE_DIR, { recursive: true });

function key(lat, lng) {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

const _cache = new Map();

function loadCache() {
  if (_cache.size > 0) return;
  for (const file of fs.readdirSync(CACHE_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, file), 'utf8'));
      for (const r of data.results ?? []) {
        _cache.set(key(r.latitude, r.longitude), r.elevation);
      }
    } catch { /* skip corrupt cache entries */ }
  }
}

function writeBatch(results) {
  const ts = Date.now();
  fs.writeFileSync(
    path.join(CACHE_DIR, `batch-${ts}.json`),
    JSON.stringify({ results, queriedAt: new Date().toISOString() }, null, 2),
  );
  for (const r of results) _cache.set(key(r.latitude, r.longitude), r.elevation);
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
    const k = key(points[i].lat, points[i].lng);
    if (_cache.has(k)) {
      results.set(i, _cache.get(k));
    } else {
      uncached.push({ index: i, point: points[i] });
    }
  }

  for (let batch = 0; batch < uncached.length; batch += MAX_BATCH) {
    const chunk = uncached.slice(batch, batch + MAX_BATCH);
    const locations = chunk.map((c) => `${c.point.lat},${c.point.lng}`).join('|');
    const data = await queryOpenTopoData(DATASET, locations);

    const normalized = data.results.map((r) => ({
      latitude: r.location?.lat,
      longitude: r.location?.lng,
      elevation: Number.isFinite(r.elevation) ? r.elevation : null,
    }));
    writeBatch(normalized);

    for (const ch of chunk) {
      const match = data.results.find(
        (r) =>
          Math.abs(ch.point.lat - r.location.lat) < 1e-6 &&
          Math.abs(ch.point.lng - r.location.lng) < 1e-6,
      );
      if (match) {
        results.set(ch.index, Number.isFinite(match.elevation) ? match.elevation : null);
      }
    }

    // Respect the public API's ~1 request/s limit between batches.
    if (batch + MAX_BATCH < uncached.length) await sleep(1100);
  }

  return points.map((_, i) => (results.has(i) ? results.get(i) : null));
}
