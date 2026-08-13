import type { Trail, TrailSummary } from './types';

// The trail data (including per-trail path geometry and elevation profiles)
// is the single largest asset in the app. It is imported lazily so it can be
// code-split out of the main bundle; the repository memoizes each promise so
// the data is fetched at most once.
let trailsPromise: Promise<Trail[]> | null = null;
let summariesPromise: Promise<TrailSummary[]> | null = null;

export function loadAllTrails(): Promise<Trail[]> {
  if (!trailsPromise) {
    trailsPromise = import('./generated-trails').then((module) => module.GENERATED_TRAILS);
  }
  return trailsPromise;
}

/** Lightweight list metadata, code-split separately so the list renders
 *  without waiting for path geometry and elevation profiles. */
export function loadTrailSummaries(): Promise<TrailSummary[]> {
  if (!summariesPromise) {
    summariesPromise = import('./generated-trail-summaries').then((module) => module.TRAIL_SUMMARIES);
  }
  return summariesPromise;
}

export async function getTrailById(id: string): Promise<Trail | undefined> {
  const trails = await loadAllTrails();
  return trails.find((trail) => trail.id === id);
}
