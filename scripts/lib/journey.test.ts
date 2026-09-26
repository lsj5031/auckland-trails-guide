import { describe, expect, it } from 'vitest';
import { inferJourneyType, buildJourneyProfile, retraceFraction } from './elevation.mjs';

const P = (lat: number, lng: number) => ({ lat, lng });
const KM_PER_DEG_LAT = 111.132;

/** ~1km spike north and back along the same line, closing on the start. */
function spikePath(): { lat: number; lng: number }[] {
  const spike: { lat: number; lng: number }[] = [];
  for (let i = 0; i <= 20; i++) spike.push(P(-36.8 - i * 0.0005, 174.7));
  for (let i = 19; i >= 0; i--) spike.push(P(-36.8 - i * 0.0005, 174.7));
  return spike;
}

/** Geometry length of a path whose legs vary latitude only (40 legs for the spike). */
function latPathKm(deltaLatPerLeg: number, legs: number): number {
  return legs * KM_PER_DEG_LAT * deltaLatPerLeg;
}

describe('inferJourneyType', () => {
  it('detects a genuine loop (returns to start, no retracing)', () => {
    const square = [
      P(-36.800, 174.700), P(-36.800, 174.701), P(-36.800, 174.702), P(-36.800, 174.703),
      P(-36.802, 174.703), P(-36.804, 174.703), P(-36.806, 174.703), P(-36.808, 174.703),
      P(-36.808, 174.702), P(-36.808, 174.701), P(-36.808, 174.700), P(-36.806, 174.700),
      P(-36.804, 174.700), P(-36.802, 174.700), P(-36.800, 174.700),
    ];
    expect(inferJourneyType(square)).toBe('loop');
  });

  it('does not call a fully-retraced spike a loop (it is a traced out-and-back)', () => {
    expect(inferJourneyType(spikePath())).toBe('out-and-back-traced');
  });

  it('detects an outward-only out-and-back when the authored distance corroborates doubling', () => {
    const outward = [
      P(-36.80, 174.70), P(-36.81, 174.70), P(-36.82, 174.70),
    ];
    const geometryKm = latPathKm(0.01, 2); // ~2.22 km
    expect(inferJourneyType(outward, geometryKm * 2)).toBe('out-and-back');
  });

  it('never infers out-and-back from shape alone (authored distance required)', () => {
    const outward = [
      P(-36.80, 174.70), P(-36.81, 174.70), P(-36.82, 174.70),
    ];
    // Same geometry, but no authored distance to corroborate the doubling.
    expect(inferJourneyType(outward)).toBe('one-way');
  });

  it('classifies a plain one-way path', () => {
    const oneWay = [P(-36.80, 174.70), P(-36.81, 174.70), P(-36.83, 174.69)];
    expect(inferJourneyType(oneWay)).toBe('one-way');
  });
});

describe('retraceFraction', () => {
  it('is low for a loop and high for a retraced spike', () => {
    const square = [
      P(-36.800, 174.700), P(-36.802, 174.703), P(-36.806, 174.703), P(-36.808, 174.700),
      P(-36.804, 174.701), P(-36.800, 174.700), P(-36.802, 174.700), P(-36.805, 174.699),
    ];
    expect(retraceFraction(square)).toBeLessThan(0.6);
    expect(retraceFraction(spikePath())).toBeGreaterThan(0.6);
  });
});

