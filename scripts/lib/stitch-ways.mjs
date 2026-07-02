/**
 * Greedy way-stitching: given a set of OSM ways and a start point,
 * chain them into one continuous path, preferring progress toward
 * an optional target endpoint.
 *
 * Two improvements over plain greedy nearest-neighbor:
 *
 * 1. **Direction continuity** — penalize candidates whose direction
 *    sharply differs from the path so far. Prevents zigzag between
 *    many small parallel/nearby fragments (common in OSM bush tracks
 *    mapped from repeated GPS traces).
 *
 * 2. **Loop closure** — once a fraction of the ways has been consumed,
 *    progressively shift the effective target back toward the seed.
 *    This pulls the chain back toward the start, encouraging loop
 *    trails to actually close instead of terminating at a side branch.
 */
import { haversineKm } from './utils.mjs';

/**
 * Chain ways greedily, starting from `seed` and progressing toward `target`.
 * Returns a flat Coordinate[] and the list of way IDs used.
 *
 * @param {Array<{id: number, path: Array<{lng:number, lat:number}>}>} ways
 * @param {{lng:number, lat:number}} seed
 * @param {{lng:number, lat:number}|null} target
 * @param {number} maxGapMeters  max distance from current position to a candidate's start
 * @param {object} [options]
 * @param {number} [options.directionWeight=0.2]  km-equivalent penalty for direction reversal (0 disables)
 * @param {number} [options.lookbackPoints=5]    how many recent path points determine current direction
 * @param {boolean} [options.closeLoop=true]     shift target back to seed as chaining progresses
 * @param {number} [options.closeLoopStartFraction=0.3] start blending target → seed at this usedFraction
 * @param {number} [options.closeLoopEndFraction=0.8]   finish blending (blendT=1.0) at this usedFraction, leaving the last 20% of the chain to be evaluated strictly toward closure
 */
export function chainWays(ways, seed, target = null, maxGapMeters = 200, options = {}) {
  const {
    directionWeight = 0.2,
    lookbackPoints = 5,
    closeLoop = true,
    closeLoopStartFraction = 0.3,
    closeLoopEndFraction = 0.8,
  } = options;

  if (closeLoop && closeLoopEndFraction <= closeLoopStartFraction) {
    throw new Error(
      `closeLoopEndFraction (${closeLoopEndFraction}) must be greater than closeLoopStartFraction (${closeLoopStartFraction})`,
    );
  }

  const maxGapKm = maxGapMeters / 1000;
  const totalWays = ways.length;
  const remaining = ways.map((w) => ({ ...w }));
  const path = [];
  const usedIds = [];
  let cur = seed;

  while (remaining.length) {
    // Compute current direction vector from the last lookbackPoints points
    let direction = null;
    if (path.length >= lookbackPoints) {
      const recent = path.slice(-lookbackPoints);
      let dx = 0, dy = 0;
      for (let i = 1; i < recent.length; i++) {
        dx += recent[i].lng - recent[i - 1].lng;
        dy += recent[i].lat - recent[i - 1].lat;
      }
      const norm = Math.hypot(dx, dy);
      if (norm > 0) direction = { x: dx / norm, y: dy / norm };
    }

    // Loop-closure logic: when closeLoop is enabled, we want the chain to
    // return to the seed once we've consumed enough ways.
    //
    // Two modes:
    //   - With a geometric `target`: blend target → seed as usedFraction grows
    //     past closeLoopStartFraction. Steers the chain back along a known
    //     outward direction then home.
    //   - Without a target: treat the seed itself as the endpoint, with the
    //     progress weight *fading in* from 0 to 0.5 as usedFraction grows.
    //     This avoids an immediate pull-back at the start of chaining
    //     (which would create spurious early backtracking).
    const usedFraction = totalWays > 0 ? usedIds.length / totalWays : 0;
    let effectiveTarget = target;
    let progressWeight = 0.5;
    if (closeLoop && usedFraction > closeLoopStartFraction) {
      const blendT = Math.min(
        1,
        Math.max(
          0,
          (usedFraction - closeLoopStartFraction) / (closeLoopEndFraction - closeLoopStartFraction),
        ),
      );
      if (target) {
        effectiveTarget = {
          lng: target.lng + (seed.lng - target.lng) * blendT,
          lat: target.lat + (seed.lat - target.lat) * blendT,
        };
      } else {
        effectiveTarget = seed;
        progressWeight = 0.5 * blendT;
      }
    }

    let best = null, bestScore = Infinity, bestFlip = false;
    for (const w of remaining) {
      for (const flip of [false, true]) {
        const seg = flip ? [...w.path].reverse() : w.path;
        const connect = haversineKm(cur, seg[0]);
        if (connect > maxGapKm) continue;
        const farEnd = seg[seg.length - 1];
        const et = effectiveTarget;
        const progress = et
          ? haversineKm(cur, et) - haversineKm(farEnd, et)
          : 0;
        let score = connect - progress * progressWeight;

        // Direction continuity penalty: compute the candidate's overall
        // direction and penalize divergence from the path so far.
        // dotProduct ∈ [-1, 1] (1 = same direction, -1 = reversal).
        if (directionWeight > 0 && direction && seg.length >= 2) {
          let cdx = 0, cdy = 0;
          const window = Math.min(seg.length, lookbackPoints + 1);
          for (let i = 1; i < window; i++) {
            cdx += seg[i].lng - seg[i - 1].lng;
            cdy += seg[i].lat - seg[i - 1].lat;
          }
          const cNorm = Math.hypot(cdx, cdy);
          if (cNorm > 0) {
            const dot = direction.x * (cdx / cNorm) + direction.y * (cdy / cNorm);
            // Reversal (dot=-1): full 2x penalty; perpendicular (dot=0): 1x; same (dot=1): 0
            score += (1 - dot) * directionWeight;
          }
        }

        if (score < bestScore) { bestScore = score; best = w; bestFlip = flip; }
      }
    }
    if (!best) break;
    remaining.splice(remaining.indexOf(best), 1);
    usedIds.push(best.id);
    const seg = bestFlip ? [...best.path].reverse() : best.path;
    if (path.length === 0) path.push(...seg);
    else path.push(...seg.slice(1));
    cur = path[path.length - 1];
  }
  return { path, usedIds };
}

/**
 * Deduplicate adjacent points closer than minDistKm.
 */
export function dedupePath(path, minDistKm = 0.003) {
  const out = [];
  for (const p of path) {
    const last = out[out.length - 1];
    if (!last || haversineKm(last, p) > minDistKm) out.push(p);
    else if (p === path[path.length - 1]) out.push(p); // always keep the last point
  }
  return out;
}

/**
 * Chain relation members in order, handling way orientation.
 */
export function chainRelationWays(coordsList) {
  if (coordsList.length === 0) return [];
  const result = [...coordsList[0]];
  for (let i = 1; i < coordsList.length; i++) {
    const way = coordsList[i];
    const last = result[result.length - 1];
    const dStart = haversineKm(last, way[0]);
    const dEnd = haversineKm(last, way[way.length - 1]);
    if (dStart < dEnd) {
      result.push(...way.slice(1));
    } else {
      result.push(...[...way].reverse().slice(1));
    }
  }
  return result;
}
