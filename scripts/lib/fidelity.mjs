/**
 * Geometry fidelity metrics between two polylines.
 *
 * These compare a committed trail path against a reference path (typically the
 * authoritative Auckland Council ArcGIS geometry) to answer two questions:
 *
 *  - How far does our trace drift from the reference?  (mean / p95 / max
 *    nearest-point distance from our trace to the reference line.)
 *  - Does our trace actually cover the whole reference route?  (the reverse
 *    direction, i.e. how far reference points are from our line.)
 *
 * The symmetric (sampled) Hausdorff distance is the max of the two directed
 * maxes.
 *
 * Projection: BOTH paths share one local equirectangular origin — the centre of
 * their combined bounding box — and one longitude scale computed at that
 * origin. Degrees are converted to metres only AFTER subtracting the shared
 * origin. Using a per-path origin or scale silently corrupts comparisons
 * whenever the two paths start at different latitudes: with absolute
 * coordinates like lng ≈ 174.7, a relative scale difference of 1e-4 is a
 * ~170 m offset, so previously-comparable routes could be reported kilometres
 * apart.
 *
 * Sampling: aggregate metrics (mean / p95 / max) are computed on points
 * resampled at a regular distance interval, so densely-traced sections cannot
 * dominate the mean and vertex density cannot move the numbers. The raw-vertex
 * extremes are reported separately as discrete estimates. Max values are
 * sampled Hausdorff *estimates* (bounded by the sampling interval); the
 * discrete values are exact for the given vertices.
 *
 * Both inputs are arrays of {lat, lng} points.
 */

const M_PER_DEG_LAT = 111132;

function metersPerDegLng(lat) {
  return 111320 * Math.cos((lat * Math.PI) / 180);
}

const NULL_METRICS = Object.freeze({
  valid: false,
  reason: 'degenerate-input',
  sampleCount: 0,
  sampleSpacingM: null,
  meanNearestMeters: null,
  p95NearestMeters: null,
  maxNearestMeters: null,
  discreteMaxNearestMeters: null,
  meanCoverageMeters: null,
  p95CoverageMeters: null,
  coverageMeters: null,
  discreteCoverageMeters: null,
  hausdorffMeters: null,
});

/** Shared projection origin: centre of the combined bounding box of both paths. */
export function sharedOrigin(a, b) {
  const pts = [...(a ?? []), ...(b ?? [])].filter(
    (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng),
  );
  if (pts.length === 0) return null;
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const p of pts) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const lat0 = (minLat + maxLat) / 2;
  const lng0 = (minLng + maxLng) / 2;
  return { lat0, lng0, kLng: metersPerDegLng(lat0) };
}

function toXY(points, origin) {
  return points.map((p) => ({
    x: (p.lng - origin.lng0) * origin.kLng,
    y: (p.lat - origin.lat0) * M_PER_DEG_LAT,
  }));
}

function pathLengthXY(xy) {
  let total = 0;
  for (let i = 1; i < xy.length; i++) {
    total += Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y);
  }
  return total;
}

/**
 * Resample a projected polyline at (roughly) fixed arc-length intervals.
 * Always includes both endpoints; intermediate samples are evenly spaced along
 * each segment. The result represents the same geometry regardless of the
 * input vertex density.
 */
export function resampleXY(xy, spacing) {
  if (xy.length === 0) return [];
  if (xy.length === 1 || spacing <= 0) return [xy[0]];
  const out = [xy[0]];
  // Emit samples at absolute arc-length multiples of `spacing`. Tracking the
  // absolute target (rather than a per-segment remainder) cannot degenerate:
  // a remainder formulation can leave the needed-distance at ~0 after float
  // drift and spin forever, allocating without bound.
  let total = 0;
  let next = spacing;
  const EPS = spacing * 1e-9;
  for (let i = 1; i < xy.length; i++) {
    const ax = xy[i - 1].x, ay = xy[i - 1].y;
    const bx = xy[i].x, by = xy[i].y;
    const segLen = Math.hypot(bx - ax, by - ay);
    if (segLen === 0) continue;
    const start = total;
    total += segLen;
    while (next <= total + EPS) {
      const t = Math.min(1, (next - start) / segLen);
      out.push({ x: ax + t * (bx - ax), y: ay + t * (by - ay) });
      next += spacing;
    }
  }
  const last = xy[xy.length - 1];
  const lastEmitted = out[out.length - 1];
  if (lastEmitted.x !== last.x || lastEmitted.y !== last.y) out.push(last);
  return out;
}

function pointSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Shortest distance from one point to a polyline (segment-aware). */
function pointToPathDistance(x, y, xy) {
  let best = Infinity;
  for (let i = 1; i < xy.length; i++) {
    const d = pointSegmentDistance(x, y, xy[i - 1].x, xy[i - 1].y, xy[i].x, xy[i].y);
    if (d < best) best = d;
  }
  return best;
}

