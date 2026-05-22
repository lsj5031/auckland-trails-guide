import fs from 'node:fs';
import https from 'node:https';

const DATA_FILE = 'src/data.ts';
const REPORT_FILE = 'scripts/osm-route-audit.json';
const CACHE_DIR = 'scripts/.osm-cache';
const WRITE = process.argv.includes('--write');
const REVIEWED_ON = '2026-05-22';
const OVERPASS_HOST = 'overpass-api.de';
const WALKABLE_HIGHWAYS = 'footway|path|cycleway|track|pedestrian|steps|service|residential|living_street|unclassified';
const MAX_QUERY_RADIUS_METERS = 900;
const MIN_CONFIDENCE_RATIO = 0.8;
const MAX_CONFIDENCE_RATIO = 1.2;
const NODE_PRECISION = 6;
const COORD_PRECISION = 6;

function parseTrails(source) {
  const marker = 'export const TRAILS: Trail[] = [';
  const start = source.indexOf(marker);
  if (start === -1) throw new Error('TRAILS array not found');

  const bodyStart = start + marker.length;
  const trails = [];
  let i = bodyStart;

  while (i < source.length) {
    while (i < source.length && ' \n\r\t,'.includes(source[i])) i++;
    if (source[i] === ']') break;
    if (source[i] !== '{') {
      i++;
      continue;
    }

    const trailStart = i;
    let braceDepth = 0;
    let bracketDepth = 0;
    let inString = false;
    let escaped = false;

    while (i < source.length) {
      const ch = source[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        braceDepth--;
        if (braceDepth === 0 && bracketDepth === 0) {
          i++;
          break;
        }
      } else if (ch === '[') {
        bracketDepth++;
      } else if (ch === ']') {
        bracketDepth--;
      }
      i++;
    }

    const trailEnd = i;
    const text = source.slice(trailStart, trailEnd);
    const id = matchString(text, 'id');
    if (!id) continue;

    trails.push({
      id,
      name: matchString(text, 'name') ?? id,
      description: matchString(text, 'description') ?? '',
      distanceKm: Number(text.match(/distanceKm:\s*([\d.]+)/)?.[1] ?? 0),
      parking: parseParking(text),
      path: parseCoordinateArray(text, 'path'),
      text,
      start: trailStart,
      end: trailEnd,
    });
  }

  return trails;
}

function matchString(text, key) {
  return text.match(new RegExp(`${key}:\\s*"([^"]*)"`))?.[1];
}

function parseParking(text) {
  const parkingText = text.match(/parking:\s*\{([\s\S]*?)\n\s*\},\n\s*path:/)?.[1] ?? '';
  const coord = parkingText.match(/coordinate:\s*\{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*\}/);
  return {
    coordinate: coord ? { lng: Number(coord[1]), lat: Number(coord[2]) } : null,
  };
}

function parseCoordinateArray(text, key) {
  const match = text.match(new RegExp(`${key}:\\s*\\[([\\s\\S]*?)\\]\\s*,`));
  if (!match) return [];
  return [...match[1].matchAll(/\{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*\}/g)]
    .map((coord) => ({ lng: Number(coord[1]), lat: Number(coord[2]) }));
}

function haversineKm(a, b) {
  const earthRadiusKm = 6371;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function toRadians(value) {
  return value * Math.PI / 180;
}

function pathDistanceKm(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += haversineKm(path[i - 1], path[i]);
  }
  return total;
}

function queryOverpass(query) {
  const postData = `data=${encodeURIComponent(query)}`;
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: OVERPASS_HOST,
      path: '/api/interpreter',
      method: 'POST',
      headers: {
        'User-Agent': 'auckland-trails-guide route audit',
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
          resolve(JSON.parse(body));
        } else {
          reject(new Error(`Overpass ${res.statusCode}: ${body.slice(0, 200)}`));
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('Overpass request timed out'));
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function fetchWays(trail) {
  const center = trail.parking.coordinate ?? trail.path[0];
  const radius = radiusForTrail(trail);
  const cacheFile = `${CACHE_DIR}/${trail.id}.json`;
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    return parseOverpassWays(cached);
  }

  const query = `[out:json][timeout:25];
(
  way["highway"~"${WALKABLE_HIGHWAYS}"](around:${radius},${center.lat},${center.lng});
  relation["route"~"hiking|foot|bicycle"]["name"](around:${radius},${center.lat},${center.lng});
);
out tags geom;`;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const result = await queryOverpassWithRetry(query);
  fs.writeFileSync(cacheFile, `${JSON.stringify(result)}\n`);
  return parseOverpassWays(result);
}

