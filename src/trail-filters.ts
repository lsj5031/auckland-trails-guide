import type { TrailSummary } from './types';

export type MaxDuration = 'all' | 60 | 90 | 120;
export type DifficultyFilter = 'all' | TrailSummary['difficulty'];
export type TrailSort = 'default' | 'duration' | 'distance' | 'name';

export interface TrailFilters {
  familyBiking?: boolean;
  query?: string;
  maxDuration?: MaxDuration;
  difficulty?: DifficultyFilter;
  sort?: TrailSort;
}

/** Normalize discovery values at the URL boundary; unknown values mean no restriction. */
export function normalizeDiscoveryFilters(values: {
  maxDuration?: unknown;
  difficulty?: unknown;
  sort?: unknown;
}): Required<Pick<TrailFilters, 'maxDuration' | 'difficulty' | 'sort'>> {
  const duration = Number(values.maxDuration);
  return {
    maxDuration: duration === 60 || duration === 90 || duration === 120 ? duration : 'all',
    difficulty: values.difficulty === 'Easy' || values.difficulty === 'Moderate' || values.difficulty === 'Hard'
      ? values.difficulty : 'all',
    sort: values.sort === 'duration' || values.sort === 'distance' || values.sort === 'name'
      ? values.sort : 'default',
  };
}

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

/** Shared list/map discovery logic. Filtering and stable sorting never mutate the input. */
export function filterAndSortTrails(summaries: TrailSummary[], filters: TrailFilters = {}): TrailSummary[] {
  const { maxDuration = 'all', difficulty = 'all', sort = 'default' } = filters;
  const matches = summaries.filter((trail) =>
    trailMatchesFilters(trail, filters.familyBiking ?? false, filters.query ?? '') &&
    (maxDuration === 'all' || trail.durationMinutes <= maxDuration) &&
    (difficulty === 'all' || trail.difficulty === difficulty),
  );
  if (sort === 'duration') matches.sort((a, b) => a.durationMinutes - b.durationMinutes);
  if (sort === 'distance') matches.sort((a, b) => a.distanceKm - b.distanceKm);
  if (sort === 'name') matches.sort((a, b) => a.name.localeCompare(b.name, 'en-NZ'));
  return matches;
}
