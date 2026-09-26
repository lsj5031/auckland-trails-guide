import { describe, expect, it } from 'vitest';
import { fidelityMetrics } from './fidelity.mjs';

describe('fidelityMetrics', () => {
  it('reports zero distance for identical paths', () => {
    const path = [
      { lat: -36.9, lng: 174.7 },
      { lat: -36.85, lng: 174.72 },
      { lat: -36.8, lng: 174.78 },
    ];
    const m = fidelityMetrics(path, path);
    expect(m.meanNearestMeters).toBe(0);
    expect(m.hausdorffMeters).toBe(0);
    expect(m.coverageMeters).toBe(0);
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
    expect(Number(m.meanNearestMeters)).toBeGreaterThan(8);
    expect(Number(m.meanNearestMeters)).toBeLessThan(10);
    expect(Number(m.hausdorffMeters)).toBeGreaterThan(8);
    expect(Number(m.hausdorffMeters)).toBeLessThan(10);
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
    expect(m.meanNearestMeters).toBe(0); // candidate points sit exactly on the reference line
    expect(Number(m.coverageMeters)).toBeGreaterThan(6000); // ~6.7km tail uncovered
    expect(Number(m.coverageMeters)).toBeLessThan(7500);
  });
});