async function queryOverpassWithRetry(query) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await queryOverpass(query);
    } catch (error) {
      lastError = error;
      const retryable = /Overpass (429|504|502|503)|timed out/i.test(error.message);
      if (!retryable || attempt === 3) break;
      await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
    }
  }
  throw lastError;
}

function parseOverpassWays(result) {
  return result.elements
    .filter((element) => element.geometry?.length >= 2)
    .map((element) => ({
      id: `${element.type}/${element.id}`,
      name: element.tags?.name ?? '',
      tags: element.tags ?? {},
      path: element.geometry.map((point) => ({ lat: point.lat, lng: point.lon })),
    }));
}

function radiusForTrail(trail) {
  const radius = Math.ceil(Math.min(MAX_QUERY_RADIUS_METERS, Math.max(350, trail.distanceKm * 120)));
  return trail.id === 'rangitoto-summit' ? 1400 : radius;
}

function buildGraph(ways) {
  const graph = new Map();
  const segments = [];

  for (const way of ways) {
    for (let i = 1; i < way.path.length; i++) {
      const a = way.path[i - 1];
      const b = way.path[i];
      const aKey = nodeKey(a);
      const bKey = nodeKey(b);
      addNode(graph, aKey, a);
      addNode(graph, bKey, b);
      const distance = haversineKm(a, b);
      const segment = { aKey, bKey, distance, wayId: way.id };
      segments.push({ ...segment, a, b });
      addEdge(graph, aKey, bKey, distance, way.id);
      addEdge(graph, bKey, aKey, distance, way.id);
    }
  }

  return { graph, segments };
}

function nodeKey(point) {
  return `${point.lat.toFixed(NODE_PRECISION)},${point.lng.toFixed(NODE_PRECISION)}`;
}

function addNode(graph, key, point) {
  if (!graph.has(key)) {
    graph.set(key, { key, point, edges: [] });
  }
}

function addEdge(graph, from, to, distance, wayId) {
  graph.get(from).edges.push({ to, distance, wayId });
}

function nearestNode(graph, point) {
  let best = null;
  for (const node of graph.values()) {
    const distance = haversineKm(point, node.point);
    if (!best || distance < best.distance) {
      best = { key: node.key, distance };
    }
  }
  return best;
}

function dijkstra(graph, startKey, endKey) {
  if (startKey === endKey) return { keys: [startKey], wayIds: [] };

  const distances = new Map([[startKey, 0]]);
  const previous = new Map();
  const previousWay = new Map();
  const queue = new Set(graph.keys());

  while (queue.size > 0) {
    let current = null;
    let currentDistance = Infinity;
    for (const key of queue) {
      const distance = distances.get(key) ?? Infinity;
      if (distance < currentDistance) {
        current = key;
        currentDistance = distance;
      }
    }

    if (!current || currentDistance === Infinity) break;
    queue.delete(current);
    if (current === endKey) break;

    for (const edge of graph.get(current).edges) {
      if (!queue.has(edge.to)) continue;
      const nextDistance = currentDistance + edge.distance;
      if (nextDistance < (distances.get(edge.to) ?? Infinity)) {
        distances.set(edge.to, nextDistance);
        previous.set(edge.to, current);
        previousWay.set(edge.to, edge.wayId);
      }
    }
  }

  if (!previous.has(endKey)) return null;

  const keys = [endKey];
  const wayIds = [];
  let current = endKey;
  while (current !== startKey) {
    wayIds.push(previousWay.get(current));
    current = previous.get(current);
    keys.push(current);
  }

  return { keys: keys.reverse(), wayIds: wayIds.reverse() };
}

