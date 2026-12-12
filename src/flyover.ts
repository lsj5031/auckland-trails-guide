import type { Coordinate } from './types';

/**
 * Camera plan for the opt-in route flyover (issue #1 pilot). Pure geometry:
 * no MapLibre import, so the plan is unit-testable and the map component only
 * applies frames with `jumpTo`. The pilot keeps the flyover camera-only — it
 * never attaches or detaches terrain; with 3D already on it simply flies the
 * same draped surface at the shared 50° pitch.
 *
 * See docs/aerial-imagery-flyover-pilot.md.
 */

export interface FlyoverFrame {
  /** Elapsed time from the flyover start, in ms (0 = first frame). */
  timeMs: number;
  center: Coordinate;
  zoom: number;
  pitch: number;
  bearing: number;
}

export interface FlyoverPlan {
  frames: FlyoverFrame[];
  durationMs: number;
}

export interface FlyoverOptions {
  /** Zoom that frames the whole route (caller: map.cameraForBounds). The
   *  flyover offsets from it instead of redoing projection math. */
  baseZoom: number;
  durationMs?: number;
  /** Spacing of the precomputed frames; playback interpolates between them. */
  frameIntervalMs?: number;
  /** Camera pitch, held constant for the whole flight. */
  pitch?: number;
  /** Zoom offset from baseZoom: > 0 closer to the track, < 0 wider. */
  zoomOffset?: number;
  /** Half-window of the bearing smoothing, in ms of flight time. */
  bearingWindowMs?: number;
}

/** Pilot defaults: 15 s, 20 plan-frames/s, pitch shared with the 3D toggle. */
export const FLYOVER_DURATION_MS = 15_000;
export const FLYOVER_FRAME_INTERVAL_MS = 50;
export const FLYOVER_PITCH = 50;
/** Slightly tighter than the framing zoom: the camera looks ahead along the
 *  track, so a touch of extra detail keeps the route reading as a line. */
export const FLYOVER_ZOOM_OFFSET = 0.35;
export const FLYOVER_BEARING_WINDOW_MS = 750;

const EARTH_RADIUS_M = 6_371_008.8;
/** MapLibre's default vertical field of view (0.6435 rad). */
const DEFAULT_FOV_DEG = 36.87;
/** MapLibre computes world size from 512 px tiles: worldSize = 512 · 2^zoom. */
const MAPLIBRE_TILE_SIZE_PX = 512;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Great-circle distance in metres (haversine). */
export function distanceMeters(a: Coordinate, b: Coordinate): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const dφ = φ2 - φ1;
  const dλ = toRad(b.lng - a.lng);
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing a→b, normalised to [0, 360). */
export function bearingBetween(a: Coordinate, b: Coordinate): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export interface PathMetrics {
  /** Cumulative distance at each vertex; cumulative[0] = 0. */
  cumulative: number[];
  totalMeters: number;
}

export function pathMetrics(path: Coordinate[]): PathMetrics {
  const cumulative = [0];
  for (let i = 1; i < path.length; i++) {
    cumulative.push(cumulative[i - 1] + distanceMeters(path[i - 1], path[i]));
  }
  return { cumulative, totalMeters: cumulative[cumulative.length - 1] };
}

/**
 * Interpolate a position at `meters` along the path. The returned bearing is
 * the raw tangent of the segment the position falls in — planFlyover smooths
 * it across neighbours, so callers get a steady compass instead of the
 * per-segment zigzag a GPS trace produces.
 */
