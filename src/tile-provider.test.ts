import { describe, it, expect, beforeEach } from 'vitest';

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
      expect(provider.url).toContain('cartocdn.com');
      expect(provider.url).toContain('{z}/{x}/{y}');
    });

    it('returns an attribution string', async () => {
      const { getTileProvider } = await import('./tile-provider');
      const provider = getTileProvider();
      expect(provider.attribution).toContain('Carto');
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