function mapMatchTrail(trail, ways) {
  const { graph } = buildGraph(ways);
  if (graph.size < 2 || trail.path.length < 2) return null;

  const matched = trail.path
    .map((point) => nearestNode(graph, point))
    .filter(Boolean);
  const deduped = [];
  for (const match of matched) {
    if (deduped[deduped.length - 1]?.key !== match.key) {
      deduped.push(match);
    }
  }
  if (deduped.length < 2) return null;

  const routeKeys = [];
  const sourceIds = new Set();
  let failedSegments = 0;

  for (let i = 1; i < deduped.length; i++) {
    const start = deduped[i - 1];
    const end = deduped[i];
    const segment = dijkstra(graph, start.key, end.key);
    if (!segment) {
      failedSegments++;
      continue;
    }
    segment.wayIds.forEach((id) => sourceIds.add(id));
    if (routeKeys.length > 0) routeKeys.pop();
    routeKeys.push(...segment.keys);
  }

  const path = dedupeCoordinates(routeKeys.map((key) => graph.get(key).point));
  if (path.length < 2) return null;

  const distanceKm = pathDistanceKm(path);
  const ratio = trail.distanceKm > 0 ? distanceKm / trail.distanceKm : 0;
  const waypointSnapMeters = Math.round(
    matched.reduce((sum, match) => sum + match.distance, 0) / matched.length * 1000,
  );
  const quality = failedSegments === 0 && ratio >= MIN_CONFIDENCE_RATIO && ratio <= MAX_CONFIDENCE_RATIO
    ? 'verified'
    : ratio >= 0.35
      ? 'partial'
      : 'manual-review-needed';

  return {
    path: normalizePath(path),
    sourceIds: [...sourceIds],
    distanceKm,
    ratio,
    quality,
    failedSegments,
    waypointSnapMeters,
  };
}

function namedWayFallback(trail, ways) {
  const trailTokens = tokenSet(trail.name);
  let best = null;

  for (const way of ways) {
    if (!way.name || way.path.length < 20) continue;
    const wayTokens = tokenSet(way.name);
    const overlap = [...trailTokens].filter((token) => wayTokens.has(token)).length;
    const hasStrongNameMatch = overlap >= 2 || [...wayTokens].some((token) => trailTokens.has(token) && token.length >= 6);
    if (!hasStrongNameMatch) continue;

    const distanceKm = pathDistanceKm(way.path);
    const parkingDistance = trail.parking.coordinate ? Math.min(...way.path.map((point) => haversineKm(point, trail.parking.coordinate))) : 0;
    const score = overlap * 10 + Math.min(distanceKm, trail.distanceKm) - parkingDistance * 2;
    if (!best || score > best.score) {
      best = { way, score, distanceKm, parkingDistance };
    }
  }

  if (!best || best.parkingDistance > 2) return null;

  const ratio = trail.distanceKm > 0 ? best.distanceKm / trail.distanceKm : 0;
  const quality = ratio >= MIN_CONFIDENCE_RATIO && ratio <= MAX_CONFIDENCE_RATIO
    ? 'verified'
    : ratio >= 0.35
      ? 'partial'
      : 'manual-review-needed';

  return {
    path: normalizePath(best.way.path),
    sourceIds: [best.way.id],
    distanceKm: best.distanceKm,
    ratio,
    quality,
    failedSegments: 0,
    waypointSnapMeters: Math.round(best.parkingDistance * 1000),
    notes: `${best.distanceKm.toFixed(2)} km named OSM way "${best.way.name}" vs displayed ${trail.distanceKm.toFixed(1)} km`,
  };
}

function tokenSet(value) {
  const stopwords = new Set(['and', 'the', 'walk', 'walkway', 'path', 'track', 'trail', 'loop', 'coastal', 'summit']);
  return new Set(
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3 && !stopwords.has(token)),
  );
}

function dedupeCoordinates(path) {
  const deduped = [];
  for (const point of path) {
    const last = deduped[deduped.length - 1];
    if (!last || last.lat !== point.lat || last.lng !== point.lng) {
      deduped.push(point);
    }
  }
  return deduped;
}

function normalizePath(path) {
  return path.map((point) => ({
    lng: Number(point.lng.toFixed(COORD_PRECISION)),
    lat: Number(point.lat.toFixed(COORD_PRECISION)),
  }));
}

function replaceArray(text, key, formattedArray) {
  const label = `${key}: [`;
  const start = text.indexOf(label);
  if (start === -1) return text;
  let i = start + label.length;
  let depth = 1;
  while (i < text.length && depth > 0) {
    if (text[i] === '[') depth++;
    else if (text[i] === ']') depth--;
    i++;
  }
  return text.slice(0, start) + `${key}: [\n${formattedArray}\n    ]` + text.slice(i);
}

function replaceOrInsertGeometry(text, geometryBlock) {
  const existing = text.match(/\n\s{4}geometry:\s*\{[\s\S]*?\n\s{4}\},/);
  if (existing) {
    return text.replace(existing[0], `\n${geometryBlock},`);
  }
  return text.replace(/\n\s{4}elevationProfile:/, `\n${geometryBlock},\n    elevationProfile:`);
}

function formatPath(path) {
  return path
    .map((point) => `      { lng: ${formatNumber(point.lng)}, lat: ${formatNumber(point.lat)} },`)
    .join('\n');
}

