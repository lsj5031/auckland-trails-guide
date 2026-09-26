/**
 * Auckland Council AKL Paths ArcGIS client with on-disk caching.
 *
 * The council's "AucklandPaths" feature layer (layer 9) is the authoritative
 * geometry source for council-managed trails. This module fetches a single
 * feature by OBJECTID and normalizes it to the shape the trail pipeline uses
 * ({ lng, lat } points plus the attributes needed to scaffold metadata).
 *
 * Results are cached in .council-cache/ so a trail only hits the network once;
 * delete the directory (or pass { useCache: false }) to refresh.
 */
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

export const COUNCIL_PATH_LAYER_URL =
  'https://mapspublic.aklc.govt.nz/arcgis/rest/services/Applications/AucklandPaths/MapServer/9';

const CACHE_DIR = path.join(import.meta.dirname, '..', '..', '.council-cache');

function requestJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: {
        'User-Agent': 'auckland-trails-guide',
        Accept: 'application/json',
      },
      timeout: 30000,
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error(`ArcGIS returned non-JSON (${body.slice(0, 120)})`));
          }
        } else {
          reject(new Error(`ArcGIS ${res.statusCode}: ${body.slice(0, 200)}`));
        }
      });
    }).on('timeout', () => {
      reject(new Error('ArcGIS request timed out'));
    }).on('error', (err) => {
      reject(new Error(`ArcGIS request failed: ${err?.message || err?.code || 'network error'}`));
    });
  });
}

function cacheFile(objectId) {
  return path.join(CACHE_DIR, `${objectId}.json`);
}

function readCache(objectId) {
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile(objectId), 'utf8'));
    if (cached?.objectId === objectId && Array.isArray(cached.path) && cached.path.length >= 2) {
      return cached;
    }
  } catch { /* missing or corrupt cache entry */ }
  return null;
}

/** Longest polyline in an ArcGIS feature's geometry, as [lng, lat] pairs. */
function longestPath(feature) {
  const paths = feature.geometry?.paths ?? [];
  return paths
    .filter((p) => Array.isArray(p) && p.length >= 2)
    .sort((a, b) => b.length - a.length)[0] ?? [];
}

/**
 * Fetch one council feature by OBJECTID and normalize it.
 *
 * Returns { objectId, itemId, name, typeA, typeB, walkingTime, cycleTime,
 * pathStart, distanceMeters, shapeLengthMeters, path: [{ lng, lat }] }.
 */
export async function fetchCouncilFeature(objectId, { useCache = true } = {}) {
  if (useCache) {
    const cached = readCache(objectId);
    if (cached) return cached;
  }

  const url = `${COUNCIL_PATH_LAYER_URL}/query?f=json&where=OBJECTID%3D${objectId}&outFields=*&returnGeometry=true&outSR=4326`;
  const result = await requestJson(url);
  const feature = result.features?.[0];
  if (!feature) throw new Error(`ArcGIS returned no feature for OBJECTID ${objectId}`);

  const path = longestPath(feature);
  if (path.length < 2) throw new Error(`ArcGIS feature ${objectId} has no usable geometry`);

  const attrs = feature.attributes ?? {};
  const normalized = {
    objectId: attrs.OBJECTID ?? objectId,
    itemId: attrs.ItemID ?? null,
    name: attrs.Name ?? null,
    typeA: attrs.TypeA ?? null,
    typeB: attrs.TypeB ?? null,
    walkingTime: attrs.WalkingTime ?? null,
    cycleTime: attrs.CycleTime ?? null,
    pathStart: attrs.PathStart ?? null,
    distanceMeters: attrs.Distance ?? null,
    shapeLengthMeters: attrs.SHAPE_Length ?? null,
    path: path.map(([lng, lat]) => ({ lng, lat })),
  };

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile(normalized.objectId), JSON.stringify(normalized, null, 2) + '\n');
  return normalized;
}

/** Canonical sourceId string for a council feature. */
export function councilSourceId(objectId, itemId) {
  return itemId != null
    ? `council-arcgis:itemid/${itemId}:objectid/${objectId}`
    : `council-arcgis:objectid/${objectId}`;
}

/** Canonical ArcGIS query URL for a council feature. */
export function councilSourceUrl(objectId) {
  return `${COUNCIL_PATH_LAYER_URL}/query?where=OBJECTID%3D${objectId}`;
}

/** Slugify a council name into a trail id (e.g. "Tāwhitokino Beach Path" → "tawhitokino-beach-path"). */
export function slugify(value) {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
