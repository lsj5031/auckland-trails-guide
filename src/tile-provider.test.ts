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

 describe('aerial imagery (issue #1 pilot)', () => {
  it('points at the LINZ aerial XYZ endpoint as webp tiles', async () => {
    const { AERIAL_SOURCE } = await import('./tile-provider');
    expect(AERIAL_SOURCE.type).toBe('raster');
    const tiles = AERIAL_SOURCE.tiles as string[];
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatch(/^https:\/\/basemaps\.linz\.govt\.nz\/v1\/tiles\/aerial\//);
    expect(tiles[0]).toContain('{z}/{x}/{y}.webp');
    // Standard access is keyed: cache misses 400 without the api parameter.
    expect(tiles[0]).toContain('api=');
    expect(AERIAL_SOURCE.tileSize).toBe(256);
  });

  it('stays inside the served zoom range and carries the required attribution', async () => {
    const { AERIAL_SOURCE } = await import('./tile-provider');
    // LINZ serves Web Mercator to z22; maxzoom 21 mirrors the editor-layer-index
    // entry and keeps the source from requesting a level the tiler may reject.
    expect(AERIAL_SOURCE.maxzoom).toBe(21);
    expect(AERIAL_SOURCE.attribution).toContain('LINZ');
    expect(AERIAL_SOURCE.attribution).toContain('CC BY 4.0');
    expect(AERIAL_SOURCE.attribution).toContain('href=');
  });

  it('reserves ids that cannot collide with the terrain stack', async () => {
    const { AERIAL_SOURCE_ID, AERIAL_LAYER_ID } = await import('./tile-provider');
    expect(AERIAL_SOURCE_ID).not.toBe('terrain');
    expect(AERIAL_LAYER_ID).not.toBe('relief-hillshade');
    expect(AERIAL_LAYER_ID).not.toBe('relief-water-mask');
    expect(AERIAL_LAYER_ID).not.toBe('route-line');
    expect(AERIAL_LAYER_ID).not.toBe('route-outline');
  });
});
