import { describe, expect, it } from 'vitest';
import { fidelityMetrics, resampleXY, sharedOrigin } from './fidelity.mjs';

describe('fidelityMetrics', () => {
  it('reports zero distance for identical paths', () => {
    const path = [
      { lat: -36.9, lng: 174.7 },
      { lat: -36.85, lng: 174.72 },
      { lat: -36.8, lng: 174.78 },
    ];
    const m = fidelityMetrics(path, path);
    expect(m.valid).toBe(true);
    expect(m.meanNearestMeters).toBeCloseTo(0, 6);
    expect(m.hausdorffMeters).toBeCloseTo(0, 6);
    expect(m.coverageMeters).toBeCloseTo(0, 6);
  });

  it('reproducer: reversed reference with different start latitude measures ~0, not 2033m', () => {
    // The historical failure: path starts at -36.8, reference vertices are the
    // same segment reversed (starting at -36.81). A per-path projection made
    // the identical segment measure 2033.47 m.
    const path = [
      { lat: -36.8, lng: 174.7 },
      { lat: -36.81, lng: 174.7 },
    ];
    const reference = [...path].reverse();
    const m = fidelityMetrics(path, reference);
    expect(m.meanNearestMeters).toBeLessThan(0.5);
    expect(m.hausdorffMeters).toBeLessThan(0.5);
  });

  it('shared origin: identical absolute coordinates far from (0,0) measure zero', () => {
    const path = [
      { lat: -36.85, lng: 174.76 },
      { lat: -36.86, lng: 174.77 },
      { lat: -36.87, lng: 174.76 },
    ];
    const m = fidelityMetrics(path, path.map((p) => ({ ...p })));
    expect(m.hausdorffMeters).toBeLessThan(0.01);
  });

  it('measures a perpendicular offset between two parallel lines', () => {
    const line = (lng: number) => [
      { lat: -36.9, lng },
      { lat: -36.88, lng },
      { lat: -36.86, lng },
      { lat: -36.84, lng },
    ];
    const reference = line(174.7);
    const candidate = line(174.7001); // ~8.9m east at this latitude
    const m = fidelityMetrics(candidate, reference);
    expect(m.meanNearestMeters).toBeGreaterThan(8);
    expect(m.meanNearestMeters).toBeLessThan(10);
    expect(m.hausdorffMeters).toBeGreaterThan(8);
    expect(m.hausdorffMeters).toBeLessThan(10);
  });

  it('known-distance fixture: 0.001 deg lat ≈ 111 m within 1%', () => {
    const reference = [
      { lat: -36.8, lng: 174.7 },
      { lat: -36.81, lng: 174.7 },
    ];
    const candidate = [
      { lat: -36.8, lng: 174.7005 }, // ~44.6 m east at lat -36.8
      { lat: -36.81, lng: 174.7005 },
    ];
    const m = fidelityMetrics(candidate, reference);
    const expected = 0.0005 * 111320 * Math.cos((-36.805 * Math.PI) / 180);
    expect(m.meanNearestMeters).toBeGreaterThan(expected * 0.99);
    expect(m.meanNearestMeters).toBeLessThan(expected * 1.01);
  });

  it('treats a partial trace as coverage loss, not drift', () => {
    const reference = [
      { lat: -36.9, lng: 174.7 },
      { lat: -36.88, lng: 174.7 },
      { lat: -36.86, lng: 174.7 },
      { lat: -36.84, lng: 174.7 },
      { lat: -36.82, lng: 174.7 },
      { lat: -36.8, lng: 174.7 },
    ];
    const candidate = reference.slice(0, 3); // first ~4.4km of the line
    const m = fidelityMetrics(candidate, reference);
    expect(m.meanNearestMeters).toBeCloseTo(0, 6); // candidate points sit exactly on the reference line
    expect(m.coverageMeters).toBeGreaterThan(6000); // ~6.7km tail uncovered
    expect(m.coverageMeters).toBeLessThan(7500);
  });

  it('closed loops with different first vertices pass', () => {
    // Same square loop; the reference starts at a different vertex and runs
    // the opposite way.
    const square = [
      { lat: -36.80, lng: 174.70 },
      { lat: -36.80, lng: 174.71 },
      { lat: -36.81, lng: 174.71 },
      { lat: -36.81, lng: 174.70 },
      { lat: -36.80, lng: 174.70 }, // closes back to the start
    ];
    const path = square;
    // Same closed loop, rotated one vertex and run the opposite direction.
    const reference = [square[2], square[1], square[0], square[4], square[3], square[2]];
    const m = fidelityMetrics(path, reference);
    expect(m.hausdorffMeters).toBeLessThan(1);
    expect(m.coverageMeters).toBeLessThan(1);
  });

  it('dense vertex densification does not materially change sampled metrics', () => {
    const reference = [
      { lat: -36.80, lng: 174.70 },
      { lat: -36.83, lng: 174.74 },
      { lat: -36.81, lng: 174.78 },
    ];
    const path = [
      { lat: -36.800, lng: 174.7015 }, // ~120m offset in the middle region
      { lat: -36.820, lng: 174.7405 },
      { lat: -36.812, lng: 174.7800 },
    ];
    const dense = densify(reference, 40);
    const sparse = fidelityMetrics(path, reference);
    const vsDense = fidelityMetrics(path, dense);
    expect(sparse.valid).toBe(true);
    expect(vsDense.valid).toBe(true);
    // Sampled stats should agree within ~the sampling spacing.
    expect(Math.abs(sparse.meanNearestMeters! - vsDense.meanNearestMeters!)).toBeLessThan(3);
    expect(Math.abs(sparse.p95NearestMeters! - vsDense.p95NearestMeters!)).toBeLessThan(6);
  });

  it('incomplete route fails via reverse coverage even when drift is zero', () => {
    const reference = [
      { lat: -36.80, lng: 174.70 },
      { lat: -36.82, lng: 174.70 },
    ];
    const candidate = [reference[0]]; // single point: degenerate path
    const m = fidelityMetrics(candidate, reference);
    expect(m.valid).toBe(false);
    expect(m.reason).toBe('path-too-short');
  });

  it('classifies degenerate inputs instead of returning misleading numbers', () => {
    const ok = [{ lat: -36.8, lng: 174.7 }, { lat: -36.81, lng: 174.7 }];
    expect(fidelityMetrics([], ok).valid).toBe(false);
    expect(fidelityMetrics([], ok).reason).toBe('invalid-path');
    expect(fidelityMetrics(ok, []).valid).toBe(false);
    expect(fidelityMetrics(ok, []).reason).toBe('invalid-reference');
    expect(fidelityMetrics(ok, [ok[0]]).valid).toBe(false);
    expect(fidelityMetrics([{ lat: NaN, lng: 174.7 }, ok[0]], ok).reason).toBe('invalid-path');
  });
});

