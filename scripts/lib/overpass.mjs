/**
 * Overpass API client with on-disk caching for OSM data.
 * All queries are cached in scripts/.osm-cache/ so a trail only needs
 * to hit the network once.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { haversineKm } from './utils.mjs';

// Try the canonical endpoint first, then fall back to public mirrors. The main
// instance is frequently overloaded or unreachable from some networks, so a
// single-host client turns a transient outage into a broken sync.
const OVERPASS_HOSTS = [
  'overpass-api.de',
  'overpass.kumi.systems',
  'overpass.osm.ch',
];
const WALKABLE_HIGHWAYS = 'footway|path|cycleway|track|pedestrian|steps|service|residential|living_street|unclassified';
const MAX_QUERY_RADIUS_METERS = 900;
const CACHE_DIR = path.join(import.meta.dirname, '..', '.osm-cache');

/**
 * Fetch all walkable ways + named hiking relations around a point.
 * Cached per trail id.
 */
export async function fetchWaysForTrail(trailId, center, distanceKm) {
  const cacheFile = path.join(CACHE_DIR, `${trailId}.json`);
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    return parseOverpassWays(cached);
  }

  const radius = Math.ceil(Math.min(MAX_QUERY_RADIUS_METERS, Math.max(350, distanceKm * 120)));
  const query = `[out:json][timeout:25];
(
  way["highway"~"${WALKABLE_HIGHWAYS}"](around:${radius},${center.lat},${center.lng});
  relation["route"~"hiking|foot|bicycle"]["name"](around:${radius},${center.lat},${center.lng});
);
out tags geom;`;

  const result = await queryOverpassWithRetry(query);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(result) + '\n');
  return parseOverpassWays(result);
}

/**
 * Fetch a specific OSM relation and its member ways' geometry.
 */
export async function fetchRelation(relationId) {
  const cacheFile = path.join(CACHE_DIR, `relation-${relationId}.json`);
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    return parseOverpassRelation(cached);
  }

  const query = `[out:json][timeout:25];
relation(${relationId});
(._;>;);
out geom;`;

  const result = await queryOverpassWithRetry(query);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(result) + '\n');
  return parseOverpassRelation(result);
}

/**
 * Fetch specific OSM ways by id (for osmWays source).
 */
export async function fetchWaysById(wayIds) {
  const ids = wayIds.join(',');
  const hash = crypto.createHash('md5').update(ids).digest('hex').slice(0, 12);
  const cacheFile = path.join(CACHE_DIR, `ways-${hash}.json`);
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    return parseOverpassWays(cached);
  }

  const query = `[out:json][timeout:25];
way(id:${ids});
(._;>;);
out geom;`;

  const result = await queryOverpassWithRetry(query);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(result) + '\n');
  return parseOverpassWays(result);
}

function parseOverpassWays(result) {
  return (result.elements ?? [])
    .filter((el) => el.geometry?.length >= 2)
    .map((el) => ({
      id: `${el.type}/${el.id}`,
      name: el.tags?.name ?? '',
      tags: el.tags ?? {},
      path: el.geometry.map((pt) => ({ lat: pt.lat, lng: pt.lon })),
    }));
}

function parseOverpassRelation(result) {
  const rel = (result.elements ?? []).find((el) => el.type === 'relation');
  if (!rel) throw new Error(`Relation not found`);
  const memberRefs = (rel.members ?? [])
    .filter((m) => m.type === 'way')
    .map((m) => m.ref);
  const wayMap = new Map();
  for (const el of result.elements) {
    if (el.type === 'way' && el.geometry) {
      wayMap.set(el.id, el.geometry.map((pt) => ({ lat: pt.lat, lng: pt.lon })));
    }
  }
  // Reconstruct in member order
  const coords = [];
  for (const ref of memberRefs) {
    const way = wayMap.get(ref);
    if (!way) continue;
    if (coords.length === 0) {
      coords.push(...way);
    } else {
      // Determine orientation: check which end of 'way' is closer to our current end
      const last = coords[coords.length - 1];
      const distStart = haversineKm(last, way[0]);
      const distEnd = haversineKm(last, way[way.length - 1]);
      if (distStart < distEnd) {
        coords.push(...way.slice(1));
      } else {
        coords.push(...[...way].reverse().slice(1));
      }
    }
  }
  return { coords, memberRefs };
}

function queryOverpass(query, host) {
  const postData = `data=${encodeURIComponent(query)}`;
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: host,
      path: '/api/interpreter',
      method: 'POST',
      headers: {
        'User-Agent': 'auckland-trails-guide',
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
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
            reject(new Error(`Overpass ${host} returned non-JSON (${body.slice(0, 120)})`));
          }
        } else {
          reject(new Error(`Overpass ${host} ${res.statusCode}: ${body.slice(0, 200)}`));
        }
      });
    });
    req.on('timeout', () => { req.destroy(new Error(`Overpass ${host} request timed out`)); });
    req.on('error', (err) => {
      // Normalize network errors (e.g. AggregateError ETIMEDOUT has no message)
      // so callers always get a readable failure.
      reject(new Error(`Overpass ${host} request failed: ${err?.message || err?.code || 'network error'}`));
    });
    req.write(postData);
    req.end();
  });
}

async function queryOverpassWithRetry(query) {
  const attemptsPerHost = 2;
  let lastError;
  for (const host of OVERPASS_HOSTS) {
    for (let attempt = 1; attempt <= attemptsPerHost; attempt++) {
      try {
        return await queryOverpass(query, host);
      } catch (error) {
        lastError = error;
        const retryable = /Overpass (429|504|502|503)|timed out|ENOTFOUND|ETIMEDOUT|ECONNRESET|network error/i.test(error.message);
        if (!retryable || attempt === attemptsPerHost) break;
        await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
      }
    }
  }
  throw lastError ?? new Error('Overpass query failed');
}

// Re-exported for convenience
export { haversineKm } from './utils.mjs';
