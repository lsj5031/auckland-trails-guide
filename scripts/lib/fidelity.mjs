/**
 * Geometry fidelity metrics between two polylines.
 *
 * These compare a committed trail path against a reference path (typically the
 * authoritative Auckland Council ArcGIS geometry) to answer two questions:
 *
 *  - How far does our trace drift from the reference?  (mean / max nearest
 *    point distance from each of our points to the reference line.)
 *  - Does our trace actually cover the whole reference route?  (the reverse
 *    direction, i.e. how far reference points are from our line.)
 *
 * The symmetric Hausdorff distance is the max of the two directed maxes.
 *
 * Distances use a local equirectangular projection centred on the first point
 * of the "from" path. At the sub-kilometre scale these checks operate on that
 * is accurate to well under 1%, which is plenty for a fidelity gate.
 *
 * Both inputs are arrays of {lat, lng} points.
 */

const M_PER_DEG_LAT = 111132;

function metersPerDegLng(lat) {
  return 111320 * Math.cos((lat * Math.PI) / 180);
}

/** Project {lat, lng} points into local metres, using the first point as origin. */
function toXY(points) {
  if (points.length === 0) return [];
  const kLng = metersPerDegLng(points[0].lat);
  return points.map((p) => ({
    x: p.lng * kLng,
    y: p.lat * M_PER_DEG_LAT,
  }));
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

/**
 * Nearest-point distances from every point in `fromPath` to the `toPath` line.
 * Returns { mean, max } in metres, or { mean: null, max: null } if degenerate.
 */
export function directedDistances(fromPath, toPath) {
  if (!Array.isArray(fromPath) || fromPath.length === 0 ||
      !Array.isArray(toPath) || toPath.length < 2) {
    return { mean: null, max: null };
  }
  const fromXY = toXY(fromPath);
  const targetXY = toXY(toPath);
  let sum = 0;
  let max = 0;
  for (const p of fromXY) {
    const d = pointToPathDistance(p.x, p.y, targetXY);
    sum += d;
    if (d > max) max = d;
  }
  return { mean: sum / fromXY.length, max };
}

/**
 * Full fidelity summary for a path against a reference path.
 *
 *  - meanNearestMeters: mean distance from each `path` point to `reference`
 *    (drift on average).
 *  - maxNearestMeters:  directed Hausdorff distance path → reference (worst
 *    drift of any single committed point).
 *  - coverageMeters:    directed Hausdorff distance reference → path (how far
 *    the committed trace fails to reach the ends/extent of the reference).
 *  - hausdorffMeters:   symmetric Hausdorff distance = max of the two above.
 */
export function fidelityMetrics(path, reference) {
  const fwd = directedDistances(path, reference);
  const rev = directedDistances(reference, path);
  const fwdMax = fwd.max ?? 0;
  const revMax = rev.max ?? 0;
  return {
    meanNearestMeters: fwd.mean,
    maxNearestMeters: fwdMax,
    coverageMeters: revMax,
    hausdorffMeters: Math.max(fwdMax, revMax),
  };
}
