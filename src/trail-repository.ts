import { TRAILS } from './data';
import type { Trail } from './types';

export function getAllTrails(): Trail[] {
  return TRAILS;
}

export function getTrailById(id: string): Trail | undefined {
  return TRAILS.find((t) => t.id === id);
}
