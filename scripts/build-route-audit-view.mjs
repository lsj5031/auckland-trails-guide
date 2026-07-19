import fs from 'node:fs';
import https from 'node:https';
import vm from 'node:vm';

const DATA_FILE = 'src/generated-trails.ts';
const OUTPUT_FILE = 'public/route-audit-data.json';
const PATH_LAYER_URL = 'https://mapspublic.aklc.govt.nz/arcgis/rest/services/Applications/AucklandPaths/MapServer/9';
const MAX_CANDIDATES = 5;

const STOP_WORDS = new Set([
  'and',
  'the',
  'walk',
  'walkway',
  'path',
  'track',
  'trail',
  'loop',
  'coastal',
  'summit',
  'regional',
  'park',
  'point',
  'shared',
]);

function loadTrails() {
  let source = fs.readFileSync(DATA_FILE, 'utf8');
  // Strip import lines and TypeScript comments
  source = source
    .replace(/import[^\n]+\n/g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace('export const GENERATED_TRAILS: Trail[] =', 'globalThis.TRAILS =');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return sandbox.TRAILS ?? [];
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: {
        'User-Agent': 'auckland-trails-guide route audit view',
        Accept: 'application/json',
      },
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode === 200) resolve(JSON.parse(body));
        else reject(new Error(`ArcGIS ${res.statusCode}: ${body.slice(0, 200)}`));
      });
    }).on('error', reject);
  });
}

function tokens(value) {
  return new Set(
    (value ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3 && !STOP_WORDS.has(token)),
  );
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
  if (path.length === 0) return null;
  return Math.min(...path.map((candidate) => haversineKm(candidate, point)));
}

function normalizePath(path) {
  return path.map((point) => ({
    lng: Number(point.lng.toFixed(6)),
    lat: Number(point.lat.toFixed(6)),
  }));
}

function featurePath(feature) {
  const paths = feature.geometry?.paths ?? [];
  const longest = paths
    .filter((path) => path.length >= 2)
    .sort((a, b) => b.length - a.length)[0];
  return longest ? normalizePath(longest.map(([lng, lat]) => ({ lng, lat }))) : [];
}

function scoreCandidate(trail, feature) {
  const trailTokens = tokens(trail.name);
  const candidateTokens = tokens(`${feature.attributes.Name ?? ''} ${feature.attributes.PathStart ?? ''}`);
  const overlap = [...trailTokens].filter((token) => candidateTokens.has(token)).length;
  const path = featurePath(feature);
  const candidateDistanceKm = displayDistanceKm(feature);
  const distancePenalty = candidateDistanceKm
    ? Math.abs(candidateDistanceKm - trail.distanceKm) / Math.max(trail.distanceKm, 0.1)
    : 0.5;
  const parkingDistanceKm = nearestPathDistanceKm(path, trail.parking.coordinate) ?? 999;
  const sourceBonus = trail.geometry?.sourceIds?.some((sourceId) => {
    const itemId = feature.attributes.ItemID;
    const objectId = feature.attributes.OBJECTID;
    return sourceId.includes(`itemid/${itemId}`) || sourceId.includes(`objectid/${objectId}`);
  }) ? 25 : 0;

  return {
    score: sourceBonus + overlap * 10 - distancePenalty * 6 - Math.min(parkingDistanceKm, 5),
    overlap,
    distancePenalty,
    parkingDistanceKm,
  };
}

function displayDistanceKm(feature) {
  const distance = Number(feature.attributes.Distance);
  if (Number.isFinite(distance) && distance > 0) return distance / 1000;
  const shapeLength = Number(feature.attributes.SHAPE_Length);
  if (Number.isFinite(shapeLength) && shapeLength > 0) return shapeLength / 1000;
  return null;
}

async function main() {
  const trails = loadTrails();
  const url = `${PATH_LAYER_URL}/query?f=json&where=Visible%3D%27Yes%27&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=1000`;
  const result = await requestJson(url);
  const features = (result.features ?? []).filter((feature) => featurePath(feature).length >= 2);

  const audit = trails.map((trail) => {
    const candidates = features
      .map((feature) => {
        const path = featurePath(feature);
        const scored = scoreCandidate(trail, feature);
        const tracedDistanceKm = pathDistanceKm(path);
        const councilDistanceKm = displayDistanceKm(feature);
        return {
          objectId: feature.attributes.OBJECTID,
          itemId: feature.attributes.ItemID ?? null,
          name: feature.attributes.Name ?? 'Unnamed council route',
          pathStart: feature.attributes.PathStart ?? '',
          type: [feature.attributes.TypeA, feature.attributes.TypeB].filter(Boolean).join(' / '),
          councilDistanceKm,
          tracedDistanceKm: Number(tracedDistanceKm.toFixed(2)),
          distanceRatio: councilDistanceKm ? Number((tracedDistanceKm / councilDistanceKm).toFixed(2)) : null,
          parkingDistanceKm: Number(scored.parkingDistanceKm.toFixed(2)),
          score: Number(scored.score.toFixed(2)),
          path,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_CANDIDATES);

    return {
      id: trail.id,
      name: trail.name,
      distanceKm: trail.distanceKm,
      parking: trail.parking,
      status: trail.geometry?.quality ?? 'manual-review-needed',
      source: trail.geometry?.source ?? 'manual',
      sourceIds: trail.geometry?.sourceIds ?? [],
      notes: trail.geometry?.notes ?? '',
      appDistanceKm: Number(pathDistanceKm(trail.path).toFixed(2)),
      appPath: normalizePath(trail.path),
      candidates,
    };
  });

  fs.mkdirSync('public', { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify({
    generatedOn: new Date().toISOString(),
    source: PATH_LAYER_URL,
    trails: audit,
  }, null, 2)}\n`);
  console.log(`Wrote ${OUTPUT_FILE} with ${audit.length} trails and ${features.length} council features`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
