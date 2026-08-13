/** Hash shown when the list view (no selected trail) is active. */
export const LIST_HASH = '#/';

/** Full view state encoded in the URL hash. */
export interface RouteState {
  trailId: string | null;
  familyBiking: boolean;
  query: string;
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Parse a trail id out of a `#/trail/<id>` hash, or null when the hash isn't a trail link. */
export function parseTrailIdFromHash(hash: string): string | null {
  const match = hash.match(/^#\/trail\/([^/?#]+)/);
  if (!match) return null;
  const id = safeDecode(match[1]);
  return id || null;
}

/** Hash for deep-linking to a specific trail. */
export function trailHashFor(trailId: string): string {
  return `#/trail/${encodeURIComponent(trailId)}`;
}

/** Parse the full view state (trail, family-biking filter, search) out of a hash. */
export function parseHash(hash: string): RouteState {
  const [path, queryString] = hash.split('?');
  const params = new URLSearchParams(queryString ?? '');
  return {
    trailId: parseTrailIdFromHash(path),
    familyBiking: params.get('family') === '1',
    query: params.get('q') ?? '',
  };
}

/** Hash representing the given view state, omitting default filter/query values. */
export function hashFor(state: RouteState): string {
  const base = state.trailId ? trailHashFor(state.trailId) : LIST_HASH;
  const params = new URLSearchParams();
  if (state.familyBiking) params.set('family', '1');
  if (state.query) params.set('q', state.query);
  const queryString = params.toString();
  return queryString ? `${base}?${queryString}` : base;
}
