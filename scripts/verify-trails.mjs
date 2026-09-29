#!/usr/bin/env node
/**
 * Trail data verification.
 *
 * Runs a series of sanity checks against public/trails/<id>.json,
 * trails/*.yaml, and public/route-audit-data.json.
 * Designed to be run by a new contributor right after `git clone && npm install`.
 *
 * Usage:
 *   npm run verify             # report only, exit 0 unless there is an ERROR
 *   npm run verify -- --strict # also fail on WARN
 */
import fs from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { parseTrailYaml } from './lib/schema.mjs';
import { fidelityMetrics } from './lib/fidelity.mjs';
import { elevationInputHash, AUDIT_SCHEMA_VERSION } from './lib/audit-meta.mjs';
import { APPROVED_3D_ROUTES } from './lib/terrain3d-approvals.mjs';

const GENERATED_DIR = 'public/trails';
const AUDIT_FILE = 'public/route-audit-data.json';
const CROSSCHECK_FILE = 'public/elevation-crosscheck.json';
const TRAILS_DIR = 'trails';
const STRICT = process.argv.includes('--strict');

// Auckland-ish bounding box (loose; covers Hunua to Wenderholm, Coromandel-ish to Tasman)
const AKL_BOUNDS = { minLat: -37.7, maxLat: -36.0, minLng: 173.8, maxLng: 175.8 };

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

/**
 * Shore-side trailheads: a wharf, beach, ferry terminal or estuary sits at sea
 * level, so a route starting well above this limit means the marker is not on
 * the landmark it names. 25m clears every legitimate coastal trailhead in the
 * corpus (highest: a harbour-side park at 18m) while a marker parked inland at
 * 100m+ fails loudly.
 */
const COASTAL_LANDMARK = /(wharf|beach|pier|ferry|harbou?r|coast|estuary|inlet|lagoon)/i;
const COASTAL_TRAILHEAD_LIMIT_M = 25;

/** Heights a description asserts the route reaches, e.g. "260m summit crater". */
const HEIGHT_CLAIM = /\b(\d{2,4})\s*(?:m|metres|meters|metre|meter)\b/gi;
/** How far below a claimed height the profile may sit before the copy is a
 *  promise the route does not keep. Coarse DEMs under-read steep summits by
 *  tens of metres (20m contour interpolation), so this is not a tight tolerance
 *  — it exists to catch a copy that describes terrain the route never climbs. */
const HEIGHT_CLAIM_TOLERANCE_M = 50;

const issues = [];
function report(level, trailId, code, message) {
  issues.push({ level, trailId, code, message });
}

