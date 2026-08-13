import { describe, it, expect } from 'vitest';
import { loadAllTrails, getTrailById, loadTrailSummaries } from './trail-repository';
import type { Coordinate, Trail } from './types';

function haversineKm(a: Coordinate, b: Coordinate) {
  const earthRadiusKm = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const lat1 = a.lat * Math.PI / 180;
  const lat2 = b.lat * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function pathDistanceKm(path: Coordinate[]) {
  return path.slice(1).reduce((total, point, index) => total + haversineKm(path[index], point), 0);
}

function parkingDistanceKm(trail: Trail) {
  return Math.min(...trail.path.map((point) => haversineKm(point, trail.parking.coordinate)));
}

describe('trail-repository', () => {
  describe('loadAllTrails', () => {
    it('returns an array of trails', async () => {
      const trails = await loadAllTrails();
      expect(Array.isArray(trails)).toBe(true);
    });

    it('returns at least 10 trails', async () => {
      const trails = await loadAllTrails();
      expect(trails.length).toBeGreaterThanOrEqual(10);
    });

    it('each trail has required fields', async () => {
      const trails = await loadAllTrails();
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

    it('memoizes the underlying promise', async () => {
      expect(loadAllTrails()).toBe(loadAllTrails());
      const trails = await loadAllTrails();
      expect(await loadAllTrails()).toBe(trails);
    });

    it('keeps route coordinates in the repository unchanged', async () => {
      const trails = await loadAllTrails();
      for (const trail of trails) {
        expect((await getTrailById(trail.id))?.path).toBe(trail.path);
      }
    });

    it('has geometry review metadata for every trail', async () => {
      const trails = await loadAllTrails();
      for (const trail of trails) {
        expect(trail.geometry).toBeTruthy();
        expect(['council', 'official-map-trace', 'osm', 'manual']).toContain(trail.geometry!.source);
        expect(['verified', 'partial', 'manual-review-needed']).toContain(trail.geometry!.quality);
        expect(trail.geometry!.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        // sourceIds can be empty for manual/GPX-sourced trails
        if (trail.geometry!.source !== 'manual') {
          expect(trail.geometry!.sourceIds.length).toBeGreaterThan(0);
        }
      }
    });

    it('keeps verified council route lengths close to displayed distances', async () => {
      const verifiedTrails = (await loadAllTrails()).filter((trail) => (
        trail.geometry?.source === 'council' && trail.geometry.quality === 'verified'
      ));
      expect(verifiedTrails.length).toBeGreaterThan(0);
      for (const trail of verifiedTrails) {
        const ratio = pathDistanceKm(trail.path) / trail.distanceKm;
        const matchesFull = ratio >= 0.8 && ratio <= 1.2;
        const matchesHalf = ratio >= 0.4 && ratio <= 0.6;
        expect(matchesFull || matchesHalf).toBe(true);
      }
    });

    it('has enough point density for accepted route geometry', async () => {
      const trails = await loadAllTrails();
      for (const trail of trails) {
        if (trail.geometry?.quality !== 'verified') continue;
        // Verified trails should have reasonable point density (≥10 pts/km after simplification)
        const ptsPerKm = trail.path.length / trail.distanceKm;
        expect(ptsPerKm).toBeGreaterThanOrEqual(10);
      }
    });

    it('starts or passes near the listed parking location', async () => {
      const trails = await loadAllTrails();
      for (const trail of trails) {
        if (trail.geometry?.quality !== 'verified') continue;
        if (/ferry|terminal/i.test(trail.parking.name + ' ' + trail.parking.description)) continue;
        expect(parkingDistanceKm(trail)).toBeLessThanOrEqual(1.25);
      }
    });
  });

  describe('loadTrailSummaries', () => {
    it('returns lightweight summaries matching the full trails', async () => {
      const [summaries, trails] = await Promise.all([loadTrailSummaries(), loadAllTrails()]);
      expect(summaries.length).toBe(trails.length);

      const byId = new Map(trails.map((trail) => [trail.id, trail]));
      for (const summary of summaries) {
        const trail = byId.get(summary.id);
        expect(trail).toBeTruthy();
        expect(summary.name).toBe(trail!.name);
        expect(summary.description).toBe(trail!.description);
        expect(summary.durationMinutes).toBe(trail!.durationMinutes);
        expect(summary.distanceKm).toBe(trail!.distanceKm);
        expect(summary.familyBiking).toBe(trail!.familyBiking);
        expect(summary.difficulty).toBe(trail!.difficulty);
        expect(summary.parking).toEqual(trail!.parking);
      }
    });

    it('memoizes the underlying promise', async () => {
      expect(loadTrailSummaries()).toBe(loadTrailSummaries());
      const summaries = await loadTrailSummaries();
      expect(await loadTrailSummaries()).toBe(summaries);
    });
  });

  describe('getTrailById', () => {
    it('returns a trail by its id', async () => {
      const trail = await getTrailById('cornwall-park-loop');
      expect(trail).toBeTruthy();
      expect(trail!.name).toContain('Cornwall Park');
    });

    it('returns undefined for an unknown id', async () => {
      const trail = await getTrailById('non-existent-trail');
      expect(trail).toBeUndefined();
    });

    it('is case-sensitive', async () => {
      const trail = await getTrailById('Cornwall-Park-Loop');
      expect(trail).toBeUndefined();
    });

    it('returns a trail for every id from loadAllTrails', async () => {
      const all = await loadAllTrails();
      for (const t of all) {
        const found = await getTrailById(t.id);
        expect(found).toBeTruthy();
        expect(found!.name).toBe(t.name);
      }
    });
  });
});
