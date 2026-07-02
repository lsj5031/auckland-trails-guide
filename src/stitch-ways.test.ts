import { describe, expect, it } from 'vitest';
import { chainWays, dedupePath, chainRelationWays } from '../scripts/lib/stitch-ways.mjs';

/**
 * Weight tuning notes:
 * - directionWeight = 0.2 km: enough to break ties between a sequential
 *   forward fragment and a nearby but diverging one (perpendicular =
 *   0.2 km, reversal = 0.4 km of penalty), but small enough not to reject
 *   legitimate sharp switchbacks at ~20 m scale.
 * - progressWeight = 0.5: matches directionWeight scale. Fully-shift
 *   the blend kicks in at usedFraction = 1.0, smoothly fading from 0
 *   at 0.3.
 *
 * Test data note: at lat -36.97, 1° lng ≈ 88.7 km and 1° lat ≈ 111 km.
 * Spacing must stay well under maxGapMeters=500 → max ~0.005° lng.
 * We use 0.003° steps for safety.
 */
const SAMPLE_LAT = -36.97;
const LNG_STEP = 0.003; // ~266 m
const LAT_STEP = 0.003; // ~333 m

function p(dLng: number, dLat: number) {
  return { lng: 174.4 + dLng, lat: SAMPLE_LAT + dLat };
}

function way(id: number, coords: Array<{ lng: number; lat: number }>) {
  return { id, path: coords };
}

describe('chainWays — basic chaining', () => {
  it('chains two adjacent ways end-to-end, deduplicating the shared join point', () => {
    const w1 = way(1, [p(0, 0), p(LNG_STEP, 0)]);
    const w2 = way(2, [p(LNG_STEP, 0), p(2 * LNG_STEP, 0)]);
    const result = chainWays([w1, w2], p(0, 0), null, 5000, {
      directionWeight: 0, // disable so the test is purely geometric
    });
    expect(result.usedIds).toEqual([1, 2]);
    // 2 + 2 raw points, 1 deduped join → 3 distinct.
    expect(result.path).toHaveLength(3);
    expect(result.path.map((q) => q.lng)).toEqual([
      174.4, 174.4 + LNG_STEP, 174.4 + 2 * LNG_STEP,
    ]);
  });

  it('flips a way when its end (vs start) is closer to current position', () => {
    const w1 = way(1, [p(0, 0), p(LNG_STEP, 0)]);
    // Far way oriented away from seed; algorithm should flip it.
    const far = way(2, [p(2 * LNG_STEP, 0), p(LNG_STEP, 0)]);
    const result = chainWays([w1, far], p(0, 0), null, 5000, {
      directionWeight: 0,
    });
    expect(result.usedIds.sort((a, b) => a - b)).toEqual([1, 2]);
    expect(result.path.map((q) => q.lng)).toEqual([
      174.4, 174.4 + LNG_STEP, 174.4 + 2 * LNG_STEP,
    ]);
  });
});

describe('chainWays — direction continuity', () => {
  it('rejects a nearby perpendicular side branch in favour of forward continuation', () => {
    // Forward track: w1→w2→w3 eastward along SAMPLE_LAT.
    const w1 = way(1, [p(0, 0), p(LNG_STEP, 0)]);
    const w2 = way(2, [p(LNG_STEP, 0), p(2 * LNG_STEP, 0)]);
    const w3 = way(3, [p(2 * LNG_STEP, 0), p(3 * LNG_STEP, 0)]);
    // Side branch: starts adjacent to w3's start, heading sharply north.
    // Cannot be flipped into alignment with eastward motion.
    const sideBranch = way(99, [p(2 * LNG_STEP, 0), p(2 * LNG_STEP + LNG_STEP, 5 * LAT_STEP)]);

    const withDir = chainWays([w1, w2, w3, sideBranch], p(0, 0), null, 500, {
      directionWeight: 0.2,
      closeLoop: false,
    });

    // Without direction continuity, the side branch would be picked next
    // (its start is closer to cur). With direction continuity, w3 wins.
    expect(withDir.usedIds.slice(0, 3)).toEqual([1, 2, 3]);
    expect(withDir.usedIds).toContain(99);
    expect(withDir.usedIds[withDir.usedIds.length - 1]).toBe(99);
  });
});

