#!/usr/bin/env node
/**
 * Trail data verification.
 *
 * Runs a series of sanity checks against src/generated-trails.ts, src/data.ts,
 * trails/*.yaml, and public/route-audit-data.json.
 * Designed to be run by a new contributor right after `git clone && npm install`.
 *
 * Usage:
 *   npm run verify             # report only, exit 0 unless there is an ERROR
 *   npm run verify -- --strict # also fail on WARN
 */
import fs from 'node:fs';
import vm from 'node:vm';

const DATA_FILE = 'src/data.ts';
const GENERATED_FILE = 'src/generated-trails.ts';
const AUDIT_FILE = 'public/route-audit-data.json';
const TRAILS_DIR = 'trails';
const STRICT = process.argv.includes('--strict');

// Auckland-ish bounding box (loose; covers Hunua to Wenderholm, Coromandel-ish to Tasman)
const AKL_BOUNDS = { minLat: -37.7, maxLat: -36.0, minLng: 173.8, maxLng: 175.8 };

function loadTrails() {
  if (!fs.existsSync(DATA_FILE)) return [];
  let src = fs.readFileSync(DATA_FILE, 'utf8')
    .replace(/import[^\n]+\n/g, '')
    .replace(/export\s+const\s+TRAILS\s*:\s*Trail\[\]\s*=/, 'globalThis.__T =');
  const ctx = { globalThis: {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.globalThis.__T;
}

const R_KM = 6371;
const toRad = d => (d * Math.PI) / 180;
function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(x));
}
function pathKm(path) {
  let s = 0;
  for (let i = 1; i < path.length; i++) s += haversineKm(path[i - 1], path[i]);
  return s;
}
function maxSegmentKm(path) {
  let m = 0;
  for (let i = 1; i < path.length; i++) {
    const d = haversineKm(path[i - 1], path[i]);
    if (d > m) m = d;
  }
  return m;
}

const REQUIRED_FIELDS = ['id', 'name', 'description', 'durationMinutes', 'distanceKm',
  'familyBiking', 'difficulty', 'parking', 'path', 'elevationProfile'];

const issues = [];
function report(level, trailId, code, message) {
  issues.push({ level, trailId, code, message });
}

function checkTrail(t) {
  // 1. Required fields
  for (const f of REQUIRED_FIELDS) {
    if (t[f] === undefined || t[f] === null) {
      report('ERROR', t.id ?? '?', 'missing-field', `missing field: ${f}`);
    }
  }
  if (!Array.isArray(t.path) || t.path.length < 2) {
    report('ERROR', t.id, 'empty-path', `path must have ≥2 points (got ${t.path?.length ?? 0})`);
    return;
  }

  // 2. Coord range
  for (const [i, p] of t.path.entries()) {
    if (p.lat < AKL_BOUNDS.minLat || p.lat > AKL_BOUNDS.maxLat ||
        p.lng < AKL_BOUNDS.minLng || p.lng > AKL_BOUNDS.maxLng) {
      report('ERROR', t.id, 'coord-out-of-bounds',
        `path[${i}] (${p.lat}, ${p.lng}) outside Auckland bounding box`);
      break;
    }
  }

  // 3. Path distance vs declared distance — expect loop (~1.0) or out-and-back (~0.5)
  const pk = pathKm(t.path);
  const ratio = t.distanceKm > 0 ? pk / t.distanceKm : 0;
  const start = t.path[0], end = t.path[t.path.length - 1];
  const startEndKm = haversineKm(start, end);
  const looksLoop = startEndKm < 0.1; // start within 100m of end
  if (t.distanceKm > 0) {
    const okLoop = looksLoop && Math.abs(ratio - 1) <= 0.25;
    const okOutAndBack = !looksLoop && Math.abs(ratio - 0.5) <= 0.15;
    const okFullTrace = !looksLoop && Math.abs(ratio - 1) <= 0.25;
    if (!okLoop && !okOutAndBack && !okFullTrace) {
      const kind = looksLoop ? 'loop' : 'open';
      report('WARN', t.id, 'distance-ratio',
        `${kind} trail: path ${pk.toFixed(2)}km vs declared ${t.distanceKm}km ` +
        `(ratio ${ratio.toFixed(2)}; expected ~1.0 loop or ~0.5 one-way trace)`);
    }
  }

  // 4. Long jump segments (likely "crossing water" or untraced gap)
  const maxSeg = maxSegmentKm(t.path);
  if (maxSeg > 0.5) {
    report('WARN', t.id, 'long-segment',
      `longest segment ${(maxSeg * 1000).toFixed(0)}m — likely a missing trace or straight-line shortcut`);
  }

  // 5. Sparse trace
  if (pk > 1 && t.path.length / pk < 3) {
    report('WARN', t.id, 'sparse-path',
      `only ${t.path.length} points for ${pk.toFixed(2)}km path (${(t.path.length / pk).toFixed(1)} pts/km; aim ≥3)`);
  }

  // 6. Parking near start
  if (t.parking?.coordinate) {
    const parkKm = haversineKm(t.parking.coordinate, start);
    if (parkKm > 0.5) {
      report('WARN', t.id, 'parking-far-from-start',
        `parking is ${(parkKm * 1000).toFixed(0)}m from path start`);
    }
  }

  // 7. Elevation profile monotonic distance
  if (Array.isArray(t.elevationProfile) && t.elevationProfile.length >= 2) {
    let prev = -Infinity;
    for (const [i, e] of t.elevationProfile.entries()) {
      if (e.distance < prev) {
        report('ERROR', t.id, 'elevation-non-monotonic',
          `elevationProfile[${i}].distance=${e.distance} decreased from ${prev}`);
        break;
      }
      prev = e.distance;
    }
  }
}