function checkTrail(t) {
  // Approval lives in lib/terrain3d-approvals.mjs; the generated stamp must
  // agree with it in both directions.
  const approved3d = APPROVED_3D_ROUTES.includes(t.id);
  if (!!t.terrain3d?.eligible !== approved3d) {
    report('ERROR', t.id, 'terrain-approval', approved3d
      ? 'approved for 3D but terrain3d.eligible is false — re-run `npm run sync-trails -- --offline`'
      : 'claims 3D approval but is not in scripts/lib/terrain3d-approvals.mjs (approval needs reviewed terrain evidence)');
  }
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

  // 3. Journey accounting: the represented journey distance (chart span) must
  //    agree with the declared distance, and the journey type must be
  //    consistent with the geometry. Ratios no longer guess the journey type —
  //    they only flag disagreement for review.
  const pk = pathKm(t.path);
  const start = t.path[0], end = t.path[t.path.length - 1];
  const startEndKm = haversineKm(start, end);
  const journeyType = t.journey?.type ?? 'unknown';
  const chartKm = t.journey?.journeyKm ?? t.distanceKm;
  if (t.distanceKm > 0) {
    const rel = Math.abs(chartKm - t.distanceKm) / t.distanceKm;
    if (rel > 0.25) {
      report('WARN', t.id, 'distance-ratio',
        `journey ${chartKm.toFixed(2)}km (${journeyType}) vs declared ${t.distanceKm}km — ` +
        `review the YAML distanceKm/journeyType`);
    }
    if (journeyType === 'loop' && startEndKm >= 0.1) {
      report('WARN', t.id, 'journey-type',
        `declared loop but path ends ${(startEndKm * 1000).toFixed(0)}m from its start`);
    }
    if (journeyType === 'out-and-back' && startEndKm < 0.1 && pk > 0.5) {
      report('WARN', t.id, 'journey-type',
        `declared out-and-back but the trace already returns to its start — the profile must not be doubled`);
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

  // 6b. A trailhead that names a shore-side landmark should sit near sea level.
  //     A "Wharf"/"Beach"/"Ferry" marker with the route starting tens of metres
  //     up means the parking coordinate landed on the wrong feature — which
  //     silently re-anchors a route built by chaining away from that point.
  const startElevation = t.elevationProfile?.[0]?.elevation;
  if (COASTAL_LANDMARK.test(t.parking?.name ?? '') &&
      typeof startElevation === 'number' && startElevation > COASTAL_TRAILHEAD_LIMIT_M) {
    report('WARN', t.id, 'coastal-trailhead-high',
      `trailhead "${t.parking.name}" names a coastal landmark but the route starts at ` +
      `${startElevation}m — check the parking coordinate`);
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

  // 8. Elevation profile must not be silently flat — the classic failure mode is
  //    a missing elevation API writing 0m everywhere and shipping anyway.
  if (Array.isArray(t.elevationProfile) && t.elevationProfile.length >= 2) {
    const allZero = t.elevationProfile.every((e) => e.elevation === 0);
    if (allZero && t.distanceKm > 0.5) {
      report('ERROR', t.id, 'elevation-all-zero',
        `elevation profile is all zeros for a ${t.distanceKm}km trail — re-run sync-trails with elevation enabled`);
    }
  }

  // 8b. Profile span should represent the journey distance (C2): for
  //     out-and-backs the chart must reach ~2× geometry; otherwise ~1×.
  if (Array.isArray(t.elevationProfile) && t.elevationProfile.length >= 2 && t.distanceKm > 0) {
    const spanKm = t.elevationProfile[t.elevationProfile.length - 1].distance;
    const rel = Math.abs(spanKm - t.distanceKm) / t.distanceKm;
    if (rel > 0.15) {
      report('WARN', t.id, 'profile-span',
        `profile chart ends at ${spanKm.toFixed(2)}km but journey distance is ${t.distanceKm}km — regenerate the profile`);
    }
  }

  // 8c. A profile with no shape carries no terrain signal. Two shapes read the
  //     same to a reader: every sample identical, or nearly every sample pinned
  //     to one number along a trail long enough to have relief. Both mean the
  //     elevation source returned a flat line rather than terrain — check the
  //     cross-check evidence that the ground really is level, or refresh the
  //     source. Short trails are exempt: a 0.6km flat reserve is genuinely flat.
  if (Array.isArray(t.elevationProfile) && t.elevationProfile.length >= 2) {
    const el = t.elevationProfile.map((e) => e.elevation);
    const counts = new Map();
    for (const v of el) counts.set(v, (counts.get(v) ?? 0) + 1);
    const [pinnedValue, pinnedCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const constant = Math.max(...el) - Math.min(...el) === 0;
    if (constant && t.distanceKm > 1) {
      report('WARN', t.id, 'flat-profile',
        `all ${el.length} profile samples read ${pinnedValue}m across ${t.distanceKm}km — ` +
        `no relief signal; confirm the ground is level or refresh the elevation source`);
    } else if (pinnedCount / el.length >= 0.8 && t.distanceKm > 2) {
      report('WARN', t.id, 'flat-profile',
        `${pinnedCount} of ${el.length} profile samples sit at ${pinnedValue}m across ` +
        `${t.distanceKm}km — the profile is quantised rather than terrain-shaped; ` +
        `refresh the elevation source`);
    }
  }

  // 9. Duration should agree with the walking time stated in the description
  //    (council-sourced trails embed "Walking time is about N minutes").
  const walkMatch = (t.description ?? '').match(/[Ww]alking time is about (\d+)\s*minutes?/);
  if (walkMatch) {
    const described = parseInt(walkMatch[1], 10);
    if (Math.abs(described - t.durationMinutes) > 10) {
      report('WARN', t.id, 'duration-mismatch',
        `description says ~${described} min but durationMinutes=${t.durationMinutes}`);
    }
  }

  // 9b. A height the copy names must be a height the route reaches: a description
  //     promising a 260m summit over a profile that tops out far below is selling
  //     terrain the walk never climbs.
  const profile = Array.isArray(t.elevationProfile) ? t.elevationProfile : [];
  if (profile.length > 0) {
    const claims = [...(t.description ?? '').matchAll(HEIGHT_CLAIM)].map((m) => Number(m[1]));
    if (claims.length > 0) {
      const claim = Math.max(...claims);
      const reached = Math.max(...profile.map((e) => e.elevation));
      if (claim > reached + HEIGHT_CLAIM_TOLERANCE_M) {
        report('WARN', t.id, 'description-height',
          `description claims ${claim}m but the route only reaches ${reached}m — ` +
          `correct the copy or the route`);
      }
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

function loadAuditData() {
  if (!fs.existsSync(AUDIT_FILE)) return null;
  return JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8'));
}

function checkAuditFreshness(trails, audit) {
  if (!audit) {
    report('WARN', '_audit', 'audit-missing',
      `${AUDIT_FILE} not found — run \`node scripts/build-route-audit-view.mjs\``);
    return;
  }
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
      `${AUDIT_FILE} has ${extra.length} trail(s) no longer in public/trails/: ${extra.slice(0, 5).join(', ')}`);
  }
}

// Fidelity thresholds against the council route, in metres. Cleanly synced
// trails sit at ~0m (sub-metre mean, ≤3m Hausdorff); hand-traces that drifted
// from the council line land well above these limits.
const FIDELITY_MEAN_LIMIT_M = 30;
const FIDELITY_HAUSDORFF_LIMIT_M = 100;

/** Extract the council OBJECTID a trail claims to match, if any. */
function councilObjectId(trail) {
  const ids = trail.geometry?.sourceIds ?? [];
  const inIds = ids.map((s) => s.match(/objectid\/(\d+)/i)).find(Boolean);
  if (inIds) return Number(inIds[1]);
  const inUrl = (trail.geometry?.sourceUrl ?? '').match(/OBJECTID%3D(\d+)/i);
  return inUrl ? Number(inUrl[1]) : null;
}

/**
 * Compare each council-sourced trail's committed path against the council
 * geometry snapshot in route-audit-data.json (Hausdorff + mean nearest-point
 * distance). Deterministic and offline: the snapshot is the council ArcGIS
 * layer as committed by build-route-audit-view.mjs.
 */
function checkCouncilFidelity(trails, audit) {
  if (!audit) return; // audit-missing is already reported by checkAuditFreshness
  const auditById = new Map((audit.trails ?? []).map((a) => [a.id, a]));
  let scored = 0;
  let flagged = 0;

  for (const trail of trails) {
    const objectId = councilObjectId(trail);
    if (objectId === null) continue;
    const entry = auditById.get(trail.id);
    const candidate = entry?.candidates?.find((c) => c.objectId === objectId);
    if (!candidate || !Array.isArray(candidate.path) || candidate.path.length < 2) continue;

    const metrics = fidelityMetrics(trail.path, candidate.path);
    if (!metrics.valid) {
      scored++;
      report('WARN', trail.id, 'council-fidelity',
        `could not compare against council route (OBJECTID ${objectId}): ${metrics.reason}`);
      continue;
    }
    scored++;

    if (metrics.meanNearestMeters > FIDELITY_MEAN_LIMIT_M ||
        metrics.hausdorffMeters > FIDELITY_HAUSDORFF_LIMIT_M) {
      flagged++;
      report('WARN', trail.id, 'council-fidelity',
        `committed geometry deviates from council route (OBJECTID ${objectId}): ` +
        `mean ${metrics.meanNearestMeters.toFixed(0)}m, p95 ${metrics.p95NearestMeters.toFixed(0)}m, ` +
        `max ${metrics.maxNearestMeters.toFixed(0)}m, ` +
        `coverage ${metrics.coverageMeters.toFixed(0)}m, ` +
        `Hausdorff ${metrics.hausdorffMeters.toFixed(0)}m ` +
        `(sampled at ${metrics.sampleSpacingM}m; ` +
        `limits: mean>${FIDELITY_MEAN_LIMIT_M}m or Hausdorff>${FIDELITY_HAUSDORFF_LIMIT_M}m)`);
    }
  }

  if (scored > 0) {
    console.log(`Council fidelity: scored ${scored} trail(s); ${flagged} exceed threshold(s).`);
  }
}

// Elevation cross-check thresholds (metres). The committed LINZ nzdem8m
// profiles agree with the independent SRTM 30m DEM to within ~15m on most
// trails; above these limits a profile is likely wrong (bad samples,
// cliff/coast artifacts, or a stale profile that no longer matches the path).
const ELEV_XCHECK_MEAN_LIMIT_M = 25;
const ELEV_XCHECK_MAX_LIMIT_M = 50;
const ELEV_XCHECK_MIN_SAMPLES = 8;

function loadCrosscheckData() {
  if (!fs.existsSync(CROSSCHECK_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(CROSSCHECK_FILE, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Flag committed elevation profiles that disagree with the independent SRTM
 * 30m reference DEM, using the report written by crosscheck-elevation.mjs.
 * Deterministic and offline. The report is hash-bound: if the report's schema
 * version is unknown or a trail's recorded input hash no longer matches the
 * committed trail JSON, the trail's result is stale evidence — treated as
 * missing (a warning to regenerate), never as a pass.
 */
function checkElevationCrosscheck(trails, crosscheck) {
  if (!crosscheck || !Array.isArray(crosscheck.trails)) {
    report('WARN', '_crosscheck', 'elevation-crosscheck-missing',
      `${CROSSCHECK_FILE} not found — run \`node scripts/crosscheck-elevation.mjs\``);
    return;
  }
  if (crosscheck.schemaVersion !== AUDIT_SCHEMA_VERSION) {
    report('WARN', '_crosscheck', 'elevation-crosscheck-stale-schema',
      `${CROSSCHECK_FILE} has schemaVersion ${crosscheck.schemaVersion ?? 'none'} ` +
      `(expected ${AUDIT_SCHEMA_VERSION}) — re-run \`node scripts/crosscheck-elevation.mjs\``);
    return;
  }
  const byId = new Map(crosscheck.trails.map((r) => [r.id, r]));
  let flagged = 0;
  let passed = 0;

  for (const trail of trails) {
    const result = byId.get(trail.id);
    if (!result) {
      report('WARN', trail.id, 'elevation-crosscheck-stale',
        `trail missing from ${CROSSCHECK_FILE} — re-run \`node scripts/crosscheck-elevation.mjs\``);
      continue;
    }
    // Hash binding: the report judged a specific geometry+profile; if the
    // committed inputs changed since, this result is evidence of nothing.
    if (result.inputHash !== elevationInputHash(trail)) {
      report('WARN', trail.id, 'elevation-crosscheck-stale',
        `crosscheck evidence predates the current geometry/profile (inputHash mismatch) — re-run \`node scripts/crosscheck-elevation.mjs\``);
      continue;
    }
    if (result.classification === 'unassessed' || (result.comparedSamples ?? 0) < ELEV_XCHECK_MIN_SAMPLES) {
      // Sparse coverage (e.g. a coastal path mostly outside the DEM) can't be
      // judged. Visible as unassessed, never an implicit pass.
      report('WARN', trail.id, 'elevation-crosscheck-unassessed',
        `only ${result.comparedSamples ?? 0} comparable sample(s) against the reference DEM — coverage insufficient to assess`);
      continue;
    }
    if (result.classification === 'flagged') {
      const mean = result.meanAbsDiffM ?? 0;
      const max = result.maxAbsDiffM ?? 0;
      const worst = result.worst;
      if (max > 150 || mean > 100) {
        report('ERROR', trail.id, 'elevation-crosscheck',
          `elevation profile disagrees badly with SRTM 30m reference DEM: mean ${mean}m, max ${max}m`);
      } else {
        flagged++;
        const at = worst ? ` (worst ${worst.absDiffM}m at ${worst.lat}, ${worst.lng})` : '';
        report('WARN', trail.id, 'elevation-crosscheck',
          `elevation profile disagrees with SRTM 30m reference DEM: mean ${mean}m, max ${max}m${at}`);
      }
      continue;
    }
    passed++;
  }

  const unassessedCount = crosscheck.trails.filter((r) => r.classification === 'unassessed').length;
  console.log(
    `Elevation cross-check: ${crosscheck.trails.length} trail(s) compared; ` +
    `${passed} passed, ${flagged} flagged, ${unassessedCount} unassessed.`
  );
}

/** Map trailId → knownIssues entries (full objects, for hash/expiry scoping),
 *  read from trails/*.yaml. */
function loadKnownIssues(trails) {
  const map = new Map();
  if (!fs.existsSync(TRAILS_DIR)) return map;
  for (const t of trails) {
    const yamlPath = `${TRAILS_DIR}/${t.id}.yaml`;
    if (!fs.existsSync(yamlPath)) continue;
    try {
      const doc = parseYaml(fs.readFileSync(yamlPath, 'utf8'));
      const entries = (doc?.knownIssues ?? []).filter((issue) => issue?.code);
      if (entries.length) map.set(t.id, entries);
    } catch { /* invalid YAML surfaces via other checks */ }
  }
  return map;
}

/** An acknowledgement only counts when its evidence is current: matching
 *  evidenceHash (when declared) and not past its expiresOn review date. */
function acknowledgementIsCurrent(entry, currentHash) {
  if (entry.evidenceHash && entry.evidenceHash !== currentHash) return false;
  if (entry.expiresOn) {
    const today = new Date().toISOString().slice(0, 10);
    if (today > entry.expiresOn) return false;
  }
  return true;
}

async function main() {
  const allTrails = await loadGenerated();

  console.log(`Verifying ${allTrails.length} trails…\n`);

  checkUniqueIds(allTrails);
  for (const t of allTrails) checkTrail(t);
  checkYamlConsistency(allTrails);
  const audit = loadAuditData();
  checkAuditFreshness(allTrails, audit);
  checkCouncilFidelity(allTrails, audit);
  const crosscheck = loadCrosscheckData();
  checkElevationCrosscheck(allTrails, crosscheck);

  const knownIssues = loadKnownIssues(allTrails);

  // Match warnings to acknowledgements. An acknowledged issue can only
  // suppress its own warning code when the evidence hash matches the current
  // trail inputs (and, when declared, the review date has not passed).
  const suppressed = new Set();
  const staleAcknowledgements = [];
  for (const issue of issues) {
    if (issue.level !== 'WARN') continue;
    const entries = knownIssues.get(issue.trailId) ?? [];
    const entry = entries.find((e) => e.code === issue.code);
    if (!entry) continue;
    const trail = allTrails.find((t) => t.id === issue.trailId);
    if (acknowledgementIsCurrent(entry, trail ? elevationInputHash(trail) : null)) {
      suppressed.add(issue);
    } else {
      staleAcknowledgements.push({ issue, entry });
    }
  }

  const errors = issues.filter(i => i.level === 'ERROR');
  const warns = issues.filter(i => i.level === 'WARN' && !suppressed.has(i));

  // Group by trail
  const byTrail = new Map();
  for (const i of issues) {
    if (!byTrail.has(i.trailId)) byTrail.set(i.trailId, []);
    byTrail.get(i.trailId).push(i);
  }
  for (const [trailId, items] of byTrail) {
    console.log(`▸ ${trailId}`);
    for (const it of items) {
      const ack = suppressed.has(it) ? ' (acknowledged)' : '';
      const tag = it.level === 'ERROR' ? '  ✖ ERROR' : suppressed.has(it) ? '  ✓ ACK ' : '  ⚠ WARN ';
      console.log(`${tag} [${it.code}] ${it.message}${ack}`);
    }
  }
  for (const { issue, entry } of staleAcknowledgements) {
    console.log(`▸ ${issue.trailId}`);
    console.log(`  ⚠ WARN [${issue.code}] acknowledgement is stale (evidence changed or review date passed) — re-review required`);
  }

  const ackCount = suppressed.size;
  console.log(`\nSummary: ${errors.length} error(s), ${warns.length} warning(s), ${ackCount} acknowledged across ${allTrails.length} trails.`);
  if (staleAcknowledgements.length) {
    console.log(`${staleAcknowledgements.length} acknowledgement(s) are stale and no longer suppress their warning.`);
  }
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
  if (!fs.existsSync(GENERATED_DIR)) return [];
  return fs.readdirSync(GENERATED_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(fs.readFileSync(`${GENERATED_DIR}/${file}`, 'utf8')));
}

/** Validate each YAML against the shared schema and flag manual geometry. */
function checkYamlConsistency(genTrails) {
  if (!fs.existsSync(TRAILS_DIR)) return;
  for (const gt of genTrails) {
    const yamlPath = `${TRAILS_DIR}/${gt.id}.yaml`;
    if (!fs.existsSync(yamlPath)) {
      report('WARN', gt.id, 'yaml-missing', `YAML file ${yamlPath} not found for generated trail`);
      continue;
    }
    try {
      parseTrailYaml(fs.readFileSync(yamlPath, 'utf8'), yamlPath);
    } catch (err) {
      report('ERROR', gt.id, 'yaml-invalid', err.message.replace(/\n/g, ' '));
      continue;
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
        `YAML file trails/${yf} exists but trail not in public/trails/ — run sync-trails`);
    }
  }
}


main().catch((err) => {
  console.error(err);
  process.exit(1);
});