export function positionAtDistance(
  path: Coordinate[],
  cumulative: number[],
  meters: number,
): { center: Coordinate; tangentBearing: number } {
  const last = path.length - 1;
  if (last < 1) {
    return { center: path[0], tangentBearing: 0 };
  }
  const clamped = Math.max(0, Math.min(meters, cumulative[last]));
  // Find the segment containing the target distance.
  let i = 1;
  while (i < last && cumulative[i] < clamped) i++;
  const a = path[i - 1];
  const b = path[i];
  const segMeters = cumulative[i] - cumulative[i - 1];
  const t = segMeters > 0 ? (clamped - cumulative[i - 1]) / segMeters : 0;
  return {
    center: {
      lng: a.lng + (b.lng - a.lng) * t,
      lat: a.lat + (b.lat - a.lat) * t,
    },
    tangentBearing: bearingBetween(a, b),
  };
}

/**
 * Smooth bearings with a circular mean over a centred time window. Averaging
 * unit vectors (not angles) means a 355°→5° turn reads as +10°, never as a
 * 350° spin — the failure mode that makes naive bearing interpolation whip
 * the camera around on closed loops like Mercer Bay.
 */
function smoothBearings(rawBearings: number[], windowFrames: number): number[] {
  if (windowFrames < 1 || rawBearings.length < 3) return [...rawBearings];
  return rawBearings.map((_, index) => {
    const from = Math.max(0, index - windowFrames);
    const to = Math.min(rawBearings.length - 1, index + windowFrames);
    let x = 0;
    let y = 0;
    for (let j = from; j <= to; j++) {
      const θ = toRad(rawBearings[j]);
      x += Math.cos(θ);
      y += Math.sin(θ);
    }
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  });
}

