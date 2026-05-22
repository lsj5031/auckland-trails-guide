import fs from 'node:fs';
import https from 'node:https';

const DATA_FILE = 'src/data.ts';
const DECISIONS_FILE = 'public/route-review-decisions.json';
const REPORT_FILE = 'scripts/review-decision-application.json';
const WRITE = process.argv.includes('--write');
const REVIEWED_ON = '2026-05-22';
const COORD_PRECISION = 6;
const PATH_LAYER_URL = 'https://mapspublic.aklc.govt.nz/arcgis/rest/services/Applications/AucklandPaths/MapServer/9';
const START_LAYER_URL = 'https://mapspublic.aklc.govt.nz/arcgis/rest/services/Applications/AucklandPaths/MapServer/1';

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
        'User-Agent': 'auckland-trails-guide review decision application',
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

async function fetchPathFeature(decision) {
  const where = decision.candidateObjectId != null
    ? `OBJECTID=${decision.candidateObjectId}`
    : `ItemID=${decision.candidateItemId}`;
  const url = `${PATH_LAYER_URL}/query?f=json&where=${encodeURIComponent(where)}&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=20`;
  const result = await requestJson(url);
  const candidates = result.features ?? [];
  const feature = candidates
    .filter((candidate) => candidate.geometry?.paths?.[0]?.length >= 2)
    .sort((a, b) => b.geometry.paths[0].length - a.geometry.paths[0].length)[0];
  if (!feature) throw new Error(`No path feature found for ${where}`);
  return feature;
}