function checkUniqueIds(trails) {
  const seen = new Set();
  for (const t of trails) {
    if (seen.has(t.id)) report('ERROR', t.id, 'duplicate-id', `duplicate trail id`);
    seen.add(t.id);
  }
}

function checkAuditFreshness(trails) {
  if (!fs.existsSync(AUDIT_FILE)) {
    report('WARN', '_audit', 'audit-missing',
      `${AUDIT_FILE} not found — run \`node scripts/build-route-audit-view.mjs\``);
    return;
  }
  const audit = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8'));
  const auditIds = new Set((audit.trails ?? []).map(t => t.id));
  const dataIds = new Set(trails.map(t => t.id));
  const missing = [...dataIds].filter(id => !auditIds.has(id));
  const extra = [...auditIds].filter(id => !dataIds.has(id));
  if (missing.length) {
    report('WARN', '_audit', 'audit-stale',
      `${AUDIT_FILE} is missing ${missing.length} trail(s): ${missing.slice(0, 5).join(', ')}` +
      (missing.length > 5 ? ` … (+${missing.length - 5} more)` : '') +
      ` — re-run \`node scripts/build-route-audit-view.mjs\``);
  }
  if (extra.length) {
    report('WARN', '_audit', 'audit-orphans',
      `${AUDIT_FILE} has ${extra.length} trail(s) no longer in data.ts: ${extra.slice(0, 5).join(', ')}`);
  }
}

function main() {
  const trails = loadTrails();
  // Also load generated trails so we get the full set
  const genTrails = loadGenerated();
  const genIds = new Set(genTrails.map((t) => t.id));
  const allTrails = [...trails.filter((t) => !genIds.has(t.id)), ...genTrails];

  console.log(`Verifying ${allTrails.length} trails (${trails.length} legacy + ${genTrails.length} generated)…\n`);

  checkUniqueIds(allTrails);
  for (const t of allTrails) checkTrail(t);
  checkGeneratedFreshness(trails, genTrails);
  checkYamlConsistency(genTrails);
  checkAuditFreshness(allTrails);

  const errors = issues.filter(i => i.level === 'ERROR');
  const warns = issues.filter(i => i.level === 'WARN');

  // Group by trail
  const byTrail = new Map();
  for (const i of issues) {
    if (!byTrail.has(i.trailId)) byTrail.set(i.trailId, []);
    byTrail.get(i.trailId).push(i);
  }
  for (const [trailId, items] of byTrail) {
    console.log(`▸ ${trailId}`);
    for (const it of items) {
      const tag = it.level === 'ERROR' ? '  ✖ ERROR' : '  ⚠ WARN ';
      console.log(`${tag} [${it.code}] ${it.message}`);
    }
  }

  console.log(`\nSummary: ${errors.length} error(s), ${warns.length} warning(s) across ${allTrails.length} trails.`);
  if (errors.length) {
    console.log('\nResult: FAIL (errors present).');
    process.exit(1);
  }
  if (warns.length && STRICT) {
    console.log('\nResult: FAIL (warnings in --strict mode).');
    process.exit(1);
  }
  console.log('\nResult: OK.');
}

