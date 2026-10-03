import { describe, it, expect } from 'vitest';
import { filterAndSortTrails, trailMatchesFilters, trailMatchesSearch } from './trail-filters';
import { createMockTrail } from './__tests__/trail-helpers';

describe('trail-filters', () => {
  const trail = createMockTrail({
    name: 'Coastal Path',
    description: 'A scenic coastal walk.',
  });

  it('matches an empty search query', () => {
    expect(trailMatchesSearch(trail, '')).toBe(true);
    expect(trailMatchesSearch(trail, '   ')).toBe(true);
  });

  it('matches by name, case-insensitively', () => {
    expect(trailMatchesSearch(trail, 'coastal')).toBe(true);
    expect(trailMatchesSearch(trail, 'COASTAL PATH')).toBe(true);
  });

  it('matches by description', () => {
    expect(trailMatchesSearch(trail, 'scenic')).toBe(true);
  });

  it('does not match unrelated text', () => {
    expect(trailMatchesSearch(trail, 'forest')).toBe(false);
  });

  it('applies the family-biking filter', () => {
    const familyTrail = createMockTrail({ familyBiking: true });
    const walkingTrail = createMockTrail({ familyBiking: false });
    expect(trailMatchesFilters(familyTrail, true, '')).toBe(true);
    expect(trailMatchesFilters(walkingTrail, true, '')).toBe(false);
    expect(trailMatchesFilters(walkingTrail, false, '')).toBe(true);
  });

  it('combines filters and includes the duration boundary', () => {
    const trails = [
      createMockTrail({ id: 'boundary', name: 'Coast', familyBiking: true, difficulty: 'Easy', durationMinutes: 60 }),
      createMockTrail({ id: 'over', name: 'Coast', familyBiking: true, difficulty: 'Easy', durationMinutes: 61 }),
      createMockTrail({ id: 'hard', name: 'Coast', familyBiking: true, difficulty: 'Hard', durationMinutes: 40 }),
      createMockTrail({ id: 'walk', name: 'Coast', familyBiking: false, difficulty: 'Easy', durationMinutes: 40 }),
      createMockTrail({ id: 'inland', name: 'Forest', description: 'Bush walk', familyBiking: true, difficulty: 'Easy', durationMinutes: 40 }),
    ];
    expect(filterAndSortTrails(trails, { query: 'coast', familyBiking: true, difficulty: 'Easy', maxDuration: 60 }).map((t) => t.id)).toEqual(['boundary']);
  });

  it('sorts by distinct measures without mutating guide order', () => {
    const trails = [
      createMockTrail({ id: 'a', name: 'Zulu', durationMinutes: 30, distanceKm: 2 }),
      createMockTrail({ id: 'b', name: 'Alpha', durationMinutes: 60, distanceKm: 3 }),
      createMockTrail({ id: 'c', name: 'Bravo', durationMinutes: 30, distanceKm: 1 }),
    ];
    expect(filterAndSortTrails(trails, { sort: 'duration' }).map((t) => t.id)).toEqual(['a', 'c', 'b']);
    expect(filterAndSortTrails(trails, { sort: 'distance' }).map((t) => t.id)).toEqual(['c', 'a', 'b']);
    expect(filterAndSortTrails(trails, { sort: 'name' }).map((t) => t.id)).toEqual(['b', 'c', 'a']);
    expect(trails.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });
});
