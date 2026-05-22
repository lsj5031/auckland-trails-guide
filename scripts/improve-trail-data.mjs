/**
 * Improves trail data accuracy by:
 * 1. Fetching elevation data from Open-Elevation API for each trail's path
 * 2. Generating accurate elevation profiles at regular distance intervals
 */
import https from 'https';
import fs from 'fs';

const DATA_FILE = 'src/data.ts';
const RATE_LIMIT_MS = 150;

function parseTrails(source) {
  const marker = 'export const TRAILS: Trail[] = [';
  const start = source.indexOf(marker);
  if (start === -1) throw new Error('TRAILS array not found');
  
  const body = source.substring(start + marker.length);
  const trails = [];
  let i = 0;
  
  while (i < body.length) {
    while (i < body.length && ' \n\r\t,'.includes(body[i])) i++;
    if (i >= body.length || body[i] !== '{') break;
    
    let braceDepth = 0, bracketDepth = 0, startIdx = i;
    while (i < body.length) {
      const ch = body[i];
      if (ch === '{') braceDepth++;
      else if (ch === '}') {
        braceDepth--;
        if (braceDepth === 0 && bracketDepth === 0) { i++; break; }
      }
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth--;
      else if (ch === '"') {
        i++;
        while (i < body.length && body[i] !== '"') {
          if (body[i] === '\\') i++;
          i++;
        }
      }
      i++;
    }
    if (braceDepth !== 0) break;
    
    const text = body.substring(startIdx, i);
    const idMatch = text.match(/id:\s*"([^"]+)"/);
    if (!idMatch) { i++; continue; }
    
    const nameMatch = text.match(/name:\s*"([^"]+)"/);
    
    const pathMatch = text.match(/path:\s*\[([\s\S]*?)\]\s*,/);
    const pathCoords = [];
    if (pathMatch) {
      const cr = /{\s*lng:\s*([\d.-]+),\s*lat:\s*([\d.-]+)\s*}/g;
      let m;
      while ((m = cr.exec(pathMatch[1])) !== null) {
        pathCoords.push({ lng: parseFloat(m[1]), lat: parseFloat(m[2]) });
      }
    }
    
    const elevRegex = /{\s*distance:\s*([\d.]+),\s*elevation:\s*([\d.-]+)\s*}/g;
    const elevProfile = [];
    let m;
    while ((m = elevRegex.exec(text)) !== null) {
      elevProfile.push({ distance: parseFloat(m[1]), elevation: parseFloat(m[2]) });
    }
    
    const distMatch = text.match(/distanceKm:\s*([\d.]+)/);
    
    trails.push({
      id: idMatch[1],
      name: nameMatch ? nameMatch[1] : idMatch[1],
      path: pathCoords,
      elevationProfile: elevProfile,
      distanceKm: distMatch ? parseFloat(distMatch[1]) : null,
      text,
    });
    i++;
  }
  return trails;
}

function catmullRom(a, b, c, d, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
}

function smoothPath(coords, n = 25) {
  if (coords.length < 2) return coords;
  const out = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    for (let j = 0; j < n; j++) {
      const t = j / n;
      out.push({ lng: catmullRom(p0.lng, p1.lng, p2.lng, p3.lng, t), lat: catmullRom(p0.lat, p1.lat, p2.lat, p3.lat, t) });
    }
  }
  out.push({ ...coords[coords.length - 1] });
  return out;
}

function haversineKm(a, b) {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const s = Math.sin(dLat/2)**2 + Math.cos(a.lat*Math.PI/180) * Math.cos(b.lat*Math.PI/180) * Math.sin(dLng/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function samplePath(path, intervalKm = 0.02) {
  if (path.length < 2) return [];
  const pts = [];
  for (let i = 0; i < path.length - 1; i++) {
    const d = haversineKm(path[i], path[i + 1]);
    const steps = Math.max(1, Math.round(d / intervalKm));
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      pts.push({ latitude: path[i].lat + (path[i + 1].lat - path[i].lat) * t, longitude: path[i].lng + (path[i + 1].lng - path[i].lng) * t });
    }
  }
  pts.push({ latitude: path[path.length - 1].lat, longitude: path[path.length - 1].lng });
  return pts;
}

async function fetchElevation(locations) {
  const elevations = [];
  for (let i = 0; i < locations.length; i += 100) {
    const batch = locations.slice(i, i + 100);
    const body = JSON.stringify({ locations: batch });
    await new Promise(r => setTimeout(r, RATE_LIMIT_MS));
    const data = await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: 'api.open-elevation.com',
        path: '/api/v1/lookup',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'Accept': 'application/json' }
      }, (res) => {
        let b = '';
        res.on('data', c => b += c);
        res.on('end', () => res.statusCode === 200 ? resolve(JSON.parse(b)) : reject(Error(b.substring(0, 100))));
      });
      req.write(body);
      req.end();
      req.on('error', reject);
    });
    elevations.push(...data.results.map(r => r.elevation));
  }
  return elevations;
}