/** Directed distances from every point in `fromXY` to the `toXY` polyline. */
function directedStats(fromXY, toXY) {
  const dists = [];
  for (const p of fromXY) dists.push(pointToPathDistance(p.x, p.y, toXY));
  let sum = 0;
  let max = 0;
  for (const d of dists) {
    sum += d;
    if (d > max) max = d;
  }
  const sorted = [...dists].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] : 0;
  return { mean: sum / dists.length, p95, max, count: dists.length };
}

/** Pick a sampling interval: ~200 samples per path, clamped to 5–50 m. */
function spacingFor(lengthM) {
  return Math.max(5, Math.min(50, lengthM / 200));
}

/**
 * Full fidelity summary for a path against a reference path.
 *
 * Sampled metrics (regular-distance resampling of the whole trace):
 *  - meanNearestMeters:  mean distance from `path` samples to `reference`.
 *  - p95NearestMeters:   95th percentile of the same.
 *  - maxNearestMeters:   sampled directed max path → reference.
 *  - meanCoverageMeters / p95CoverageMeters / coverageMeters: the same
 *    statistics in the reverse direction (reference → path), i.e. how much of
 *    the reference the committed trace fails to reach.
 *
 * Discrete metrics (exact for the original vertices, no resampling):
 *  - discreteMaxNearestMeters / discreteCoverageMeters.
 *
 *  - hausdorffMeters: symmetric sampled Hausdorff estimate =
 *    max(maxNearestMeters, coverageMeters).
 *
 * Degenerate input (empty path, reference shorter than 2 points, non-finite
 * coordinates) returns a { valid: false, reason } object with null metrics
 * rather than numbers that look meaningful.
 */
export function fidelityMetrics(path, reference) {
  const pathOk = Array.isArray(path) && path.length >= 1 &&
    path.every((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng));
  const refOk = Array.isArray(reference) && reference.length >= 2 &&
    reference.every((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng));
  if (!pathOk || !refOk) {
    return { ...NULL_METRICS, reason: !pathOk ? 'invalid-path' : 'invalid-reference' };
  }
  if (path.length < 2) {
    return { ...NULL_METRICS, reason: 'path-too-short' };
  }

  const origin = sharedOrigin(path, reference);
  const pathXY = toXY(path, origin);
  const refXY = toXY(reference, origin);

  const pathSpacing = spacingFor(pathLengthXY(pathXY));
  const refSpacing = spacingFor(pathLengthXY(refXY));
  const pathS = resampleXY(pathXY, pathSpacing);
  const refS = resampleXY(refXY, refSpacing);

  const fwd = directedStats(pathS, refXY); // drift: our trace → reference line
  const rev = directedStats(refS, pathXY); // coverage: reference → our trace

  // Discrete (vertex-exact) extremes.
  let discreteMax = 0;
  for (const p of pathXY) {
    const d = pointToPathDistance(p.x, p.y, refXY);
    if (d > discreteMax) discreteMax = d;
  }
  let discreteCoverage = 0;
  for (const p of refXY) {
    const d = pointToPathDistance(p.x, p.y, pathXY);
    if (d > discreteCoverage) discreteCoverage = d;
  }

  return {
    valid: true,
    reason: null,
    sampleCount: fwd.count,
    sampleSpacingM: Math.round(Math.max(pathSpacing, refSpacing) * 10) / 10,
    meanNearestMeters: fwd.mean,
    p95NearestMeters: fwd.p95,
    maxNearestMeters: fwd.max,
    discreteMaxNearestMeters: discreteMax,
    meanCoverageMeters: rev.mean,
    p95CoverageMeters: rev.p95,
    coverageMeters: rev.max,
    discreteCoverageMeters: discreteCoverage,
    hausdorffMeters: Math.max(fwd.max, rev.max),
  };
}

/**
 * Nearest-point distances from every point in `fromPath` to the `toPath` line.
 * Retained for callers that need the full distribution. Returns
 * { distances: [...], mean, max } in metres, or null for degenerate input.
 */
export function directedDistances(fromPath, toPath) {
  if (!Array.isArray(fromPath) || fromPath.length === 0 ||
      !Array.isArray(toPath) || toPath.length < 2) {
    return null;
  }
  const origin = sharedOrigin(fromPath, toPath);
  const fromXY = toXY(fromPath, origin);
  const targetXY = toXY(toPath, origin);
  let sum = 0;
  let max = 0;
  const distances = fromXY.map((p) => {
    const d = pointToPathDistance(p.x, p.y, targetXY);
    sum += d;
    if (d > max) max = d;
    return d;
  });
  return { distances, mean: sum / fromXY.length, max };
}
