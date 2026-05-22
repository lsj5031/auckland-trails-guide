import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Bounding box calculation for zooming to a trail
export function getBounds(path: { lng: number; lat: number }[]): [[number, number], [number, number]] | null {
  if (path.length === 0) return null;
  
  let minLng = path[0].lng;
  let maxLng = path[0].lng;
  let minLat = path[0].lat;
  let maxLat = path[0].lat;
  
  for (const point of path) {
    if (point.lng < minLng) minLng = point.lng;
    if (point.lng > maxLng) maxLng = point.lng;
    if (point.lat < minLat) minLat = point.lat;
    if (point.lat > maxLat) maxLat = point.lat;
  }
  
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}