/** Slow start and landing, steady cruise: t∈[0,1] → eased progress. */
function easeInOut(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Build the flight plan: one frame every `frameIntervalMs`, centres on the
 * path at eased progress, tangential bearings smoothed over
 * `bearingWindowMs`, zoom and pitch held at their configured values.
 */
export function planFlyover(path: Coordinate[], options: FlyoverOptions): FlyoverPlan {
  const durationMs = options.durationMs ?? FLYOVER_DURATION_MS;
  const frameIntervalMs = options.frameIntervalMs ?? FLYOVER_FRAME_INTERVAL_MS;
  const pitch = options.pitch ?? FLYOVER_PITCH;
  const zoom = options.baseZoom + (options.zoomOffset ?? FLYOVER_ZOOM_OFFSET);
  const bearingWindowMs = options.bearingWindowMs ?? FLYOVER_BEARING_WINDOW_MS;

  const frameCount = Math.max(2, Math.floor(durationMs / frameIntervalMs) + 1);
  const { cumulative, totalMeters } = pathMetrics(path);

  const times: number[] = [];
  for (let i = 0; i < frameCount; i++) times.push(Math.min(i * frameIntervalMs, durationMs));

  const positions = times.map((timeMs) =>
    positionAtDistance(path, cumulative, totalMeters * easeInOut(timeMs / durationMs)),
  );
  const bearings = smoothBearings(
    positions.map((p) => p.tangentBearing),
    Math.round(bearingWindowMs / 2 / frameIntervalMs),
  );

  const frames = times.map((timeMs, i) => ({
    timeMs,
    center: positions[i].center,
    zoom,
    pitch,
    bearing: bearings[i],
  }));
  return { frames, durationMs };
}

/** Shortest-arc interpolation of two bearings, in degrees. */
function lerpBearing(a: number, b: number, t: number): number {
  const delta = ((b - a + 540) % 360) - 180;
  return (a + delta * t + 360) % 360;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Camera at `elapsedMs` into the plan, interpolating between the surrounding
 * plan frames. Clamps outside the plan to its first/last frame, so a late
 * animation frame can never overshoot the route.
 */
export function sampleFlyover(plan: FlyoverPlan, elapsedMs: number): FlyoverFrame {
  const frames = plan.frames;
  if (frames.length === 0) throw new Error('Cannot sample an empty flyover plan');
  const time = Math.max(0, Math.min(elapsedMs, plan.durationMs));
  if (time <= frames[0].timeMs) return { ...frames[0], timeMs: time };
  const last = frames[frames.length - 1];
  if (time >= last.timeMs) return { ...last, timeMs: time };

  // Frames are evenly spaced, so the index follows directly from the time.
  const step = frames[1].timeMs - frames[0].timeMs;
  const index = Math.min(frames.length - 2, Math.floor((time - frames[0].timeMs) / step));
  const t = (time - frames[index].timeMs) / step;
  const a = frames[index];
  const b = frames[index + 1];
  return {
    timeMs: time,
    center: { lng: lerp(a.center.lng, b.center.lng, t), lat: lerp(a.center.lat, b.center.lat, t) },
    zoom: lerp(a.zoom, b.zoom, t),
    pitch: lerp(a.pitch, b.pitch, t),
    bearing: lerpBearing(a.bearing, b.bearing, t),
  };
}

/**
 * The reduced-motion alternative: a single pitched frame that keeps the whole
 * route in frame (framing zoom, no offset) with the mean flight bearing.
 * No animation is played for it — the caller jumps straight here.
 */
export function staticPitchedFrame(path: Coordinate[], baseZoom: number, pitch = FLYOVER_PITCH): FlyoverFrame {
  const { cumulative, totalMeters } = pathMetrics(path);
  const middle = totalMeters / 2;
  // The mid-route tangent orients the view with the journey. A whole-route
  // mean is meaningless on closed loops (Mercer Bay): the tangents cover the
  // full compass, and their circular mean collapses to a zero vector.
  const { center, tangentBearing } = positionAtDistance(path, cumulative, middle);
  return { timeMs: 0, center, zoom: baseZoom, pitch, bearing: tangentBearing };
}

export interface EyeAltitudeInput {
  /** MapLibre zoom (512 px tile convention). */
  zoom: number;
  /** Camera pitch in degrees (0 = straight down). */
  pitchDeg: number;
  /** Viewport height in CSS pixels. */
  viewportHeightPx: number;
  latitude: number;
  /** Vertical field of view; MapLibre's default is 36.87°. */
  fovDeg?: number;
}

/**
 * Approximate camera eye height above the look-at point, in metres, for the
 * clearance check in the pilot doc. Camera-to-centre distance in pixels is
 * (viewportHeight/2)/tan(fov/2); the vertical component scales by cos(pitch).
 *
 * Verified against maplibre-gl 6.11.2's own `Transform.getCameraAltitude()`
 * (`cos(pitch) · cameraToCenterDistance / pixelsPerMeter + elevation`, with
 * `cameraToCenterDistance = .5/tan(halfFov)·height`, `pixelsPerMeter =
 * worldSize/circumferenceAtLatitude`, tileSize 512, fov 0.6435 rad, earth
 * radius 6371008.8) — this function reproduces it minus the centre elevation
 * term, which is deliberately treated as sea level so the margin stays
 * conservative. See docs/aerial-imagery-flyover-pilot.md.
 */
export function eyeAltitudeMeters({ zoom, pitchDeg, viewportHeightPx, latitude, fovDeg = DEFAULT_FOV_DEG }: EyeAltitudeInput): number {
  const distancePx = viewportHeightPx / 2 / Math.tan(toRad(fovDeg) / 2);
  const worldSizePx = MAPLIBRE_TILE_SIZE_PX * 2 ** zoom;
  const circumferenceM = 2 * Math.PI * EARTH_RADIUS_M * Math.cos(toRad(latitude));
  const metersPerPx = circumferenceM / worldSizePx;
  return distancePx * metersPerPx * Math.cos(toRad(pitchDeg));
}

/**
 * Margin between the flyover camera and the highest committed profile point —
 * a negative value would put the eye below the draped surface. Deliberately
 * conservative: it treats the look-at centre as sea level, so real ground
 * height only adds to the margin.
 */
export function terrainClearanceMeters(
  path: Coordinate[],
  maxElevationM: number,
  eye: EyeAltitudeInput,
): number {
  return eyeAltitudeMeters(eye) - maxElevationM;
}