async function fetchSuggestedStart(itemId) {
  if (itemId == null) return null;
  const where = `ItemID=${itemId} AND Milestone='Start'`;
  const url = `${START_LAYER_URL}/query?f=json&where=${encodeURIComponent(where)}&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=20`;
  const result = await requestJson(url);
  const candidates = result.features ?? [];
  return candidates
    .filter((candidate) => candidate.geometry?.x != null && candidate.geometry?.y != null)
    .sort((a, b) => Number(b.attributes.Visible === 'Yes') - Number(a.attributes.Visible === 'Yes'))[0] ?? null;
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

function nearestPathDistanceKm(path, point) {
  if (!point || path.length === 0) return null;
  return Math.min(...path.map((candidate) => haversineKm(candidate, point)));
}

function normalizePath(path) {
  return path.map((point) => ({
    lng: Number(point.lng.toFixed(COORD_PRECISION)),
    lat: Number(point.lat.toFixed(COORD_PRECISION)),
  }));
}

function councilPath(feature) {
  const paths = feature.geometry.paths ?? [];
  const longest = paths.filter((path) => path.length >= 2).sort((a, b) => b.length - a.length)[0];
  return normalizePath(longest.map(([lng, lat]) => ({ lng, lat })));
}

function getDisplayDistanceKm(feature) {
  const distance = Number(feature.attributes.Distance);
  if (Number.isFinite(distance) && distance > 0) return distance / 1000;
  const shapeLength = Number(feature.attributes.SHAPE_Length);
  if (Number.isFinite(shapeLength) && shapeLength > 0) return shapeLength / 1000;
  return null;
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

function replaceParking(text, parking) {
  if (!parking) return text;
  const nextParking = [
    '    parking: {',
    `      name: "${escapeString(parking.name)}",`,
    `      description: "${escapeString(parking.description)}",`,
    `      coordinate: { lng: ${formatNumber(parking.coordinate.lng)}, lat: ${formatNumber(parking.coordinate.lat)} }`,
    '    }',
  ].join('\n');
  return text.replace(/    parking:\s*\{[\s\S]*?\n    \},/, `${nextParking},`);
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
    `      source: "${result.source}",`,
    `      quality: "${result.quality}",`,
    `      reviewedOn: "${REVIEWED_ON}",`,
    `      sourceIds: [${result.sourceIds.map((id) => `"${escapeString(id)}"`).join(', ')}],`,
    ...(result.sourceUrl ? [`      sourceUrl: "${result.sourceUrl}",`] : []),
    `      notes: "${escapeString(result.notes)}",`,
    '    }',
  ].join('\n');
}

function formatNumber(value) {
  return Number(value.toFixed(COORD_PRECISION)).toString();
}

function escapeString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function parkingFromStart(startFeature) {
  if (!startFeature) return null;
  const description = [
    startFeature.attributes.PathStart,
    startFeature.attributes.TypeB ? `${startFeature.attributes.TypeB} route start.` : null,
  ].filter(Boolean).join(' ');
  return {
    name: startFeature.attributes.PathStart || startFeature.attributes.Description || 'Council suggested start',
    description: description || 'Auckland Council AKL Paths suggested start.',
    coordinate: {
      lng: Number(startFeature.geometry.x.toFixed(COORD_PRECISION)),
      lat: Number(startFeature.geometry.y.toFixed(COORD_PRECISION)),
    },
  };
}

function updateApprovedTrailText(text, result) {
  let next = replaceDistance(text, result.displayDistanceKm);
  next = replaceParking(next, result.parking);
  next = replaceArray(next, 'path', formatPath(result.path));
  next = replaceOrInsertGeometry(next, formatGeometry(result.geometry));
  return next;
}

function updateRejectedTrailText(text, result) {
  return replaceOrInsertGeometry(text, formatGeometry(result.geometry));
}

async function main() {
  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const decisions = JSON.parse(fs.readFileSync(DECISIONS_FILE, 'utf8')).decisions;
  const trails = parseTrails(source);
  const reports = [];
  let nextSource = source;
  let offset = 0;

  for (const [index, trail] of trails.entries()) {
    const decision = decisions[trail.id];
    process.stdout.write(`[${index + 1}/${trails.length}] ${trail.name} `);
    if (!decision) {
      reports.push({ id: trail.id, name: trail.name, action: 'missing-decision' });
      console.log('missing-decision');
      continue;
    }

    if (decision.action === 'approved-council-candidate') {
      const feature = await fetchPathFeature(decision);
      const startFeature = await fetchSuggestedStart(decision.candidateItemId);
      const path = councilPath(feature);
      const routeDistanceKm = pathDistanceKm(path);
      const displayDistanceKm = getDisplayDistanceKm(feature) ?? routeDistanceKm;
      const parking = parkingFromStart(startFeature);
      const parkingDistance = nearestPathDistanceKm(path, parking?.coordinate);
      const sourceId = decision.candidateItemId == null
        ? `council-arcgis:objectid/${feature.attributes.OBJECTID}`
        : `council-arcgis:itemid/${decision.candidateItemId}:objectid/${feature.attributes.OBJECTID}`;
      const quality = geometryQuality(routeDistanceKm, displayDistanceKm, parkingDistance);
      const result = {
        path,
        displayDistanceKm,
        parking,
        geometry: {
          source: 'council',
          quality,
          sourceIds: [sourceId, `review-decision:${decision.action}`],
          sourceUrl: `${PATH_LAYER_URL}/query?where=${encodeURIComponent(`OBJECTID=${feature.attributes.OBJECTID}`)}`,
          notes: `${feature.attributes.Name} approved in route audit; ${routeDistanceKm.toFixed(2)} km traced line vs ${displayDistanceKm.toFixed(1)} km council distance`,
        },
      };

      reports.push({
        id: trail.id,
        name: trail.name,
        action: decision.action,
        quality,
        councilName: feature.attributes.Name,
        councilItemId: decision.candidateItemId,
        councilObjectId: feature.attributes.OBJECTID,
        displayedDistanceKm: Number(displayDistanceKm.toFixed(2)),
        tracedDistanceKm: Number(routeDistanceKm.toFixed(2)),
        parkingName: parking?.name ?? null,
        parkingDistanceKm: parkingDistance == null ? null : Number(parkingDistance.toFixed(2)),
        points: path.length,
      });

      if (WRITE) {
        const updated = updateApprovedTrailText(trail.text, result);
        const start = trail.start + offset;
        const end = trail.end + offset;
        nextSource = nextSource.slice(0, start) + updated + nextSource.slice(end);
        offset += updated.length - trail.text.length;
      }

      console.log(`${quality} ${path.length}pts`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      continue;
    }

    const result = {
      geometry: {
        source: 'manual',
        quality: 'manual-review-needed',
        sourceIds: [`review-rejected:objectid/${decision.candidateObjectId ?? 'none'}`],
        notes: `Rejected Council candidate "${decision.candidateName}" in route audit; needs another official source or manual trace`,
      },
    };

    reports.push({
      id: trail.id,
      name: trail.name,
      action: decision.action,
      quality: 'manual-review-needed',
      rejectedCandidate: decision.candidateName,
      rejectedObjectId: decision.candidateObjectId,
      rejectedItemId: decision.candidateItemId,
    });

    if (WRITE) {
      const updated = updateRejectedTrailText(trail.text, result);
      const start = trail.start + offset;
      const end = trail.end + offset;
      nextSource = nextSource.slice(0, start) + updated + nextSource.slice(end);
      offset += updated.length - trail.text.length;
    }

    console.log('manual-review-needed');
  }

  fs.writeFileSync(REPORT_FILE, `${JSON.stringify(reports, null, 2)}\n`);
  if (WRITE) fs.writeFileSync(DATA_FILE, nextSource);

  const counts = reports.reduce((acc, report) => {
    acc[report.quality ?? report.action] = (acc[report.quality ?? report.action] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`Report written to ${REPORT_FILE}`);
  console.log(counts);
  if (!WRITE) console.log('Dry run only. Re-run with --write to update src/data.ts.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
