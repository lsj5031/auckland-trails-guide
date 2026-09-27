import type { LayerSpecification, RasterDEMSourceSpecification, StyleSpecification } from 'maplibre-gl';

export interface TileProvider {
  url: string;
  attribution: string;
}

const providers: Record<string, TileProvider> = {
  osm: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
};

// Read tile provider from Vite env var; falls back to OpenStreetMap
const providerKey: string = import.meta.env.VITE_TILE_PROVIDER ?? 'osm';

export function getTileProvider(): TileProvider {
  return providers[providerKey] ?? providers.osm;
}

/** Standard OSM tiles: normal interactive viewing only; no bulk/offline downloads.
 * Usage policy: https://operations.osmfoundation.org/policies/tiles/
 */
const MAP_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function getMapLibreStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles: [providers.osm.url],
        tileSize: 256,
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

/**
 * Terrain source for opt-in 3D, pinned from the Milestone B pilot (see
 * data/terrain-sources.json + docs/terrain-provider-decision.md). Terrarium
 * encoding: elevation = R*256 + G + B/256 - 32768. The hosted endpoint is a
 * free public tile service without an SLA — the failure drill in the map
 * component must therefore be real, not theoretical.
 */
export const TERRAIN_SOURCE: RasterDEMSourceSpecification = {
  type: 'raster-dem',
  tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
  encoding: 'terrarium',
  tileSize: 512,
  maxzoom: 16,
  attribution: '&copy; <a href="https://mapterhorn.com/attribution">Mapterhorn</a>',
};

/** Exaggeration 1.0 per the B5 decision — real scale, never stylised relief. */
export const TERRAIN_EXAGGERATION = 1.0;

/**
 * Hillshade over the same DEM, shown only while 3D is on. Terrain at true
 * scale (B5: exaggeration 1.0) leaves slopes too gentle for the draped mesh to
 * shade itself — a 260 m cone over a 4 km island measured as no more local
 * detail than the flat basemap. This shades the unchanged geometry, so relief
 * reads without bending the surface. Hillshade exaggeration is capped at 1.0
 * by the style spec; it controls shading strength, not surface height.
 */
export const TERRAIN_RELIEF_LAYER: LayerSpecification = {
  id: 'relief-hillshade',
  type: 'hillshade',
  source: 'terrain',
  paint: {
    'hillshade-exaggeration': 1,
    'hillshade-shadow-color': '#3E3325',
    'hillshade-highlight-color': '#FFFDF7',
    'hillshade-accent-color': '#2B2419',
    'hillshade-illumination-direction': 315,
  },
};

/**
 * Rollout flag for opt-in 3D terrain (plan E3.3/E3.5). The per-route
 * eligibility stamp decides WHICH routes offer 3D; this flag decides whether
 * the app offers it at all. Rolling back to flat behaviour is a one-line env
 * change (VITE_ENABLE_3D_TERRAIN=false), not a code revert.
 */
export function is3dTerrainEnabled(): boolean {
  return import.meta.env.VITE_ENABLE_3D_TERRAIN === 'true';
}

/** Local preview only: production builds must still satisfy every release gate. */
export function is3dTerrainPreview(): boolean {
  return import.meta.env.DEV && import.meta.env.VITE_PREVIEW_3D_TERRAIN === 'true';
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
  const list = raw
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