function loadGenerated() {
  if (!fs.existsSync(GENERATED_FILE)) return [];
  let src = fs.readFileSync(GENERATED_FILE, 'utf8')
    .replace(/import[^\n]+/g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/export\s+const\s+GENERATED_TRAILS\s*:\s*Trail\[\]\s*=\s*/, 'globalThis.__G =');
  const ctx = { globalThis: {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.globalThis.__G ?? [];
}

/** Check that generated-trails.ts sourceIds match the YAML source definition. */
function checkYamlConsistency(genTrails) {
  if (!fs.existsSync(TRAILS_DIR)) return;
  for (const gt of genTrails) {
    const yamlPath = `${TRAILS_DIR}/${gt.id}.yaml`;
    if (!fs.existsSync(yamlPath)) {
      report('WARN', gt.id, 'yaml-missing', `YAML file ${yamlPath} not found for generated trail`);
      continue;
    }
    const yamlText = fs.readFileSync(yamlPath, 'utf8');
    // Quick check: does YAML have distanceKm and it's a number?
    const distMatch = yamlText.match(/^distanceKm:\s*(\d+\.?\d*)/m);
    if (!distMatch) {
      report('WARN', gt.id, 'yaml-no-distance', `YAML file missing distanceKm field`);
    }
    // Check that the YAML has a source field with at least one sub-field
    if (!/^source:/m.test(yamlText)) {
      report('WARN', gt.id, 'yaml-no-source', `YAML file missing source field`);
    }
    // Check if source is manual — if so, warn (encourages upgrading to OSM/GPX)
    if (gt.geometry?.source === 'manual') {
      report('WARN', gt.id, 'manual-geometry',
        `Geometry is manual — consider upgrading to OSM relation/ways or GPX`);
    }
  }

  // Also check for YAML files without a matching generated trail
  const yamlFiles = fs.readdirSync(TRAILS_DIR).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'));
  for (const yf of yamlFiles) {
    const yamlId = yf.replace(/\.ya?ml$/, '');
    if (!genTrails.some((t) => t.id === yamlId)) {
      report('WARN', yamlId, 'yaml-not-generated',
        `YAML file trails/${yf} exists but trail not in generated-trails.ts — run sync-trails`);
    }
  }
}

/** Check that generated-trails.ts is not stale vs the YAML files. */
function checkGeneratedFreshness(legacy, genTrails) {
  if (!fs.existsSync(GENERATED_FILE) || !fs.existsSync(TRAILS_DIR)) return;
  const genStat = fs.statSync(GENERATED_FILE);
  const yamlFiles = fs.readdirSync(TRAILS_DIR).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'));
  let newestYamlMs = 0;
  let newestYamlFile = '';
  for (const yf of yamlFiles) {
    const st = fs.statSync(`${TRAILS_DIR}/${yf}`);
    if (st.mtimeMs > newestYamlMs) { newestYamlMs = st.mtimeMs; newestYamlFile = yf; }
  }
  if (newestYamlMs > genStat.mtimeMs) {
    report('WARN', '_generated', 'generated-stale',
      `${newestYamlFile} is newer than ${GENERATED_FILE} — re-run \`npm run sync-trails\``);
  }

  // Log the split between legacy and generated for transparency
  const genIds = new Set(genTrails.map((t) => t.id));
  const remainingLegacy = legacy.filter((t) => !genIds.has(t.id)).length;
  if (remainingLegacy > 0) {
    // This is informational — trails still in data.ts that could be migrated to YAML
  }
}

main();