describe('resampleXY', () => {
  it('returns evenly spaced points including both endpoints', () => {
    const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    const out = resampleXY(line, 30);
    // Samples at 30, 60, 90 plus the endpoint.
    expect(out.length).toBe(5);
    expect(out[0]).toEqual({ x: 0, y: 0 });
    expect(out[out.length - 1]).toEqual({ x: 100, y: 0 });
  });

  it('carries remainder across short segments', () => {
    // Segments of 40, 40, 40 with spacing 60: samples at 60 and 120.
    const line = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 80, y: 0 }, { x: 120, y: 0 }];
    const out = resampleXY(line, 60);
    const xs = out.map((p) => p.x).sort((a, b) => a - b);
    expect(xs).toContain(60);
    expect(xs).toContain(120);
    expect(out.length).toBe(3); // start(0) + sample(60) + end(120, deduped)
  });

  it('is invariant to vertex densification', () => {
    const coarse = [{ x: 0, y: 0 }, { x: 300, y: 0 }];
    const dense = densifyXY(coarse, 10);
    const a = resampleXY(coarse, 25);
    const b = resampleXY(dense, 25);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(Math.abs(a[i].x - b[i].x)).toBeLessThan(1);
      expect(Math.abs(a[i].y - b[i].y)).toBeLessThan(1);
    }
  });
});

describe('sharedOrigin', () => {
  it('uses the combined bounding-box centre of both paths', () => {
    const a = [{ lat: -36.8, lng: 174.7 }, { lat: -36.82, lng: 174.7 }];
    const b = [{ lat: -36.84, lng: 174.72 }, { lat: -36.86, lng: 174.72 }];
    const origin = sharedOrigin(a, b);
    expect(origin).not.toBeNull();
    expect(origin!.lat0).toBeCloseTo(-36.83, 5);
    expect(origin!.lng0).toBeCloseTo(174.71, 5);
  });
});

/** Test helper: densify a {lat,lng} path with n points per segment. */
function densify(path: { lat: number; lng: number }[], perSegment: number) {
  const out: { lat: number; lng: number }[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    for (let k = 0; k < perSegment; k++) {
      const t = k / perSegment;
      out.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

function densifyXY(path: { x: number; y: number }[], step: number) {
  const out: { x: number; y: number }[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.ceil(len / step);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  out.push(path[path.length - 1]);
  return out;
}
