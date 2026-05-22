import type { Trail } from '../types';

export function createMockTrail(overrides: Partial<Trail> = {}): Trail {
  return {
    id: 'test-trail-1',
    name: 'Test Trail',
    description: 'A test trail for unit testing.',
    durationMinutes: 60,
    distanceKm: 3.0,
    familyBiking: true,
    difficulty: 'Easy',
    parking: {
      name: 'Test Parking',
      description: 'A test parking location.',
      coordinate: { lat: -36.85, lng: 174.77 },
    },
    path: [
      { lat: -36.85, lng: 174.77 },
      { lat: -36.86, lng: 174.78 },
      { lat: -36.85, lng: 174.79 },
    ],
    elevationProfile: [
      { distance: 0, elevation: 20 },
      { distance: 1.5, elevation: 50 },
      { distance: 3.0, elevation: 20 },
    ],
    ...overrides,
  };
}

export function createMockTrails(count: number = 3): Trail[] {
  const names = ['Coastal Path', 'Forest Loop', 'Summit Track'];
  const descriptions = [
    'A scenic coastal walk.',
    'A peaceful forest trail.',
    'A challenging summit climb.',
  ];

  return Array.from({ length: count }, (_, i) =>
    createMockTrail({
      id: `trail-${i + 1}`,
      name: names[i] ?? `Trail ${i + 1}`,
      description: descriptions[i] ?? `Description ${i + 1}`,
      familyBiking: i % 2 === 0,
      difficulty: i === 2 ? 'Moderate' : 'Easy',
      durationMinutes: 30 + i * 15,
      distanceKm: 1.5 + i * 0.8,
    }),
  );
}
