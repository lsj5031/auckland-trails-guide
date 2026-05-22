import fs from 'node:fs';
import https from 'node:https';

const DATA_FILE = 'src/data.ts';
const REPORT_FILE = 'scripts/council-field-sync-report.json';
const WRITE = process.argv.includes('--write');
const PATH_LAYER_URL = 'https://mapspublic.aklc.govt.nz/arcgis/rest/services/Applications/AucklandPaths/MapServer/9';
const START_LAYER_URL = 'https://mapspublic.aklc.govt.nz/arcgis/rest/services/Applications/AucklandPaths/MapServer/1';
const COORD_PRECISION = 6;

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

    const blockStart = i;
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

    const text = source.slice(blockStart, i);
    const id = text.match(/id:\s*"([^"]+)"/)?.[1];
    if (id) {
      trails.push({
        id,
        name: text.match(/name:\s*"([^"]+)"/)?.[1] ?? id,
        text,
        start: blockStart,
        end: i,
        elevationProfile: parseElevationProfile(text),
        sourceId: text.match(/council-arcgis:(?:itemid\/(\d+):)?objectid\/(\d+)/),
      });
    }
  }
  return trails;
}

function parseElevationProfile(text) {
  const match = text.match(/elevationProfile:\s*\[([\s\S]*?)\]\s*\n\s*\}/);
  if (!match) return [];
  return [...match[1].matchAll(/\{\s*distance:\s*([\d.]+),\s*elevation:\s*([\d.]+)\s*\}/g)]
    .map((point) => ({ distance: Number(point[1]), elevation: Number(point[2]) }));
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: {
        'User-Agent': 'auckland-trails-guide council field sync',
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

async function fetchPathFeature(objectId) {
  const where = `OBJECTID=${objectId}`;
  const url = `${PATH_LAYER_URL}/query?f=json&where=${encodeURIComponent(where)}&outFields=*&returnGeometry=false&outSR=4326&resultRecordCount=1`;
  const result = await requestJson(url);
  const feature = result.features?.[0];
  if (!feature) throw new Error(`No path feature found for ${where}`);
  return feature;
}

async function fetchStartFeature(itemId) {
  if (!itemId) return null;
  const where = `ItemID=${itemId} AND Milestone='Start'`;
  const url = `${START_LAYER_URL}/query?f=json&where=${encodeURIComponent(where)}&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=20`;
  const result = await requestJson(url);
  return (result.features ?? [])
    .filter((feature) => feature.geometry?.x != null && feature.geometry?.y != null)
    .sort((a, b) => Number(b.attributes.Visible === 'Yes') - Number(a.attributes.Visible === 'Yes'))[0] ?? null;
}

function replaceScalar(text, key, value) {
  return text.replace(new RegExp(`${key}:\\s*[^,]+,`), `${key}: ${value},`);
}

function replaceString(text, key, value) {
  return text.replace(new RegExp(`${key}:\\s*"[^"]*",`), `${key}: "${escapeString(value)}",`);
}

function replaceParking(text, parking) {
  if (!parking) return text;
  const block = [
    '    parking: {',
    `      name: "${escapeString(parking.name)}",`,
    `      description: "${escapeString(parking.description)}",`,
    `      coordinate: { lng: ${formatNumber(parking.coordinate.lng)}, lat: ${formatNumber(parking.coordinate.lat)} }`,
    '    }',
  ].join('\n');
  return text.replace(/    parking:\s*\{[\s\S]*?\n    \},/, `${block},`);
}

function replaceElevationProfile(text, profile) {
  const block = profile
    .map((point) => `      { distance: ${formatNumber(point.distance)}, elevation: ${formatNumber(point.elevation)} },`)
    .join('\n');
  return text.replace(/elevationProfile:\s*\[[\s\S]*?\]\s*\n\s*\}/, `elevationProfile: [\n${block}\n    ]\n  }`);
}

function rescaleElevationProfile(profile, distanceKm) {
  if (profile.length === 0) return profile;
  const maxDistance = profile[profile.length - 1].distance || 1;
  return profile.map((point, index) => ({
    distance: index === profile.length - 1 ? distanceKm : point.distance / maxDistance * distanceKm,
    elevation: point.elevation,
  }));
}

function parkingFromStart(feature) {
  if (!feature) return null;
  return {
    name: feature.attributes.PathStart || feature.attributes.Description || 'Council suggested start',
    description: `Auckland Council suggested start for ${feature.attributes.Description || 'this path'}.`,
    coordinate: {
      lng: feature.geometry.x,
      lat: feature.geometry.y,
    },
  };
}