describe('chainWays — loop closure', () => {
  it('with target: blends target back toward seed as fraction consumed grows', () => {
    const seed = p(0, 0);
    const target = p(6 * LNG_STEP, 0);
    const ways = Array.from({ length: 6 }, (_, i) =>
      way(i + 1, [p(i * LNG_STEP, 0), p((i + 1) * LNG_STEP, 0)]),
    );
    const result = chainWays(ways, seed, target, 500, {
      directionWeight: 0,
      closeLoop: true,
      closeLoopStartFraction: 0.3,
    });
    expect(result.usedIds).toHaveLength(6);
    const last = result.path[result.path.length - 1];
    expect(last.lng).toBeCloseTo(174.4 + 6 * LNG_STEP, 2);
  });

  it('without target and closeLoop: prefers a closing back-to-seed segment over a competing forward stub', () => {
    // After 3 forward segments the algorithm has two candidates reaching
    // cur: a forward stub and a closing segment. Closure's seed-pull must
    // tip the score so the closing segment wins.
    //
    // After picking the closing segment and returning to seed, the
    // remaining forward stub is stranded (its start is ~800 m from the
    // new chain end at seed, exceeding maxGapKm=0.5). That's correct,
    // expected behavior — once the loop closes, leftover geometry that
    // goes outward is unreachable. The test verifies the closure intent,
    // not exhaustive use of all ways.
    const seed = p(0, 0);
    const ways = [
      way(1, [p(0, 0), p(LNG_STEP, 0)]),
      way(2, [p(LNG_STEP, 0), p(2 * LNG_STEP, 0)]),
      way(3, [p(2 * LNG_STEP, 0), p(3 * LNG_STEP, 0)]),
      // Competing forward stub: takes us even further out, touches cur.
      way(97, [p(3 * LNG_STEP, 0), p(3 * LNG_STEP + LNG_STEP, 0)]),
      // Closing segment: passes via an out-of-the-way intermediate point
      // then returns close to seed.
      way(4, [p(3 * LNG_STEP, 0), p(2 * LNG_STEP, 5 * LAT_STEP), p(0, 0)]),
    ];
    const closed = chainWays(ways, seed, null, 500, {
      directionWeight: 0,
      closeLoop: true,
      closeLoopStartFraction: 0.3,
    });
    // Closing segment (4) is included; forward stub (97) is correctly
    // stranded after the loop closes (residual geometry, can't reach it).
    expect(closed.usedIds).toContain(4);
    expect(closed.usedIds).not.toContain(97);
    expect(closed.usedIds.indexOf(4)).toBeGreaterThanOrEqual(3);
    // Path ends back near seed (loop closed).
    const last = closed.path[closed.path.length - 1];
    expect(haversineKmApprox(last, seed)).toBeLessThan(0.05);
  });

  it('progressWeight ramps from 0 to full pull without immediate backtracking', () => {
    // 8 forward segments + 1 closing. If progressWeight were a constant
    // 0.5 (no fade-in), the algorithm would oscillate near the start.
    // Instead it stays outward then returns home late.
    const seed = p(0, 0);
    const ways = Array.from({ length: 8 }, (_, i) =>
      way(i + 1, [p(i * LNG_STEP, 0), p((i + 1) * LNG_STEP, 0)]),
    );
    ways.push(
      way(9, [p(8 * LNG_STEP, 0), p(4 * LNG_STEP, 0), p(0, 0)]),
    );
    const closed = chainWays(ways, seed, null, 500, {
      directionWeight: 0,
      closeLoop: true,
      closeLoopStartFraction: 0.3,
    });
    expect(closed.usedIds).toContain(9);
    const last = closed.path[closed.path.length - 1];
    expect(haversineKmApprox(last, seed)).toBeLessThan(0.05);
    // Forward segments should mostly be picked before the closing one.
    const idx9 = closed.usedIds.indexOf(9);
    const idxsOfForward = closed.usedIds
      .slice(0, idx9)
      .filter((id) => id >= 1 && id <= 8);
    expect(idxsOfForward.length).toBeGreaterThanOrEqual(6);
  });
});

describe('dedupePath', () => {
  it('removes adjacent duplicates closer than minDistKm', () => {
    const path = [
      { lng: 174.0, lat: -36.9 },
      { lng: 174.0, lat: -36.9 },
      { lng: 174.01, lat: -36.91 },
    ];
    const out = dedupePath(path, 0.003);
    expect(out).toHaveLength(2);
  });
});

describe('chainRelationWays', () => {
  it('chains ways end-to-start with appropriate flips', () => {
    const a = [{ lng: 174.0, lat: -36.9 }, { lng: 174.001, lat: -36.9 }];
    // This way points AWAY — chainRelationWays should flip it.
    const b = [{ lng: 174.002, lat: -36.9 }, { lng: 174.001, lat: -36.9 }];
    const out = chainRelationWays([a, b]);
    expect(out.map((q) => q.lng)).toEqual([174.0, 174.001, 174.002]);
  });
});

// Local haversine for the test closeness check (avoid pulling in libs/utils.mjs
// from a .ts test file).
function haversineKmApprox(
  a: { lng: number; lat: number },
  b: { lng: number; lat: number },
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const la1 = toRad(a.lat), la2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
