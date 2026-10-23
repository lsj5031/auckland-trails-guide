import type { LayerSpecification, RasterDEMSourceSpecification } from 'maplibre-gl';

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

/**
 * The Leaflet route-audit tool still uses raster OSM tiles. Standard OSM
 * tiles: normal interactive viewing only; no bulk/offline downloads.
 * Usage policy: https://operations.osmfoundation.org/policies/tiles/
 */
export function getTileProvider(): TileProvider {
  return providers.osm;
}

/**
 * OpenFreeMap's public vector tiles: free, no registration or API key, and
 * commercial use allowed. Attribution is carried by the style and must stay
 * visible: OpenFreeMap © OpenMapTiles · Data from OpenStreetMap.
 *
 * The Positron style is the neutral base; MapLibreTrailMap re-themes its
 * layers to the field-guide palette after the style loads.
 */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

export function getMapLibreStyle(): string {
  return MAP_STYLE_URL;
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
    // Softer than the spec maximum so the drape keeps the field-guide greens
    // and creams instead of reading as a monochrome snow field at pitch 50.
    'hillshade-exaggeration': 0.55,
    'hillshade-shadow-color': '#6A5C47',
    'hillshade-highlight-color': '#F7ECD7',
    'hillshade-accent-color': '#3A3022',
    'hillshade-illumination-direction': 315,
  },
};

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