function councilDistanceKm(feature) {
  const distance = Number(feature.attributes.Distance);
  return Number.isFinite(distance) && distance > 0 ? distance / 1000 : null;
}

function tracedDistanceKmFromShape(feature) {
  const shapeLength = Number(feature.attributes.SHAPE_Length);
  return Number.isFinite(shapeLength) && shapeLength > 0 ? shapeLength / 1000 : null;
}

function councilDurationMinutes(feature) {
  const walking = Number(feature.attributes.WalkingTime);
  return Number.isFinite(walking) && walking > 0 ? walking : null;
}

function councilFamilyBiking(feature) {
  const cycleTime = Number(feature.attributes.CycleTime);
  return Number.isFinite(cycleTime) && cycleTime > 0;
}

function councilDescription(feature, startFeature) {
  const parts = [
    `${feature.attributes.Name} is an Auckland Council AKL Paths ${String(feature.attributes.TypeB ?? 'route').toLowerCase()}.`,
    feature.attributes.PathStart ? `Suggested start: ${feature.attributes.PathStart}.` : null,
    feature.attributes.WalkingTime ? `Walking time is about ${feature.attributes.WalkingTime} minutes.` : null,
    feature.attributes.CycleTime ? `Cycling time is about ${feature.attributes.CycleTime} minutes.` : null,
    feature.attributes.TypeA ? `Path type: ${feature.attributes.TypeA}.` : null,
    startFeature?.attributes?.Description ? `Council start marker: ${startFeature.attributes.Description}.` : null,
  ];
  return parts.filter(Boolean).join(' ');
}

function formatNumber(value) {
  return Number(value.toFixed(COORD_PRECISION)).toString();
}

function escapeString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

async function main() {
  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const trails = parseTrails(source);
  const reports = [];
  let nextSource = source;
  let offset = 0;

  for (const [index, trail] of trails.entries()) {
    process.stdout.write(`[${index + 1}/${trails.length}] ${trail.name} `);
    const itemId = trail.sourceId?.[1] ? Number(trail.sourceId[1]) : null;
    const objectId = trail.sourceId?.[2] ? Number(trail.sourceId[2]) : null;
    if (!objectId) {
      reports.push({ id: trail.id, name: trail.name, skipped: 'no-council-objectid' });
      console.log('skipped');
      continue;
    }

    const pathFeature = await fetchPathFeature(objectId);
    const startFeature = await fetchStartFeature(itemId);
    const distanceKm = councilDistanceKm(pathFeature) ?? tracedDistanceKmFromShape(pathFeature);
    const durationMinutes = councilDurationMinutes(pathFeature);
    const familyBiking = councilFamilyBiking(pathFeature);
    const parking = parkingFromStart(startFeature);
    const description = councilDescription(pathFeature, startFeature);
    const elevationProfile = distanceKm == null
      ? trail.elevationProfile
      : rescaleElevationProfile(trail.elevationProfile, distanceKm);

    let updated = trail.text;
    updated = replaceString(updated, 'name', pathFeature.attributes.Name);
    updated = replaceString(updated, 'description', description);
    if (distanceKm != null) updated = replaceScalar(updated, 'distanceKm', formatNumber(distanceKm));
    if (durationMinutes != null) updated = replaceScalar(updated, 'durationMinutes', durationMinutes.toString());
    updated = replaceScalar(updated, 'familyBiking', familyBiking ? 'true' : 'false');
    updated = replaceParking(updated, parking);
    updated = replaceElevationProfile(updated, elevationProfile);

    reports.push({
      id: trail.id,
      name: trail.name,
      councilName: pathFeature.attributes.Name,
      oldName: trail.name,
      itemId,
      objectId,
      distanceKm,
      durationMinutes,
      familyBiking,
      parking: parking?.name ?? null,
      elevationEndKm: elevationProfile.at(-1)?.distance ?? null,
    });

    if (WRITE) {
      const start = trail.start + offset;
      const end = trail.end + offset;
      nextSource = nextSource.slice(0, start) + updated + nextSource.slice(end);
      offset += updated.length - trail.text.length;
    }

    console.log(`${distanceKm ?? 'n/a'}km ${durationMinutes ?? 'n/a'}min bike=${familyBiking}`);
    await new Promise((resolve) => setTimeout(resolve, 80));
  }

  fs.writeFileSync(REPORT_FILE, `${JSON.stringify(reports, null, 2)}\n`);
  if (WRITE) fs.writeFileSync(DATA_FILE, nextSource);
  console.log(`Report written to ${REPORT_FILE}`);
  if (!WRITE) console.log('Dry run only. Re-run with --write to update src/data.ts.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
