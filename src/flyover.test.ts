import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Coordinate } from './types';
import {
  FLYOVER_DURATION_MS,
  FLYOVER_FRAME_INTERVAL_MS,
  FLYOVER_PITCH,
  eyeAltitudeMeters,
  pathMetrics,
  planFlyover,
  sampleFlyover,
  staticPitchedFrame,
  terrainClearanceMeters,
} from './flyover';

/** A tiny square loop: four ~111 km legs (1° per leg at the equator). */
const SQUARE_LOOP: Coordinate[] = [
  { lng: 0, lat: 0 },
  { lng: 1, lat: 0 },
  { lng: 1, lat: 1 },
  { lng: 0, lat: 1 },
  { lng: 0, lat: 0 },
];

/** Out and back: the whole-route tangent mean collapses to the zero vector. */
const OUT_AND_BACK: Coordinate[] = [
  { lng: 0, lat: 0 },
  { lng: 1, lat: 0 },
  { lng: 0, lat: 0 },
];

/** Mercer Bay Loop's committed geometry (the pilot route). */
const mercerBayPath = (): Coordinate[] => {
  const trail = JSON.parse(
    readFileSync(resolve('public/trails/mercer-bay-loop.json'), 'utf8'),
  ) as { path: { lng: number; lat: number }[] };
  return trail.path.map((p) => ({ lng: p.lng, lat: p.lat }));
};

describe('pathMetrics', () => {
  it('accumulates vertex distances from zero', () => {
    const { cumulative, totalMeters } = pathMetrics(SQUARE_LOOP);
    expect(cumulative[0]).toBe(0);
    expect(cumulative).toHaveLength(SQUARE_LOOP.length);
    // Four legs of ~111.19 km each.
    expect(totalMeters).toBeGreaterThan(4 * 111_000);
    expect(totalMeters).toBeLessThan(4 * 112_000);
    expect(cumulative.at(-1)).toBe(totalMeters);
  });
});

describe('planFlyover', () => {
  const plan = planFlyover(SQUARE_LOOP, { baseZoom: 12 });

  it('spans 15 seconds at the configured frame spacing', () => {
    expect(plan.durationMs).toBe(FLYOVER_DURATION_MS);
    expect(plan.frames[0].timeMs).toBe(0);
    expect(plan.frames.at(-1)!.timeMs).toBe(FLYOVER_DURATION_MS);
    expect(plan.frames[1].timeMs - plan.frames[0].timeMs).toBe(FLYOVER_FRAME_INTERVAL_MS);
    expect(plan.frames).toHaveLength(Math.floor(FLYOVER_DURATION_MS / FLYOVER_FRAME_INTERVAL_MS) + 1);
  });

  it('starts and ends at the path ends', () => {
    const first = plan.frames[0].center;
    const last = plan.frames.at(-1)!.center;
    expect(first.lat).toBeCloseTo(SQUARE_LOOP[0].lat, 5);
    expect(first.lng).toBeCloseTo(SQUARE_LOOP[0].lng, 5);
    expect(last.lat).toBeCloseTo(SQUARE_LOOP[0].lat, 5);
    expect(last.lng).toBeCloseTo(SQUARE_LOOP[0].lng, 5);
  });

  it('keeps every centre on the path (within half a segment of a vertex)', () => {
    const { cumulative } = pathMetrics(SQUARE_LOOP);
    const segmentLength = cumulative[1];
    for (const frame of plan.frames) {
      // Distance from the frame centre to the nearest path vertex bounds the
      // off-path error without reimplementing point-to-segment maths.
      const nearest = Math.min(...SQUARE_LOOP.map((p) => {
        const dLng = (frame.center.lng - p.lng) * 111_320 * Math.cos((frame.center.lat * Math.PI) / 180);
        const dLat = (frame.center.lat - p.lat) * 110_574;
        return Math.hypot(dLng, dLat);
      }));
      expect(nearest).toBeLessThan(segmentLength / 2 + 1);
    }
  });

  it('turns smoothly: no consecutive bearing step anywhere near 180°', () => {
    const bearings = plan.frames.map((f) => f.bearing);
    for (let i = 1; i < bearings.length; i++) {
      const step = Math.abs(((bearings[i] - bearings[i - 1] + 540) % 360) - 180);
      expect(step).toBeLessThan(90);
    }
  });

  it('holds the shared pitch and the framing zoom plus the pilot offset', () => {
    for (const frame of plan.frames) {
      expect(frame.pitch).toBe(FLYOVER_PITCH);
      expect(frame.zoom).toBeCloseTo(12.35, 5);
    }
  });

  it('respects a custom duration and pitch', () => {
    const short = planFlyover(SQUARE_LOOP, { baseZoom: 14, durationMs: 5_000, pitch: 40 });
    expect(short.durationMs).toBe(5_000);
    expect(short.frames.at(-1)!.pitch).toBe(40);
  });

  it('degrades safely on a degenerate path', () => {
    const single = planFlyover([{ lng: 174.5, lat: -36.9 }], { baseZoom: 14 });
    expect(single.frames.length).toBeGreaterThanOrEqual(2);
    for (const frame of single.frames) {
      expect(frame.center).toEqual({ lng: 174.5, lat: -36.9 });
    }
  });
});

