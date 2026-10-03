import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadTrailSummaries, getTrailById } from './trail-repository';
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

/** Fetch every trail's geometry so data-quality assertions can run over the whole set. */
async function loadAllTrails(): Promise<Trail[]> {
  const summaries = await loadTrailSummaries();
  const trails = await Promise.all(summaries.map((summary) => getTrailById(summary.id)));
  return trails.filter((trail): trail is Trail => trail !== undefined);
}

describe('loading recovery', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.restoreAllMocks());

  it('retries summaries after a rejected request, including dependent trail loads', async () => {
    const repository = await import('./trail-repository');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
    const summariesRequest = repository.loadTrailSummaries();
    const trailRequest = repository.getTrailById('cornwall-park-loop');
    expect(repository.loadTrailSummaries()).toBe(summariesRequest);
    await expect(summariesRequest).rejects.toThrow('offline');
    await expect(trailRequest).rejects.toThrow('offline');

    expect((await repository.getTrailById('cornwall-park-loop'))?.id).toBe('cornwall-park-loop');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('retries a failed trail request and keeps successful data cached', async () => {
    const repository = await import('./trail-repository');
    await repository.loadTrailSummaries();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 503 }));
    const failed = repository.getTrailById('cornwall-park-loop');
    expect(repository.getTrailById('cornwall-park-loop')).toBe(failed);
    await expect(failed).rejects.toThrow('503');

    const retry = repository.getTrailById('cornwall-park-loop');
    expect((await retry)?.id).toBe('cornwall-park-loop');
    expect(repository.getTrailById('cornwall-park-loop')).toBe(retry);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('retries missing trail files instead of caching their absence', async () => {
    const repository = await import('./trail-repository');
    await repository.loadTrailSummaries();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(repository.getTrailById('cornwall-park-loop')).resolves.toBeUndefined();
    expect((await repository.getTrailById('cornwall-park-loop'))?.id).toBe('cornwall-park-loop');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe('trail-repository', () => {
  describe('loadTrailSummaries', () => {
    it('returns an array of lightweight summaries', async () => {
      const summaries = await loadTrailSummaries();
      expect(Array.isArray(summaries)).toBe(true);
      expect(summaries.length).toBeGreaterThanOrEqual(10);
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

    it('memoizes the per-trail promise', async () => {
      expect(getTrailById('cornwall-park-loop')).toBe(getTrailById('cornwall-park-loop'));
      const trail = await getTrailById('cornwall-park-loop');
      expect(await getTrailById('cornwall-park-loop')).toBe(trail);
    });

    it('returns a trail for every summary id', async () => {
      const summaries = await loadTrailSummaries();
      for (const summary of summaries) {
        const found = await getTrailById(summary.id);
        expect(found).toBeTruthy();
        expect(found!.name).toBe(summary.name);
      }
    });
  });

  describe('full trail data', () => {
    it('every trail has required fields', async () => {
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

    it('matches the lightweight summaries', async () => {
      const summaries = await loadTrailSummaries();
      const trails = await loadAllTrails();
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
});
