export interface TileProvider {
  url: string;
  attribution: string;
}

const providers: Record<string, TileProvider> = {
  carto: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; <a href="https://carto.com/">Carto</a>',
  },
};

// Read tile provider from Vite env var; falls back to CartoDB
const providerKey: string = import.meta.env.VITE_TILE_PROVIDER ?? 'carto';

export function getTileProvider(): TileProvider {
  return providers[providerKey] ?? providers.carto;
}

/** Copyrights rendered by the MapLibre attribution control. */
const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors ' +
  '&copy; <a href="https://carto.com/">Carto</a>';

/** Subdomain-expanded Carto raster tiles (MapLibre has no {s} placeholder). */
const CARTO_TILES = ['a', 'b', 'c', 'd'].map(
  (s) => `https://${s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png`,
);

/**
 * Raster base-map style for MapLibre (plan D1: base-map imagery stays separate
 * from elevation data). The Leaflet tile provider's Carto endpoint is
 * expressed as a raster source.
 */
export function getMapLibreStyle(): StyleSpecificationLike {
  return {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: {
      basemap: {
        type: 'raster',
        tiles: CARTO_TILES,
        tileSize: 512,
        attribution: MAP_ATTRIBUTION,
        maxzoom: 19,
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f1ec' } },
      { id: 'basemap', type: 'raster', source: 'basemap' },
    ],
  };
}

/** Minimal local shape so the app does not need the maplibre-gl types at this level. */
export interface StyleSpecificationLike {
  version: 8;
  glyphs?: string;
  sources: Record<string, {
    type: string;
    tiles?: string[];
    url?: string;
    tileSize?: number;
    attribution?: string;
    maxzoom?: number;
    encoding?: string;
  }>;
  layers: unknown[];
}

/**
 * Terrain source for opt-in 3D, pinned from the Milestone B pilot (see
 * data/terrain-sources.json + docs/terrain-provider-decision.md). Terrarium
 * encoding: elevation = R*256 + G + B/256 - 32768. The hosted endpoint is a
 * free public tile service without an SLA — the failure drill in the map
 * component must therefore be real, not theoretical.
 */
export const TERRAIN_SOURCE = {
  type: 'raster-dem' as const,
  tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
  encoding: 'terrarium' as const,
  tileSize: 512,
  maxzoom: 16,
  attribution: '&copy; <a href="https://mapterhorn.com/attribution">Mapterhorn</a>',
};

/** Exaggeration 1.0 per the B5 decision — real scale, never stylised relief. */
export const TERRAIN_EXAGGERATION = 1.0;

/**
 * Rollout flag for opt-in 3D terrain (plan E3.3/E3.5). The per-route
 * eligibility stamp decides WHICH routes offer 3D; this flag decides whether
 * the app offers it at all. Rolling back to flat behaviour is a one-line env
 * change (VITE_ENABLE_3D_TERRAIN=false), not a code revert.
 */
export function is3dTerrainEnabled(): boolean {
  return import.meta.env.VITE_ENABLE_3D_TERRAIN !== 'false';
}

/**
 * Staged rollout (plan E3.3/E3.4): stage 1 enables 3D only on the
 * pilot-approved routes (stable-ground classes from the B5 decision);
 * expansion to the broader cross-check-eligible set happens when device
 * validation catches up. Override per build with VITE_3D_ROUTE_ALLOWLIST
 * (comma-separated ids); setting it to an empty value allows every
 * stamp-eligible route. The per-route data stamp remains the permanent gate.
 */
const STAGE_1_ROUTES = ['rangitoto-summit', 'westhaven-promenade'];

export function is3dRouteAllowed(id: string): boolean {
  const raw = import.meta.env.VITE_3D_ROUTE_ALLOWLIST;
  if (raw !== undefined && raw.trim() === '') return true;
  const list: string[] = raw
    ? raw.split(',').map((s: string) => s.trim()).filter(Boolean)
    : STAGE_1_ROUTES;
  return list.includes(id);
}

/**
 * WebGL capability probe. A flat MapLibre view is NOT a non-WebGL fallback
 * (plan D3): callers must offer the retained Leaflet map instead.
 * Returns false only for the two permanent outcomes (no context, context
 * creation failure). A context that reports lost signals permanent loss too —
 * recovery for transient loss is handled by the retry affordance, not here.
 */
export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    // A context can exist yet already be lost; checkSimulation is not exposed
    // pre-creation, so probe with a trivial draw that fails on a lost context.
    void gl.getParameter(gl.VERSION);
    const lost = (gl as WebGLRenderingContext).isContextLost();
    return !lost;
  } catch {
    return false;
  }
}