describe('buildJourneyProfile', () => {
  const elevations = [10, 20, 30, 40, 50];

  it('one-way: chart spans the geometry length', () => {
    const path = [P(-36.80, 174.70), P(-36.81, 174.70), P(-36.82, 174.70)];
    const totalKm = latPathKm(0.01, 2); // two 0.01° latitude legs
    const profile = buildJourneyProfile(path, elevations.slice(0, 3), 'one-way', totalKm);
    expect(profile[0].distance).toBe(0);
    expect(profile[profile.length - 1].distance).toBeCloseTo(totalKm, 2);
    expect(profile[profile.length - 1].elevation).toBe(30);
  });

  it('outward-only out-and-back: chart reaches 2× geometry with a real return leg', () => {
    const path = [P(-36.80, 174.70), P(-36.81, 174.70), P(-36.82, 174.70)];
    const journeyKm = latPathKm(0.01, 2) * 2;
    const profile = buildJourneyProfile(path, elevations.slice(0, 3), 'out-and-back', journeyKm);
    // Chart must span the full journey, not pin at the geometry length.
    expect(profile[profile.length - 1].distance).toBeCloseTo(journeyKm, 2);
    // Return leg revisits the outward elevations in reverse: ends at ~10m, not pinned at 30m.
    expect(profile[profile.length - 1].elevation).toBe(10);
    // Mid-journey sample near the turnaround should be near the max elevation.
    const mid = profile[Math.floor(profile.length / 2)];
    expect(mid.elevation).toBeGreaterThanOrEqual(29);
  });

  it('fully-traced return journey: geometry is used as-is, never doubled', () => {
    const path = spikePath();
    const journeyKm = latPathKm(0.0005, 40); // out 20 legs + back 20 legs
    const profile = buildJourneyProfile(path, path.map((_, i) => (i < 21 ? i : 40 - i)), 'out-and-back-traced', journeyKm);
    // If the geometry were doubled, the chart would span ~2× journeyKm.
    expect(profile[profile.length - 1].distance).toBeCloseTo(journeyKm, 2);
  });

  it('loop: chart ends at the geometry length with start elevation', () => {
    const path = [
      P(-36.800, 174.700), P(-36.802, 174.703), P(-36.806, 174.703), P(-36.808, 174.700),
      P(-36.800, 174.700),
    ];
    // Authored 2.1km slightly exceeds the ~2.03km trace; the chart clamps to the trace,
    // so the final sample lands exactly on the geometry end (the start vertex).
    const profile = buildJourneyProfile(path, [10, 40, 60, 40, 10], 'loop', 2.1);
    expect(profile[profile.length - 1].distance).toBeCloseTo(2.03, 1);
    expect(profile[profile.length - 1].elevation).toBe(10);
    expect(profile[0].elevation).toBe(10);
  });

  it('sparse vertices spanning several target intervals: every interval gets a sample', () => {
    const path = [P(-36.80, 174.70), P(-36.90, 174.70), P(-37.00, 174.70)]; // ~22km
    const profile = buildJourneyProfile(path, [5, 15, 25], 'one-way', 22.2);
    expect(profile.length).toBe(30);
    const distances = profile.map((p) => p.distance);
    for (let i = 1; i < distances.length; i++) {
      expect(distances[i]).toBeGreaterThan(distances[i - 1]);
    }
    expect(profile[profile.length - 1].distance).toBeCloseTo(22.2, 1);
  });

  it('missing samples: filled from the nearest valid vertex, then interpolated (never 0)', () => {
    const path = [P(-36.80, 174.70), P(-36.81, 174.70), P(-36.82, 174.70)];
    const totalKm = latPathKm(0.01, 2);
    const profile = buildJourneyProfile(path, [12, null, 24], 'one-way', totalKm);
    expect(profile[0].elevation).toBe(12);
    expect(profile[profile.length - 1].elevation).toBe(24);
    for (const p of profile) {
      expect(p.elevation).toBeGreaterThanOrEqual(12);
      expect(p.elevation).toBeLessThanOrEqual(24);
    }
  });

  it('valid zero and negative elevations are preserved (not treated as missing)', () => {
    const path = [P(-36.80, 174.70), P(-36.81, 174.70), P(-36.82, 174.70)];
    const profile = buildJourneyProfile(path, [-2, 0, 8], 'one-way', 2.22);
    expect(profile[0].elevation).toBe(-2);
    expect(profile[Math.floor(profile.length / 2)].elevation).toBeLessThanOrEqual(8);
    expect(profile[profile.length - 1].elevation).toBe(8);
  });

  it('throws when no valid elevation exists at all', () => {
    const path = [P(-36.80, 174.70), P(-36.81, 174.70)];
    expect(() => buildJourneyProfile(path, [null, null], 'one-way', 1.1)).toThrow();
  });
});
