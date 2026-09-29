import { describe, it, expect, vi, afterEach } from 'vitest';

// We import the module dynamically so we can manipulate env vars before it loads
// But since the providerKey is evaluated at module load time, we'll test the
// exported function behavior and structure instead.

describe('tile-provider', () => {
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
  afterEach(() => vi.unstubAllEnvs());
  it('is enabled by default and still honours an explicit rollback', async () => {
    const { is3dTerrainEnabled } = await import('./tile-provider');
    // Enabled unless the build opts out — the feature must not need an env var
    // to reach production.
    expect(is3dTerrainEnabled()).toBe(true);
    vi.stubEnv('VITE_ENABLE_3D_TERRAIN', '');
    expect(is3dTerrainEnabled()).toBe(true);
    vi.stubEnv('VITE_ENABLE_3D_TERRAIN', 'false');
    expect(is3dTerrainEnabled()).toBe(false);
    vi.stubEnv('VITE_ENABLE_3D_TERRAIN', 'true');
    expect(is3dTerrainEnabled()).toBe(true);
  });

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
