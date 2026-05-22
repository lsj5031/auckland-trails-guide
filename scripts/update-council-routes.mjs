import fs from 'node:fs';
import https from 'node:https';

const DATA_FILE = 'src/data.ts';
const REPORT_FILE = 'scripts/council-route-audit.json';
const WRITE = process.argv.includes('--write');
const REVIEWED_ON = '2026-05-22';
const COORD_PRECISION = 6;
const PATH_LAYER_URL = 'https://mapspublic.aklc.govt.nz/arcgis/rest/services/Applications/AucklandPaths/MapServer/9';

const COUNCIL_MATCHES = {
  'tamaki-drive': { itemId: 209 },
  'orakei-basin': { itemId: 161 },
  'mt-eden-summit': { itemId: 393 },
  'north-head': { itemId: 401 },
  'kitekite-falls': { itemId: 379 },
  'hobsonville-point-coastal': { itemId: 72 },
  'long-bay-coastal': { itemId: 388 },
  'shakespear-heritage': { itemId: 280 },
  'waitawa-kereru': { itemId: 237 },
  'wenderholm-perimeter': { itemId: 288 },
  'parnell-judges-bay': { itemId: 373 },
  'tuff-crater': { itemId: 44 },
  'duder-farm-loop': { itemId: 323 },
  'te-atatu-peninsula': { itemId: 150 },
  'milford-takapuna-coastal': { objectId: 982, officialDistanceKm: 2.8 },
  'maraetai-beach': { itemId: 114 },
  'tahuna-torea': { itemId: 156 },
  'mangere-lagoon': { itemId: 10 },
  'onepoto-domain': { itemId: 63 },
  'waiatarua-reserve': { itemId: 62 },
  'mercer-bay-loop': { itemId: 380 },
  'orewa-estuary': { itemId: 27 },
  'tawharanui-ecology': { itemId: 297 },
  'henderson-creek': { itemId: 83 },
  'opanuku-stream': { itemId: 95 },
  'totara-bridle': { itemId: 34 },
  'mt-victoria': { itemId: 397 },
  'achilles-point-walk': { itemId: 233 },
  'devonport-waterfront': { itemId: 203 },
  'mangere-mountain': { itemId: 398 },
  'maungarei-mt-wellington': { itemId: 400 },
  'hunua-falls': { itemId: 192 },
};

const MANUAL_REVIEW_NOTES = {
  'cornwall-park-loop': 'Council candidates exist (ItemID 399 Maungakiekie / One Tree Hill Path, 319 Cornwall Park Heritage Path, 320 Cornwall Park Loop Path), but none clearly matches the current combined loop without visual composition.',
  'western-springs': 'Council has separate Western Springs Path (ItemID 147) and Meola Reef Path (ItemID 69); the current app trail is a combined route that needs manual composition.',
  'auckland-domain': 'Council has multiple plausible Pukekawa / Auckland Domain routes; needs visual choice before replacing the current combined heritage loop.',
  'bastion-point': 'No matching AKL Paths route found for the memorial loop; keep provisional route pending official map trace.',
  'muriwai-gannet': 'Council Maukatia Gannet Path candidate only returns a tiny two-point geometry; keep route pending official map trace.',
  'ambury-park': 'Council Ambury Farm Path is much shorter than the current farm walk; needs visual review before replacement.',
  'blockhouse-bay-coastal': 'No exact AKL Paths route found for the Amio / Blockhouse Bay coastal loop.',
  'howick-foreshore': 'No exact AKL Paths route found for the Howick foreshore walk.',
  'omana-perimeter': 'Council Omana Perimeter Path exists, but the app parking/start metadata is far from the council route and needs review together.',
  'bethells-beach': 'No AKL Paths route found for Te Henga / Bethells Beach.',
  'westhaven-promenade': 'Council Westhaven Path exists, but the current route includes Point Erin and needs manual composition.',
  'coxs-bay-reserve': 'No exact AKL Paths route found for the Coxs Bay / Herne Bay coastal walk.',
  'rangitoto-summit': 'No AKL Paths route found for Rangitoto Island Summit Track.',
  'arataki-nature-trail': 'No exact AKL Paths route found for Arataki Nature Trail.',
  'piha-to-karekare': 'No exact AKL Paths route found for Piha to Karekare; likely needs official DOC/Auckland Council park map tracing.',
};

