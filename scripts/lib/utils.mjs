/**
 * Shared geometry utilities used across sync scripts.
 */
export function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function pathDistanceKm(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += haversineKm(path[i - 1], path[i]);
  return total;
}

/** Simplify a path using Douglas-Peucker. Epsilon in km (default 0.002 = ~2m). */
export function simplifyPath(path, epsilon = 0.002) {
  if (path.length <= 2) return path;
  let maxDist = 0, maxIdx = 0;
  const first = path[0], last = path[path.length - 1];
  for (let i = 1; i < path.length - 1; i++) {
    const d = perpendicularDistance(path[i], first, last);
    if (d > maxDist) { maxDist = d; maxIdx = i; }
  }
  if (maxDist > epsilon) {
    const left = simplifyPath(path.slice(0, maxIdx + 1), epsilon);
    const right = simplifyPath(path.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function perpendicularDistance(point, a, b) {
  const dx = b.lng - a.lng, dy = b.lat - a.lat;
  if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) return haversineKm(point, a);
  // Convert to approximate Cartesian (1° lat ≈ 111.32 km, 1° lng ≈ 111.32 * cos(lat) km)
  const cosLat = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  const scale = 111.32;
  const ax = a.lng * scale * cosLat, ay = a.lat * scale;
  const bx = b.lng * scale * cosLat, by = b.lat * scale;
  const px = point.lng * scale * cosLat, py = point.lat * scale;
  const lineLen2 = (bx - ax) ** 2 + (by - ay) ** 2;
  if (lineLen2 === 0) return haversineKm(point, a);
  let t = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / lineLen2;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * (bx - ax), projY = ay + t * (by - ay);
  const proj = { lat: projY / scale, lng: projX / (scale * cosLat) };
  return haversineKm(point, proj);
}

/** Format a coordinate for TypeScript source output. */
export function formatCoord(p) {
  return `{ lng: ${p.lng.toFixed(6)}, lat: ${p.lat.toFixed(6)} }`;
}

/** Format path array as TS source string. */
export function formatPathArray(path, indent = '      ') {
  return path.map((p) => `${indent}${formatCoord(p)}`).join(',\n');
}
