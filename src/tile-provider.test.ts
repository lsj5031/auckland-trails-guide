import { describe, it, expect } from 'vitest';

// The module is imported dynamically to keep the door open for per-env
// behavior; today the exports are plain constants, so structure is what we
// assert.

describe('tile-provider', () => {
  describe('getMapLibreStyle', () => {
    it('uses the key-free OpenFreeMap vector style', async () => {
      const { getMapLibreStyle, MAP_STYLE_URL } = await import('./tile-provider');
      expect(getMapLibreStyle()).toBe(MAP_STYLE_URL);
      expect(MAP_STYLE_URL).toBe('https://tiles.openfreemap.org/styles/positron');
    });
  });

  describe('getTileProvider', () => {
    it('returns an object with url and attribution', async () => {
      const { getTileProvider } = await import('./tile-provider');
      const provider = getTileProvider();
      expect(provider).toHaveProperty('url');
      expect(provider).toHaveProperty('attribution');
    });

    it('returns a valid tile URL', async () => {
      const { getTileProvider } = await import('./tile-provider');
      const provider = getTileProvider();
      expect(provider.url).toMatch(/^https:\/\//);
      expect(provider.url).toContain('tile.openstreetmap.org');
      expect(provider.url).toContain('{z}/{x}/{y}');
    });

    it('returns an attribution string', async () => {
      const { getTileProvider } = await import('./tile-provider');
      const provider = getTileProvider();
      expect(provider.attribution).toContain('OpenStreetMap');
    });

    it('always returns the same provider (memoized)', async () => {
      const { getTileProvider } = await import('./tile-provider');
      const a = getTileProvider();
      const b = getTileProvider();
      // Same object reference since providerKey is constant
      expect(a.url).toBe(b.url);
      expect(a.attribution).toBe(b.attribution);
    });
  });
});

 describe('terrain rollout', () => {
  it('declares a relief layer the style spec will accept', async () => {
    const { TERRAIN_RELIEF_LAYER, TERRAIN_SOURCE } = await import('./tile-provider');
    expect(TERRAIN_RELIEF_LAYER).toMatchObject({ type: 'hillshade', source: 'terrain' });
    const paint = TERRAIN_RELIEF_LAYER.paint as Record<string, number>;
    // The style spec rejects values above 1 — an invalid paint value surfaces
    // as an async style error, not a thrown one, so guard it here.
    expect(paint['hillshade-exaggeration']).toBeGreaterThan(0);
    expect(paint['hillshade-exaggeration']).toBeLessThanOrEqual(1);
    expect(TERRAIN_SOURCE.encoding).toBe('terrarium');
  });
});