function parseTrails(source) {
  const marker = 'export const TRAILS: Trail[] = [';
  const start = source.indexOf(marker);
  if (start === -1) throw new Error('TRAILS array not found');

  const trails = [];
  let i = start + marker.length;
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

    const text = source.slice(trailStart, i);
    const id = matchString(text, 'id');
    if (id) {
      trails.push({
        id,
        name: matchString(text, 'name') ?? id,
        distanceKm: Number(text.match(/distanceKm:\s*([\d.]+)/)?.[1] ?? 0),
        parking: parseParking(text),
        path: parseCoordinateArray(text, 'path'),
        text,
        start: trailStart,
        end: i,
      });
    }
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

function requestJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: {
        'User-Agent': 'auckland-trails-guide council route audit',
        Accept: 'application/json',
      },
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode === 200) resolve(JSON.parse(body));
        else reject(new Error(`Council ArcGIS ${res.statusCode}: ${body.slice(0, 200)}`));
      });
    }).on('error', reject);
  });
}

async function fetchCouncilFeature(match) {
  const where = match.objectId
    ? `OBJECTID=${match.objectId}`
    : `ItemID=${match.itemId}`;
  const url = `${PATH_LAYER_URL}/query?f=json&where=${encodeURIComponent(where)}&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=20`;
  const result = await requestJson(url);
  const candidates = result.features ?? [];
  if (candidates.length === 0) throw new Error(`No council feature found for ${where}`);

  return candidates
    .filter((feature) => feature.geometry?.paths?.[0]?.length >= 2)
    .sort((a, b) => b.geometry.paths[0].length - a.geometry.paths[0].length)[0];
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
  return path.slice(1).reduce((total, point, index) => total + haversineKm(path[index], point), 0);
}

function parkingDistanceKm(trail, path) {
  if (!trail.parking.coordinate) return null;
  return Math.min(...path.map((point) => haversineKm(point, trail.parking.coordinate)));
}

function normalizePath(path) {
  return path.map((point) => ({
    lng: Number(point.lng.toFixed(COORD_PRECISION)),
    lat: Number(point.lat.toFixed(COORD_PRECISION)),
  }));
}

function councilPath(feature) {
  return normalizePath(feature.geometry.paths[0].map(([lng, lat]) => ({ lng, lat })));
}

function geometryQuality(routeDistanceKm, displayDistanceKm, parkingDistance) {
  const ratio = displayDistanceKm > 0 ? routeDistanceKm / displayDistanceKm : 0;
  const startsNearParking = parkingDistance == null || parkingDistance <= 2;
  if (startsNearParking && ratio >= 0.8 && ratio <= 1.2) return 'verified';
  return 'partial';
}

function replaceDistance(text, distanceKm) {
  return text.replace(/distanceKm:\s*[\d.]+,/, `distanceKm: ${formatNumber(distanceKm)},`);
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
  if (existing) return text.replace(existing[0], `\n${geometryBlock},`);
  return text.replace(/\n\s{4}elevationProfile:/, `\n${geometryBlock},\n    elevationProfile:`);
}

function formatPath(path) {
  return path
    .map((point) => `      { lng: ${formatNumber(point.lng)}, lat: ${formatNumber(point.lat)} },`)
    .join('\n');
}

function formatGeometry(result) {
  return [
    '    geometry: {',
    '      source: "council",',
    `      quality: "${result.quality}",`,
    `      reviewedOn: "${REVIEWED_ON}",`,
    `      sourceIds: ["${result.sourceId}"],`,
    `      sourceUrl: "${PATH_LAYER_URL}/query?where=${encodeURIComponent(result.where)}",`,
    `      notes: "${escapeString(result.notes)}",`,
    '    }',
  ].join('\n');
}

function formatNumber(value) {
  return Number(value.toFixed(COORD_PRECISION)).toString();
}