describe('sampleFlyover', () => {
  const plan = planFlyover(SQUARE_LOOP, { baseZoom: 12 });

  it('clamps before the start and after the end', () => {
    expect(sampleFlyover(plan, -1).timeMs).toBe(0);
    expect(sampleFlyover(plan, -1).center).toEqual(plan.frames[0].center);
    const end = sampleFlyover(plan, FLYOVER_DURATION_MS + 5_000);
    expect(end.timeMs).toBe(FLYOVER_DURATION_MS);
    expect(end.center).toEqual(plan.frames.at(-1)!.center);
  });

  it('interpolates between plan frames', () => {
    const mid = sampleFlyover(plan, 7_500);
    expect(mid.timeMs).toBe(7_500);
    expect(mid.zoom).toBeCloseTo(plan.frames[0].zoom, 5);
    // The mid-flight centre sits at the loop's far corner (half the distance
    // with eased pacing), well north of the shared start/end point.
    expect(mid.center.lat).toBeCloseTo(1, 3);
  });

  it('returns exact plan frames on frame boundaries', () => {
    const at = sampleFlyover(plan, plan.frames[10].timeMs);
    expect(at.center).toEqual(plan.frames[10].center);
    expect(at.bearing).toBeCloseTo(plan.frames[10].bearing, 8);
  });
});

describe('staticPitchedFrame', () => {
  it('pitches the whole route into frame at its mid-route tangent', () => {
    const frame = staticPitchedFrame(SQUARE_LOOP, 11);
    expect(frame.pitch).toBe(FLYOVER_PITCH);
    expect(frame.zoom).toBe(11);
    // Centred on the route's middle — the loop's far corner (1, 1).
    expect(frame.center.lat).toBeCloseTo(1, 3);
    expect(frame.center.lng).toBeCloseTo(1, 3);
    // Facing along the second leg, which runs due north.
    expect(frame.bearing).toBeCloseTo(0, 6);
  });

  it('does not collapse the bearing on a retraced route', () => {
    // A whole-route circular mean of tangents (90° out, 270° back) is the
    // zero vector and reads as bearing 0; the mid-route tangent is 90°.
    const frame = staticPitchedFrame(OUT_AND_BACK, 11);
    expect(frame.bearing).toBeCloseTo(90, 6);
  });
});

describe('terrain clearance', () => {
  it('keeps the flyover eye above the committed Mercer Bay profile maximum', () => {
    // The committed profile tops out at 261 m on the cliff edge; the pilot
    // flies at pitch 50 across desktop and phone viewports.
    const maxElevationM = 261;
    for (const zoom of [12, 13, 14, 15]) {
      for (const viewportHeightPx of [900, 333]) {
        const clearance = terrainClearanceMeters(mercerBayPath(), maxElevationM, {
          zoom,
          pitchDeg: FLYOVER_PITCH,
          viewportHeightPx,
          latitude: -36.98,
        });
        expect(clearance).toBeGreaterThan(0);
      }
    }
  });

  it('drops toward the surface as the camera closes in, staying well above it', () => {
    const wide = eyeAltitudeMeters({ zoom: 12, pitchDeg: 50, viewportHeightPx: 900, latitude: -36.98 });
    const tight = eyeAltitudeMeters({ zoom: 16, pitchDeg: 50, viewportHeightPx: 900, latitude: -36.98 });
    expect(wide).toBeGreaterThan(tight);
    expect(tight).toBeGreaterThan(500);
  });
});