function buildElevationProfile(pts, elevations, totalKm) {
  if (pts.length !== elevations.length) return [];
  const dists = [0];
  for (let i = 1; i < pts.length; i++) {
    dists.push(dists[i - 1] + haversineKm(
      { lat: pts[i - 1].latitude, lng: pts[i - 1].longitude },
      { lat: pts[i].latitude, lng: pts[i].longitude }
    ));
  }

  const computedTotal = dists[dists.length - 1];
  const target = totalKm || computedTotal;
  const valid = elevations.filter(e => e != null && !isNaN(e));
  if (valid.length === 0) return [];

  // Determine sampling interval: aim for ~6-10 points per profile
  const numSamples = Math.max(5, Math.min(12, Math.ceil(target / 0.5)));
  const intervalKm = target / (numSamples - 1);

  const profile = [];
  for (let n = 0; n < numSamples; n++) {
    const d = n * intervalKm;
    // Find closest point along actual path
    let bestIdx = 0, bestDist = Infinity;
    for (let i = 0; i < dists.length; i++) {
      const dd = Math.abs(dists[i] - d);
      if (dd < bestDist) { bestDist = dd; bestIdx = i; }
    }
    // Use proportional distance between target km points
    const dist = Math.round((n / (numSamples - 1)) * target * 10) / 10;
    profile.push({ distance: dist, elevation: Math.round(elevations[bestIdx]) });
  }
  // Force last point elevation from actual path end
  profile[profile.length - 1].elevation = Math.round(elevations[elevations.length - 1]);
  return profile;
}

function findReplacementBounds(text, startLabel) {
  const idx = text.indexOf(startLabel);
  if (idx === -1) return null;
  // startLabel includes the opening [ so depth starts at 1
  let i = idx + startLabel.length;
  let depth = 1;
  while (i < text.length) {
    if (text[i] === '[') depth++;
    else if (text[i] === ']') { depth--; if (depth === 0) { i++; break; } }
    i++;
  }
  return { start: idx, end: i, oldStr: text.substring(idx, i) };
}

async function main() {
  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const trails = parseTrails(source);
  console.log(`Parsed ${trails.length} trails`);
  
  if (trails.length === 0) process.exit(1);
  
  let updatedSource = source;
  let changes = 0;
  
  for (let i = 0; i < trails.length; i++) {
    const t = trails[i];
    process.stdout.write(`[${i+1}/${trails.length}] ${t.name}: ${t.path.length}pts `);
    
    if (t.path.length < 2) { console.log('SKIP (no path)'); continue; }
    
    const dense = smoothPath(t.path, 25);
    const samples = samplePath(dense.map(p => ({ lat: p.lat, lng: p.lng })));
    
    try {
      const elevs = await fetchElevation(samples);
      const min = Math.round(Math.min(...elevs)), max = Math.round(Math.max(...elevs));
      const zeros = elevs.filter(e => e === 0).length;
      const zeroPct = Math.round(zeros / elevs.length * 100);
      process.stdout.write(`${min}-${max}m `);

      // Validate: if >60% are 0, the API has no data for this area — keep original
      if (zeroPct > 60) {
        console.log(`⚠ all ${zeroPct}% zero — keeping original`);
        continue;
      }

      const profile = buildElevationProfile(samples, elevs, t.distanceKm || undefined);
      process.stdout.write(`→ ${profile.length}pts`);
      
      if (profile.length > 0) {
        const bounds = findReplacementBounds(t.text, 'elevationProfile: [');
        if (!bounds) { console.log(' (no EP)'); continue; }
        
        const newEP = `${'elevationProfile: [\n'}${profile.map(e => `      { distance: ${e.distance}, elevation: ${e.elevation}}`).join(',\n')}\n      ]`;
        
        const idx = updatedSource.indexOf(t.text);
        if (idx >= 0) {
          const full = updatedSource;
          const start = idx + bounds.start;
          const end = idx + bounds.end;
          updatedSource = full.substring(0, start) + newEP + full.substring(end);
          changes++;
        }
      }
      console.log('');
    } catch (err) {
      console.log(`ERR: ${err.message}`);
    }
  }
  
  if (changes > 0) {
    fs.cpSync(DATA_FILE, DATA_FILE + '.bak3', { force: true });
    fs.writeFileSync(DATA_FILE, updatedSource, 'utf8');
    console.log(`\n✅ Updated ${changes} trails. Backup: .bak3`);
  } else {
    console.log('\nNo changes made');
  }
}

main().catch(console.error);
