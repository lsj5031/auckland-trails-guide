import { describe, it, expect } from 'vitest';
import { getAllTrails, getTrailById } from './trail-repository';

describe('trail-repository', () => {
  describe('getAllTrails', () => {
    it('returns an array of trails', () => {
      const trails = getAllTrails();
      expect(Array.isArray(trails)).toBe(true);
    });

    it('returns at least 10 trails', () => {
      const trails = getAllTrails();
      expect(trails.length).toBeGreaterThanOrEqual(10);
    });

    it('each trail has required fields', () => {
      const trails = getAllTrails();
      for (const trail of trails) {
        expect(trail.id).toBeTruthy();
        expect(trail.name).toBeTruthy();
        expect(trail.description).toBeTruthy();
        expect(typeof trail.durationMinutes).toBe('number');
        expect(typeof trail.distanceKm).toBe('number');
        expect(typeof trail.familyBiking).toBe('boolean');
        expect(['Easy', 'Moderate', 'Hard']).toContain(trail.difficulty);
        expect(trail.parking).toBeTruthy();
        expect(trail.parking.coordinate.lat).toBeTruthy();
        expect(trail.parking.coordinate.lng).toBeTruthy();
        expect(Array.isArray(trail.path)).toBe(true);
        expect(Array.isArray(trail.elevationProfile)).toBe(true);
      }
    });

    it('returns the same reference as the last call (singleton-like)', () => {
      const a = getAllTrails();
      const b = getAllTrails();
      expect(a).toBe(b);
    });
  });

  describe('getTrailById', () => {
    it('returns a trail by its id', () => {
      const trail = getTrailById('cornwall-park-loop');
      expect(trail).toBeTruthy();
      expect(trail!.name).toContain('Cornwall Park');
    });

    it('returns undefined for an unknown id', () => {
      const trail = getTrailById('non-existent-trail');
      expect(trail).toBeUndefined();
    });

    it('is case-sensitive', () => {
      const trail = getTrailById('Cornwall-Park-Loop');
      expect(trail).toBeUndefined();
    });

    it('works for every trail returned by getAllTrails', () => {
      const all = getAllTrails();
      for (const t of all) {
        const found = getTrailById(t.id);
        expect(found).toBe(t);
      }
    });
  });
});
