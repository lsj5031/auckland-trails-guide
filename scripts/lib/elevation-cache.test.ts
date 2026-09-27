import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// In-memory disk allows fresh-module cache tests without touching developer caches.
const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('node:fs', () => ({ default: {
  mkdirSync: vi.fn(),
  existsSync: () => true,
  readdirSync: (dir: string) => [...disk.keys()].filter(k => k.startsWith(`${dir}/`)).map(k => k.slice(dir.length + 1)),
  readFileSync: (file: string) => disk.get(file),
  writeFileSync: (file: string, value: string) => disk.set(file, value),
} }));
afterEach(() => { vi.unstubAllGlobals(); disk.clear(); vi.resetModules(); });

describe('elevation cache round trips', () => {
  for (const reference of [false, true]) {
    it(`reuses ${reference ? 'reference' : 'primary'} heights in memory and after reload`, async () => {
      const points = [{ lat: -36.81234, lng: 174.71234 }, { lat: -36.81235, lng: 174.71235 }];
      const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'OK', results: points.map((location, i) => ({ location, elevation: i ? null : 0 })) }) });
      vi.stubGlobal('fetch', fetch);
      const load = async () => reference
        ? (await import('./elevation-crosscheck.mjs')).fetchReferenceElevations
        : (await import('./elevation.mjs')).fetchElevations;
      const get = await load();
      expect(await get(points)).toEqual([0, null]);
      expect(await get(points)).toEqual([0, null]);
      expect(fetch).toHaveBeenCalledTimes(1);
      vi.resetModules();
      expect(await (await load())(points)).toEqual([0, null]);
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  }
});

describe('measured gap fills', () => {
  const GAP_FILLS_FILE = path.join(import.meta.dirname, '..', '..', 'data', 'elevation-gap-fills.json');

  it('fills only no-data cells and counts them; unfilled cells stay no-data', async () => {
    const { applyMeasuredGapFills, quantisedCoord } = await import('./elevation.mjs');
    const pts = [
      { lat: -36.81234, lng: 174.71234 }, // measured -> 3
      { lat: -36.81235, lng: 174.71235 }, // no-data, no fill -> stays null
      { lat: -36.81236, lng: 174.71236 }, // already measured -> untouched
    ];
    const fills = new Map([[quantisedCoord(pts[0].lat, pts[0].lng), 3]]);
    const result = applyMeasuredGapFills(pts, [null, null, 12], fills);
    expect(result.elevations).toEqual([3, null, 12]);
    expect(result.gapSamples).toBe(1);
  });

  it('reads the committed fill table, and treats a missing table as no fills', async () => {
    disk.set(GAP_FILLS_FILE, JSON.stringify({ entries: { '-36.81234,174.71234': { elev: 3, survey: 'auckland-part-1_2024' } } }));
    let mod = await import('./elevation.mjs');
    expect(mod.loadMeasuredGapFills().get('-36.81234,174.71234')).toBe(3);
    vi.resetModules();
    disk.delete(GAP_FILLS_FILE);
    mod = await import('./elevation.mjs');
    expect(mod.loadMeasuredGapFills().size).toBe(0);
  });
});
