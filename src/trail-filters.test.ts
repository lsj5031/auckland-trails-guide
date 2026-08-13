import { describe, it, expect } from 'vitest';
import { trailMatchesFilters, trailMatchesSearch } from './trail-filters';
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
});
