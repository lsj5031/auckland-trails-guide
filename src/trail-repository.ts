import type { Trail, TrailSummary } from './types';

// Injected by vite.config.ts from a hash of public/trail-summaries.json so the
// summaries fetch can cache-bust after a redeploy.
declare const __SUMMARIES_VERSION__: string;

// Trail geometry is the single largest asset in the app, so each trail is
// served as its own static JSON file in public/trails/ and fetched only when
// that trail is selected. The lightweight list metadata (public/trail-summaries.json)
// loads first so the list can render without downloading any geometry.
let summariesPromise: Promise<TrailSummary[]> | null = null;
const trailPromises = new Map<string, Promise<Trail | undefined>>();

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load ${url} (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export function loadTrailSummaries(): Promise<TrailSummary[]> {
  if (!summariesPromise) {
    summariesPromise = fetchJson<TrailSummary[]>(`/trail-summaries.json?v=${__SUMMARIES_VERSION__}`).catch((error) => {
      summariesPromise = null;
      throw error;
    });
  }
  return summariesPromise;
}

/** Fetch one trail's full geometry; resolves undefined when the id is unknown. */
export function getTrailById(id: string): Promise<Trail | undefined> {
  if (!trailPromises.has(id)) {
    trailPromises.set(id, resolveTrail(id).then((trail) => {
      // Missing files may become available after a retry, just like failed requests.
      if (!trail) trailPromises.delete(id);
      return trail;
    }).catch((error) => {
      trailPromises.delete(id);
      throw error;
    }));
  }
  return trailPromises.get(id)!;
}

async function resolveTrail(id: string): Promise<Trail | undefined> {
  // Per-trail files are cache-busted by the version stored in each summary, so
  // a change to one trail only invalidates that trail's fetch.
  const summaries = await loadTrailSummaries();
  const summary = summaries.find((trail) => trail.id === id);
  if (!summary) return undefined;

  const url = `/trails/${encodeURIComponent(id)}.json${summary.version ? `?v=${summary.version}` : ''}`;
  const response = await fetch(url);
  if (response.status === 404) return undefined;
  if (!response.ok) {
    throw new Error(`Failed to load ${url} (${response.status})`);
  }
  return response.json() as Promise<Trail>;
}