function formatGeometry(result) {
  const sourceIds = result.sourceIds.length > 0
    ? result.sourceIds.map((id) => `"${id}"`).join(', ')
    : '"manual-review-needed"';
  const distanceNote = `${result.distanceKm.toFixed(2)} km OSM trace vs displayed ${result.displayDistanceKm.toFixed(1)} km`;
  const notes = result.notes ?? distanceNote;
  return [
    '    geometry: {',
    '      source: "osm",',
    `      quality: "${result.quality}",`,
    `      reviewedOn: "${REVIEWED_ON}",`,
    `      sourceIds: [${sourceIds}],`,
    `      notes: "${escapeString(notes)}",`,
    '    }',
  ].join('\n');
}

function formatNumber(value) {
  return Number(value.toFixed(COORD_PRECISION)).toString();
}

function escapeString(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function updateTrailText(text, result) {
  let next = replaceArray(text, 'path', formatPath(result.path));
  next = replaceOrInsertGeometry(next, formatGeometry(result));
  return next;
}

async function main() {
  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const trails = parseTrails(source);
  const reports = [];
  let nextSource = source;
  let offset = 0;

  console.log(`Found ${trails.length} trails`);

  for (const [index, trail] of trails.entries()) {
    process.stdout.write(`[${index + 1}/${trails.length}] ${trail.name} `);
    try {
      const ways = await fetchWays(trail);
      const matched = mapMatchTrail(trail, ways);
      const namedFallback = namedWayFallback(trail, ways);
      const bestMatched = chooseBestResult(matched, namedFallback);
      const fallback = {
        path: normalizePath(trail.path),
        sourceIds: [],
        distanceKm: pathDistanceKm(trail.path),
        ratio: trail.distanceKm > 0 ? pathDistanceKm(trail.path) / trail.distanceKm : 0,
        quality: 'manual-review-needed',
        failedSegments: 0,
        waypointSnapMeters: null,
        notes: 'OSM graph match was unavailable; kept existing handmade route pending manual review',
      };
      const result = bestMatched ?? fallback;
      result.displayDistanceKm = trail.distanceKm;

      reports.push({
        id: trail.id,
        name: trail.name,
        quality: result.quality,
        sourceIds: result.sourceIds,
        displayedDistanceKm: trail.distanceKm,
        tracedDistanceKm: Number(result.distanceKm.toFixed(2)),
        distanceRatio: Number(result.ratio.toFixed(2)),
        points: result.path.length,
        failedSegments: result.failedSegments,
        waypointSnapMeters: result.waypointSnapMeters,
      });

      if (WRITE) {
        const updated = updateTrailText(trail.text, result);
        const start = trail.start + offset;
        const end = trail.end + offset;
        nextSource = nextSource.slice(0, start) + updated + nextSource.slice(end);
        offset += updated.length - trail.text.length;
      }

      console.log(`${result.quality} ${result.path.length}pts ${result.distanceKm.toFixed(2)}km (${ways.length} OSM ways)`);
    } catch (error) {
      reports.push({
        id: trail.id,
        name: trail.name,
        quality: 'manual-review-needed',
        sourceIds: [],
        displayedDistanceKm: trail.distanceKm,
        tracedDistanceKm: Number(pathDistanceKm(trail.path).toFixed(2)),
        distanceRatio: Number((pathDistanceKm(trail.path) / trail.distanceKm).toFixed(2)),
        points: trail.path.length,
        error: error.message,
      });
      console.log(`error: ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  fs.writeFileSync(REPORT_FILE, `${JSON.stringify(reports, null, 2)}\n`);
  if (WRITE) {
    fs.writeFileSync(DATA_FILE, nextSource);
  }

  const counts = reports.reduce((acc, report) => {
    acc[report.quality] = (acc[report.quality] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`Audit written to ${REPORT_FILE}`);
  console.log(counts);
  if (!WRITE) console.log('Dry run only. Re-run with --write to update src/data.ts.');
}

function chooseBestResult(primary, fallback) {
  if (!primary) return fallback;
  if (!fallback) return primary;
  if (qualityRank(fallback.quality) > qualityRank(primary.quality)) return fallback;
  if (fallback.quality === primary.quality && fallback.ratio > primary.ratio && fallback.sourceIds.length <= primary.sourceIds.length) {
    return fallback;
  }
  return primary;
}

function qualityRank(quality) {
  if (quality === 'verified') return 3;
  if (quality === 'partial') return 2;
  return 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
