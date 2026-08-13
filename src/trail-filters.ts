import type { TrailSummary } from './types';

/** Case-insensitive search across a trail's name and description. */
export function trailMatchesSearch(trail: TrailSummary, searchQuery: string): boolean {
  const query = searchQuery.toLowerCase().trim();
  if (!query) return true;
  return `${trail.name} ${trail.description}`.toLowerCase().includes(query);
}

/** A trail passes when it matches the active search and family-biking filter. */
export function trailMatchesFilters(
  trail: TrailSummary,
  filterFamilyBiking: boolean,
  searchQuery: string,
): boolean {
  return trailMatchesSearch(trail, searchQuery) && (!filterFamilyBiking || trail.familyBiking);
}