function escapeString(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function manualReviewGeometry(trail, note) {
  return [
    '    geometry: {',
    '      source: "manual",',
    '      quality: "manual-review-needed",',
    `      reviewedOn: "${REVIEWED_ON}",`,
    '      sourceIds: ["manual-review-needed"],',
    `      notes: "${escapeString(note)}",`,
    '    }',
  ].join('\n');
}

function updateTrailText(text, result) {
  let next = replaceDistance(text, result.displayDistanceKm);
  next = replaceArray(next, 'path', formatPath(result.path));
  next = replaceOrInsertGeometry(next, formatGeometry(result));
  return next;
}

function markManualReview(text, trail) {
  const note = MANUAL_REVIEW_NOTES[trail.id] ?? 'No confident Auckland Council AKL Paths match found; route needs official source tracing.';
  return replaceOrInsertGeometry(text, manualReviewGeometry(trail, note));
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
    const match = COUNCIL_MATCHES[trail.id];
    if (!match) {
      const note = MANUAL_REVIEW_NOTES[trail.id] ?? 'No confident Auckland Council AKL Paths match found; route needs official source tracing.';
      reports.push({
        id: trail.id,
        name: trail.name,
        quality: 'manual-review-needed',
        source: 'manual',
        notes: note,
      });
      if (WRITE) {
        const updated = markManualReview(trail.text, trail);
        const start = trail.start + offset;
        const end = trail.end + offset;
        nextSource = nextSource.slice(0, start) + updated + nextSource.slice(end);
        offset += updated.length - trail.text.length;
      }
      console.log('manual-review-needed');
      continue;
    }

    const feature = await fetchCouncilFeature(match);
    const path = councilPath(feature);
    const routeDistanceKm = pathDistanceKm(path);
    const displayDistanceKm = match.officialDistanceKm
      ?? (Number(feature.attributes.Distance) > 0 ? Number(feature.attributes.Distance) / 1000 : trail.distanceKm);
    const parkingDistance = parkingDistanceKm(trail, path);
    const quality = geometryQuality(routeDistanceKm, displayDistanceKm, parkingDistance);
    const where = match.objectId ? `OBJECTID=${match.objectId}` : `ItemID=${match.itemId}`;
    const sourceId = match.objectId
      ? `council-arcgis:objectid/${feature.attributes.OBJECTID}`
      : `council-arcgis:itemid/${feature.attributes.ItemID}:objectid/${feature.attributes.OBJECTID}`;
    const result = {
      path,
      quality,
      displayDistanceKm,
      routeDistanceKm,
      parkingDistance,
      sourceId,
      where,
      layerId: 9,
      notes: `${feature.attributes.Name} from Auckland Council AKL Paths; ${routeDistanceKm.toFixed(2)} km traced line vs ${displayDistanceKm.toFixed(1)} km council distance`,
    };

    reports.push({
      id: trail.id,
      name: trail.name,
      source: 'council',
      quality,
      sourceId,
      councilName: feature.attributes.Name,
      councilItemId: feature.attributes.ItemID ?? null,
      councilObjectId: feature.attributes.OBJECTID,
      displayedDistanceKm: displayDistanceKm,
      tracedDistanceKm: Number(routeDistanceKm.toFixed(2)),
      distanceRatio: Number((routeDistanceKm / displayDistanceKm).toFixed(2)),
      parkingDistanceKm: parkingDistance == null ? null : Number(parkingDistance.toFixed(2)),
      points: path.length,
      notes: result.notes,
    });

    if (WRITE) {
      const updated = updateTrailText(trail.text, result);
      const start = trail.start + offset;
      const end = trail.end + offset;
      nextSource = nextSource.slice(0, start) + updated + nextSource.slice(end);
      offset += updated.length - trail.text.length;
    }

    console.log(`${quality} ${path.length}pts ${routeDistanceKm.toFixed(2)}km council=${displayDistanceKm.toFixed(1)}km`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  fs.writeFileSync(REPORT_FILE, `${JSON.stringify(reports, null, 2)}\n`);
  if (WRITE) fs.writeFileSync(DATA_FILE, nextSource);

  const counts = reports.reduce((acc, report) => {
    acc[report.quality] = (acc[report.quality] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`Audit written to ${REPORT_FILE}`);
  console.log(counts);
  if (!WRITE) console.log('Dry run only. Re-run with --write to update src/data.ts.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
