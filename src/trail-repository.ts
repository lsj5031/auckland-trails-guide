import { GENERATED_TRAILS } from './generated-trails';
import type { Trail } from './types';

// Computed once at module load — all trails live in generated-trails.ts.
const ALL_TRAILS: Trail[] = GENERATED_TRAILS;

export function getAllTrails(): Trail[] {
  return ALL_TRAILS;
}

export function getTrailById(id: string): Trail | undefined {
  return ALL_TRAILS.find((t) => t.id === id);
}
