/**
 * Greedy way-stitching: given a set of OSM ways and a start point,
 * chain them into one continuous path, preferring progress toward
 * an optional target endpoint.
 */
import { haversineKm } from './utils.mjs';

/**
 * Chain ways greedily, starting from `seed` and progressing toward `target`.
 * Returns a flat Coordinate[] and the list of way IDs used.
 */
export function chainWays(ways, seed, target = null, maxGapMeters = 200) {
  const maxGapKm = maxGapMeters / 1000;
  const remaining = ways.map((w) => ({ ...w }));
  const path = [];
  const usedIds = [];
  let cur = seed;

  while (remaining.length) {
    let best = null, bestScore = Infinity, bestFlip = false;
    for (const w of remaining) {
      for (const flip of [false, true]) {
        const seg = flip ? [...w.path].reverse() : w.path;
        const connect = haversineKm(cur, seg[0]);
        if (connect > maxGapKm) continue;
        const farEnd = seg[seg.length - 1];
        const progress = target ? haversineKm(cur, target) - haversineKm(farEnd, target) : 0;
        const score = connect - progress * 0.5;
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
