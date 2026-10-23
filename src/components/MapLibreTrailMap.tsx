import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MlMap,
  Marker,
  LngLatBounds,
  setWorkerUrl,
  getWorkerUrl,
} from 'maplibre-gl';
// Vite bundles the worker (with its shared-chunk imports) and returns the
// emitted asset URL; maplibre-gl v6 loads its tile/DEM worker as a module
// Worker and needs this under Vite in both dev and production.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

// Must run before any Map instance is created (module top level).
if (getWorkerUrl() !== maplibreWorkerUrl) {
  setWorkerUrl(maplibreWorkerUrl);
}
import type { GeoJSONSource, JumpToOptions, PaddingOptions } from 'maplibre-gl';
import { AlertTriangle, Compass, Minus, Mountain, Plus, RotateCcw } from 'lucide-react';
import type { Trail, TrailSummary } from '../types';
import { getMapLibreStyle, TERRAIN_SOURCE, TERRAIN_RELIEF_LAYER, TERRAIN_EXAGGERATION } from '../tile-provider';
import { trailMatchesFilters } from '../trail-filters';
import { clusterMapPoints } from '../map-clustering';
import type { MapCluster, MapPoint } from '../map-clustering';
import { createClusterIconHtml, createCustomIconHtml, handleMarkerKeydown } from './map-marker-icon';
import type { TrailMapProps } from './Map';

/** Minimal local GeoJSON shape for the route source. */
interface RouteCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: Record<string, never>;
    geometry: { type: 'LineString'; coordinates: [number, number][] };
  }[];
}

const EMPTY_COLLECTION: RouteCollection = { type: 'FeatureCollection', features: [] };

function routeCollection(trail: Trail | null): RouteCollection {
  if (!trail || trail.path.length === 0) return EMPTY_COLLECTION;
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: trail.path.map((p) => [p.lng, p.lat]) },
    }],
  };
}

function lngLatPts(trail: Trail): [number, number][] {
  return trail.path.map((p) => [p.lng, p.lat]);
}

/** Marker clustering radius in screen pixels. */
const CLUSTER_RADIUS_PX = 44;
const CLUSTER_MAX_ZOOM = 15;

/** Project a trailhead into screen space. Tests without `project` fall back to singles. */
function projectTrailhead(summary: TrailSummary, map: MlMap): MapPoint<TrailSummary> | null {
  if (typeof map.project !== 'function') return null;
  try {
    const { lng, lat } = summary.parking.coordinate;
    const point = map.project([lng, lat]);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    return { item: summary, x: point.x, y: point.y, lng, lat };
  } catch {
    return null;
  }
}

/** Reduced motion is read once per mount; live preference changes reload the page. */
function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** FlyToOptions extends JumpToOptions, so one type serves both motions. */
function moveCamera(map: MlMap, options: JumpToOptions, reducedMotion: boolean): void {
  if (reducedMotion) map.jumpTo(options);
  else map.flyTo(options);
}

/** Panels are outside the map; reserve only a bounded margin inside its container. */
function fitPadding(map: MlMap): PaddingOptions {
  const { clientWidth, clientHeight } = map.getContainer();
  const horizontal = Math.min(80, clientWidth * 0.15);
  const vertical = Math.min(80, clientHeight * 0.15);
  return { top: vertical, bottom: vertical, left: horizontal, right: horizontal };
}

/** Run once the style is ready (sources/layers need it; camera math does not). */
function whenStyleReady(map: MlMap, fn: () => void): () => void {
  if (map.isStyleLoaded()) fn();
  else map.once('load', fn);
  return () => { map.off('load', fn); };
}

const BASEMAP_THEME = {
  background: '#f2ecdf',
  water: '#aec8c2',
  waterway: '#9fbab2',
  park: '#d8e3c6',
  wood: '#c2d3ab',
  residential: '#e9e1d1',
  building: '#e3dac9',
  buildingOutline: '#d1c6b0',
  roadCasing: '#c6b99f',
  road: '#fffdf7',
  path: '#c7b99f',
  rail: '#b9ad96',
  railDash: '#f8f2e5',
  boundary: '#a99d85',
  label: '#3d493b',
  labelHalo: '#f2ecdf',
  waterLabel: '#47645c',
  roadLabel: '#626d5c',
  placeLabel: '#364335',
} as const;

/**
 * Re-theme OpenFreeMap Positron to the field-guide palette. The hosted style
 * is deliberately used as the base (so labels, glyphs and shields keep
 * working), then this pass replaces its cool greys with warm paper, sage and
 * moss, and removes POI/housenumber/transport clutter. Failures are cosmetic:
 * if a future style renames a layer, the map keeps working in its base colours.
 */
function applyBasemapTheme(map: MlMap): void {
  if (typeof map.getStyle !== 'function') return;
  const layers = map.getStyle()?.layers ?? [];

  for (const layer of layers) {
    try {
      const sourceLayer = 'source-layer' in layer ? layer['source-layer'] : undefined;
      const id = layer.id;

      if (layer.type === 'symbol') {
        if (
          sourceLayer === 'poi'
          || sourceLayer === 'housenumber'
          || sourceLayer === 'transit'
          || sourceLayer === 'aerodrome_label'
          || id === 'airport'
          || id.startsWith('highway-shield')
          || id === 'road_shield_us'
        ) {
          map.setLayoutProperty(id, 'visibility', 'none');
          continue;
        }
        const labelColor = sourceLayer === 'water_name' || sourceLayer === 'waterway'
          ? BASEMAP_THEME.waterLabel
          : sourceLayer === 'transportation_name'
            ? BASEMAP_THEME.roadLabel
            : sourceLayer === 'place'
              ? BASEMAP_THEME.placeLabel
              : BASEMAP_THEME.label;
        map.setPaintProperty(id, 'text-color', labelColor);
        map.setPaintProperty(id, 'text-halo-color', BASEMAP_THEME.labelHalo);
        map.setPaintProperty(id, 'text-halo-width', 1.2);
        map.setPaintProperty(id, 'text-halo-blur', 0.15);
        continue;
      }

      if (id.startsWith('aeroway')) {
        map.setLayoutProperty(id, 'visibility', 'none');
        continue;
      }

      if (layer.type === 'background') {
        map.setPaintProperty(id, 'background-color', BASEMAP_THEME.background);
        continue;
      }

      if (layer.type === 'fill') {
        if (id === 'water') map.setPaintProperty(id, 'fill-color', BASEMAP_THEME.water);
        else if (id === 'park') map.setPaintProperty(id, 'fill-color', BASEMAP_THEME.park);
        else if (id === 'landcover_wood') map.setPaintProperty(id, 'fill-color', BASEMAP_THEME.wood);
        else if (id === 'landuse_residential') map.setPaintProperty(id, 'fill-color', BASEMAP_THEME.residential);
        else if (id === 'building') {
          map.setPaintProperty(id, 'fill-color', BASEMAP_THEME.building);
          map.setPaintProperty(id, 'fill-outline-color', BASEMAP_THEME.buildingOutline);
        } else if (id === 'road_area_pier') {
          map.setPaintProperty(id, 'fill-color', BASEMAP_THEME.road);
        }
        continue;
      }

      if (layer.type === 'line') {
        if (id === 'waterway') map.setPaintProperty(id, 'line-color', BASEMAP_THEME.waterway);
        else if (id.includes('casing')) map.setPaintProperty(id, 'line-color', BASEMAP_THEME.roadCasing);
        else if (id.startsWith('railway')) map.setPaintProperty(id, 'line-color', id.includes('dashline') ? BASEMAP_THEME.railDash : BASEMAP_THEME.rail);
        else if (id.startsWith('boundary')) map.setPaintProperty(id, 'line-color', BASEMAP_THEME.boundary);
        else if (id === 'highway_path') map.setPaintProperty(id, 'line-color', BASEMAP_THEME.path);
        else map.setPaintProperty(id, 'line-color', BASEMAP_THEME.road);
        continue;
      }
    } catch {
      // A renamed/removed layer must never block the map from finishing setup.
    }
  }
}

/** Longest the camera waits flat for DEM data before pitching anyway. */
const TERRAIN_SETTLE_TIMEOUT_MS = 4000;

/**
 * The DEM also carries bathymetry. Shaded sea floor reads as phantom land and
 * exposes the DEM tile seams as hard wedges across open water, so the draped
 * water polygons are repainted flat above the shade.
 */
const TERRAIN_WATER_MASK_ID = 'relief-water-mask';

/** Shade the draped surface so real relief reads at exaggeration 1.0. */
function addReliefShading(map: MlMap): void {
  if (map.getLayer(TERRAIN_RELIEF_LAYER.id)) return;
  const before = map.getLayer('route-outline') ? 'route-outline' : undefined;
  map.addLayer(TERRAIN_RELIEF_LAYER, before);

  const water = map.getStyle()?.layers?.find((layer) => layer.id === 'water');
  if (water && 'source' in water && water.source) {
    try {
      map.addLayer({
        id: TERRAIN_WATER_MASK_ID,
        type: 'fill',
        source: water.source,
        'source-layer': water['source-layer'],
        paint: { 'fill-color': BASEMAP_THEME.water },
      }, before);
    } catch {
      // A style without a flat water fill just keeps the shaded sea floor.
    }
  }
}

function removeReliefShading(map: MlMap): void {
  if (map.getLayer(TERRAIN_WATER_MASK_ID)) map.removeLayer(TERRAIN_WATER_MASK_ID);
  if (map.getLayer(TERRAIN_RELIEF_LAYER.id)) map.removeLayer(TERRAIN_RELIEF_LAYER.id);
}

export default function MapLibreTrailMap({
  summaries,
  activeTrail,
  activeTrailId,
  onTrailSelect,
  filterFamilyBiking,
  searchQuery,
}: TrailMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const selectRef = useRef(onTrailSelect);
  selectRef.current = onTrailSelect;

  const reducedMotion = useMemo(prefersReducedMotion, []);

  const [mode3d, setMode3d] = useState(false);
  const [terrainState, setTerrainState] = useState<'idle' | 'loading' | 'ok' | 'failed'>('idle');
  const [terrainError, setTerrainError] = useState('');
  const [webglLost, setWebglLost] = useState(false);
  const [mapKey, setMapKey] = useState(0);

  // Latest values for map-event callbacks without re-initialising the map.
  const latestRef = useRef({ summaries, activeTrail, activeTrailId, filterFamilyBiking, searchQuery, reducedMotion });
  latestRef.current = { summaries, activeTrail, activeTrailId, filterFamilyBiking, searchQuery, reducedMotion };

  const markersRef = useRef<Marker[]>([]);
  const terrainRunRef = useRef(0);

  // ── Map lifecycle (StrictMode-safe: every effect cleans up fully) ──
  useEffect(() => {
    const container = containerRef.current;
    if (webglLost || !container) return undefined;

    const map = new MlMap({
      container,
      style: getMapLibreStyle(),
      center: [174.77, -36.85],
      zoom: 11,
    });
    mapRef.current = map;

    const onContextLost = () => {
      setMode3d(false);
      setTerrainState('idle');
      setTerrainError('');
      setWebglLost(true);
    };
    map.on('webglcontextlost', onContextLost);
    const onError = (e: unknown) => {
      // Terrain/DEM tile failures flip the retryable drill; a single bad
      // basemap tile is non-fatal and must not take the map down. Match the
      // terrain source by id, and by wording specific to terrain failures —
      // the previous /dem/ test also matched unrelated layer ids such as
      // "demo-layer" and would kill 3D over an unrelated style error.
      const msg = String((e as { error?: { message?: string } })?.error?.message ?? '');
      if ((e as { sourceId?: string })?.sourceId === 'terrain'
        || /terrain|mapterhorn|terrarium|raster-dem/i.test(msg)) {
        map.setTerrain(null);
        removeReliefShading(map);
        map.jumpTo({ pitch: 0 });
        setMode3d(false);
        setTerrainError(msg || 'The terrain tile request failed.');
        setTerrainState('failed');
      }
    };
    map.on('error', onError);

    const onStyleReady = () => {
      applyBasemapTheme(map);
      map.addSource('route', { type: 'geojson', data: routeCollection(latestRef.current.activeTrail) });
      map.addLayer({
        id: 'route-outline',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#fbf9f3',
          'line-width': 9,
          'line-opacity': 0.95,
        },
      });
      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#d95c2b',
          'line-width': 4,
          'line-opacity': 1,
        },
      });
      map.on('click', 'route-line', () => {
        const t = latestRef.current.activeTrail;
        if (t) selectRef.current(t.id);
      });
      map.on('mouseenter', 'route-line', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'route-line', () => { map.getCanvas().style.cursor = ''; });

      // The route source may have missed prop updates that arrived pre-load.
      const source = map.getSource('route') as GeoJSONSource | undefined;
      source?.setData(routeCollection(latestRef.current.activeTrail));
    };

    // Wait for style readiness before installing sources (plan D1).
    const cancelStyleReady = whenStyleReady(map, onStyleReady);

    return () => {
      cancelStyleReady();
      map.off('webglcontextlost', onContextLost);
      map.off('error', onError);
      for (const el of markersRef.current) el.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [mapKey, webglLost]);

  // ── Route data updates (never move the camera) ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenStyleReady(map, () => {
      const source = map.getSource('route') as GeoJSONSource | undefined;
      source?.setData(routeCollection(activeTrail));
    });
  }, [activeTrail, mapKey, webglLost]);

  // ── Parking markers: DOM elements so they stay keyboard operable ──
  // In overview mode nearby trailheads collapse into a single cluster marker
  // that zooms in on activation. A selected trail always gets its own marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;

    const visible = summaries.filter((summary) => trailMatchesFilters(summary, filterFamilyBiking, searchQuery));

    // The ref is the single source of truth: both this effect and the map
    // lifecycle effect can clear markers, and the second pass must see none.
    const clearMarkers = () => {
      const markers = markersRef.current;
      markersRef.current = [];
      for (const marker of markers) marker.remove();
    };

    const appendMarker = (element: HTMLElement, lng: number, lat: number) => {
      const marker = new Marker({ element })
        .setLngLat([lng, lat])
        .addTo(map);
      markersRef.current.push(marker);
    };

    const addTrailMarker = (summary: TrailSummary, isActive: boolean) => {
      const element = document.createElement('div');
      element.innerHTML = createCustomIconHtml(isActive, summary.name);
      const button = element.firstElementChild as HTMLElement | null;
      if (button) {
        const select = () => selectRef.current(summary.id);
        button.addEventListener('click', select);
        button.addEventListener('keydown', (event) => {
          handleMarkerKeydown(
            { originalEvent: { key: event.key, preventDefault: () => event.preventDefault() } },
            select,
          );
        });
      }
      appendMarker(element, summary.parking.coordinate.lng, summary.parking.coordinate.lat);
    };

    const addClusterMarker = (cluster: MapCluster<TrailSummary>) => {
      const element = document.createElement('div');
      element.innerHTML = createClusterIconHtml(cluster.items.length);
      const button = element.firstElementChild as HTMLElement | null;
      if (button) {
        const zoomToCluster = () => {
          const currentZoom = typeof map.getZoom === 'function' ? map.getZoom() : 11;
          const camera = {
            center: [cluster.lng, cluster.lat] as [number, number],
            zoom: Math.min(currentZoom + 2, CLUSTER_MAX_ZOOM),
          };
          if (latestRef.current.reducedMotion) map.jumpTo(camera);
          else map.easeTo({ ...camera, duration: 600 });
        };
        button.addEventListener('click', zoomToCluster);
        button.addEventListener('keydown', (event) => {
          handleMarkerKeydown(
            { originalEvent: { key: event.key, preventDefault: () => event.preventDefault() } },
            zoomToCluster,
          );
        });
      }
      appendMarker(element, cluster.lng, cluster.lat);
    };

    const renderMarkers = () => {
      clearMarkers();

      if (activeTrailId) {
        const active = visible.find((summary) => summary.id === activeTrailId);
        if (active) addTrailMarker(active, true);
        return;
      }

      const projected = visible.map((summary) => projectTrailhead(summary, map));
      if (projected.some((point) => point === null)) {
        // Fallback for renderers without screen projection (and unit tests):
        // every trailhead stays individually reachable.
        for (const summary of visible) addTrailMarker(summary, false);
        return;
      }

      for (const cluster of clusterMapPoints(projected as MapPoint<TrailSummary>[], CLUSTER_RADIUS_PX)) {
        if (cluster.items.length === 1) addTrailMarker(cluster.items[0].item, false);
        else addClusterMarker(cluster);
      }
    };

    renderMarkers();
    map.on('moveend', renderMarkers);
    map.on('resize', renderMarkers);

    return () => {
      if (mapRef.current === map) {
        map.off('moveend', renderMarkers);
        map.off('resize', renderMarkers);
      }
      clearMarkers();
    };
  }, [summaries, activeTrailId, filterFamilyBiking, searchQuery, mapKey]);

  // ── Reframe on deliberate selection/filter changes only ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (activeTrailId) {
      // Wait for the selected trail's geometry (deep link: it arrives later)
      // before framing the route, matching the Leaflet behavior.
      if (!activeTrail || activeTrail.path.length === 0) return;
      frameRoute(map, activeTrail, reducedMotion);
      return;
    }
    frameTrailheads(map, { summaries, filterFamilyBiking, searchQuery, reducedMotion });
  }, [activeTrailId, activeTrail, filterFamilyBiking, searchQuery, reducedMotion, summaries, mapKey]);

  // ── 3D terrain (plan B5/D2: exaggeration 1.0) ──
  // terrain3d.eligible (stamped from scripts/lib/terrain3d-approvals.mjs) is
  // the only gate: no feature flag, no allowlist.
  const terrain3dEligible = !!activeTrail && (activeTrail.terrain3d?.eligible ?? false);
  useEffect(() => {
    const map = mapRef.current;
    if (!mode3d || !map) return;
    // Lets a deferred 2D teardown see whether a newer 3D run took the map:
    // React runs the next effect body only after this cleanup has returned.
    const token = ++terrainRunRef.current;
    // terrainState is already 'loading': the handlers that raise mode3d set
    // it, and this effect only transitions loading→ok/failed asynchronously.
    let cancelled = false;
    let settled = false;
    let settleTimer: number | undefined;
    let onFirstTile: ((event: unknown) => void) | undefined;
    const rm = latestRef.current.reducedMotion;
    // Read at call time: a newer 3D run bumps the token, which cancels this
    // run's deferred teardown.
    const superseded = () => terrainRunRef.current !== token;

    const enable = () => {
      if (cancelled) return;
      try {
        if (!map.getSource('terrain')) {
          map.addSource('terrain', TERRAIN_SOURCE);
        }
        map.setTerrain({ source: 'terrain', exaggeration: TERRAIN_EXAGGERATION });
        if (cancelled) return;
        // Shading is cosmetic: if it fails, keep the pitched terrain rather
        // than dropping the whole view to flat.
        try { addReliefShading(map); } catch { /* terrain still renders */ }
      } catch (error) {
        if (!cancelled) {
          map.setTerrain(null);
          removeReliefShading(map);
          map.jumpTo({ pitch: 0 });
          setMode3d(false);
          setTerrainError(error instanceof Error ? error.message : String(error));
          setTerrainState('failed');
        }
        return;
      }

      // Pitch only once there is elevation data to reveal. Before it, the
      // camera lands on an empty plane and the view reads as a hang (measured:
      // pitch settled at +638 ms, first DEM tile at +3127 ms on a 3 s/tile
      // connection). The relief shade appearing on the flat map meanwhile is
      // the progress signal; the timeout keeps a dead endpoint from hanging.
      const reveal = () => {
        if (cancelled || settled) return;
        settled = true;
        window.clearTimeout(settleTimer);
        if (onFirstTile) map.off('sourcedata', onFirstTile);
        setTerrainState('ok');
        // Visual-context pitch, tuned ~50° per plan D2.
        if (rm) map.jumpTo({ pitch: 50 });
        else map.easeTo({ pitch: 50, duration: 600 });
      };
      onFirstTile = (event: unknown) => {
        const data = event as { sourceId?: string; tile?: unknown };
        if (data.sourceId === 'terrain' && data.tile) reveal();
      };

      if (map.isSourceLoaded('terrain')) reveal();
      else {
        map.on('sourcedata', onFirstTile);
        settleTimer = window.setTimeout(reveal, TERRAIN_SETTLE_TIMEOUT_MS);
      }
    };

    // The source needs style readiness; DEM tile failures surface via the
    // map 'error' handler and flip the retryable drill.
    const cancelStyleReady = whenStyleReady(map, enable);

    return () => {
      cancelled = true;
      cancelStyleReady();
      window.clearTimeout(settleTimer);
      if (onFirstTile) map.off('sourcedata', onFirstTile);
      if (mapRef.current !== map) return;
      const dropTerrain = () => {
        try {
          map.setTerrain(null);
          removeReliefShading(map);
        } catch { /* style/context may already be gone during unmount */ }
      };
      if (rm || map.getPitch() === 0) {
        try { if (map.getPitch() !== 0) map.jumpTo({ pitch: 0 }); } catch { /* gone */ }
        dropTerrain();
        return;
      }
      // Land the camera first: removing terrain mid-pitch flattens the surface
      // in one frame while still looking down at it.
      try {
        map.easeTo({ pitch: 0, duration: 400 });
        window.setTimeout(() => {
          if (superseded() || mapRef.current !== map) return;
          dropTerrain();
        }, 400);
      } catch {
        dropTerrain();
      }
    };
  }, [mode3d, mapKey]);

  // A new selection always starts flat (plan D2: 3D is a deliberate opt-in).
  // Reset during render — no extra effect, no cascading render.
  const [lastTrailId, setLastTrailId] = useState(activeTrailId);
  if (lastTrailId !== activeTrailId) {
    setLastTrailId(activeTrailId);
    if (mode3d || terrainState !== 'idle') {
      setMode3d(false);
      setTerrainState('idle');
    }
  }

  // ── Camera helpers ──
  function frameRoute(map: MlMap, trail: Trail, rm: boolean) {
    const pts = lngLatPts(trail);
    if (pts.length === 0) return;
    const b = new LngLatBounds(pts[0], pts[0]);
    for (const p of pts) b.extend(p);
    const cam = map.cameraForBounds(b, { padding: fitPadding(map) });
    if (!cam || cam.center === undefined || cam.zoom === undefined) return;
    moveCamera(map, { center: cam.center, zoom: cam.zoom, bearing: cam.bearing }, rm);
  }

  function frameTrailheads(
    map: MlMap,
    ctx: { summaries: TrailSummary[]; filterFamilyBiking: boolean; searchQuery: string; reducedMotion: boolean },
  ) {
    const pts: [number, number][] = [];
    for (const s of ctx.summaries) {
      if (!trailMatchesFilters(s, ctx.filterFamilyBiking, ctx.searchQuery)) continue;
      pts.push([s.parking.coordinate.lng, s.parking.coordinate.lat]);
    }
    if (pts.length === 0) return;
    const b = new LngLatBounds(pts[0], pts[0]);
    for (const p of pts) b.extend(p);
    const cam = map.cameraForBounds(b, {
      padding: fitPadding(map),
      maxZoom: ctx.searchQuery || ctx.filterFamilyBiking ? 13 : 11,
    });
    if (!cam || cam.center === undefined || cam.zoom === undefined) return;
    moveCamera(map, { center: cam.center, zoom: cam.zoom, bearing: cam.bearing }, ctx.reducedMotion);
  }

  // ── Control handlers ──
  const handleToggle3d = () => {
    if (mode3d) {
      setMode3d(false);
      setTerrainState('idle');
    } else {
      setMode3d(true);
      setTerrainState('loading');
    }
  };

  const handleRetryTerrain = () => {
    if (!terrain3dEligible) return;
    const map = mapRef.current;
    // A layer still referencing the source would make removeSource throw.
    if (map) removeReliefShading(map);
    if (map?.getSource('terrain')) map.removeSource('terrain');
    setTerrainError('');
    setTerrainState('loading');
    setMode3d(true);
  };

  const handleWebglRetry = () => {
    // Full remount re-creates the WebGL context; the probe at dispatcher level
    // already ruled out "never had WebGL", so a remount is the right recovery.
    setWebglLost(false);
    setMapKey((k) => k + 1);
  };

  if (webglLost) {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-parchment-base px-6 text-center">
        <div className="topo pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div className="reveal relative max-w-sm">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-subtle-ash bg-clean-canvas text-charcoal-accent">
            <Mountain className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-5 font-display text-[30px] leading-none tracking-[-0.02em] text-midnight-ink">3D map unavailable</p>
          <p className="mt-3 text-[12.5px] leading-[1.6] text-charcoal-accent">
            The map renderer lost its graphics context. Use the trail list to
            browse routes, distances, and parking details, or try the map again.
          </p>
          <button
            type="button"
            onClick={handleWebglRetry}
            className="mt-5 inline-flex min-h-10 items-center rounded-full border border-charcoal-accent px-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-midnight-ink transition-colors hover:bg-midnight-ink hover:text-clean-canvas"
          >
            Try the map again
          </button>
        </div>
      </div>
    );
  }

  const toggleLabel = mode3d ? 'Switch to flat 2D map' : 'Switch to 3D terrain view';
  const controlClass = 'grid h-10 w-10 place-items-center text-midnight-ink transition-colors hover:bg-parchment-base focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sunset-orange disabled:opacity-40';

  return (
    <div className="relative h-full w-full flex-1 overflow-hidden bg-[#f2ecdf]">
      <div key={mapKey} ref={containerRef} className="w-full h-full" style={{ zIndex: 0 }} />

      {/* Paper-toned edge shading gives the basemap a printed atlas quality. */}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{ boxShadow: 'inset 0 0 130px rgba(23, 32, 26, 0.16), inset 0 0 24px rgba(23, 32, 26, 0.06)' }}
        aria-hidden="true"
      />

      {/* Editorial map index card */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 hidden md:block">
        <div className="reveal rounded-xl border border-white/70 bg-parchment-base/85 px-4 py-3 shadow-[0_18px_50px_-28px_rgba(23,32,26,0.55)] backdrop-blur-md">
          <p className="flex items-center gap-1.5 font-mono text-[7.5px] uppercase tracking-[0.2em] text-charcoal-accent">
            <span className="h-1 w-1 rounded-full bg-sunset-orange" aria-hidden="true" />
            Trail atlas · Auckland
          </p>
          <p className="mt-1.5 flex items-baseline gap-1.5">
            <span className="font-display text-[26px] leading-none tracking-[-0.02em] text-midnight-ink">
              {activeTrailId ? (activeTrail ? activeTrail.distanceKm.toFixed(1) : '01') : String(summaries.length).padStart(2, '0')}
            </span>
            <span className="font-mono text-[7.5px] uppercase tracking-[0.14em] text-charcoal-accent/80">
              {activeTrailId ? 'km in focus' : summaries.length === 0 ? 'no trailheads' : 'trailheads'}
            </span>
          </p>
          <p className="mt-1.5 text-[9px] leading-[1.4] text-charcoal-accent/75">
            {activeTrailId
              ? 'Select a marker or return to the index'
              : summaries.length === 0
                ? 'Clear the filters to reveal trailheads'
                : 'Select a marker to zoom or open the guide'}
          </p>
        </div>
      </div>

      {/* Accessible map controls */}
      <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-2">
        <div className="flex flex-col divide-y divide-subtle-ash/60 overflow-hidden rounded-xl border border-white/70 bg-clean-canvas/90 shadow-[0_18px_50px_-28px_rgba(23,32,26,0.55)] backdrop-blur-md">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: reducedMotion ? 0 : 300 })}
            aria-label="Zoom in"
            title="Zoom in"
            className={controlClass}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: reducedMotion ? 0 : 300 })}
            aria-label="Zoom out"
            title="Zoom out"
            className={controlClass}
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          {terrain3dEligible && (
            <button
              type="button"
              onClick={handleToggle3d}
              aria-pressed={mode3d}
              aria-label={toggleLabel}
              title={toggleLabel}
              className={`${controlClass} gap-0.5`}
            >
              <Mountain className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono text-[6.5px] font-medium uppercase tracking-[0.12em]" aria-hidden="true">
                {mode3d ? '2D' : '3D'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const map = mapRef.current;
              if (!map) return;
              setMode3d(false);
              setTerrainState('idle');
              // Bounds fitting uses a flat camera; restore that view before
              // framing so a previous pitch/rotation cannot crop the route.
              map.jumpTo({ pitch: 0, bearing: 0 });
              if (activeTrailId && activeTrail && activeTrail.path.length > 0) {
                frameRoute(map, activeTrail, reducedMotion);
              } else {
                frameTrailheads(map, { summaries, filterFamilyBiking, searchQuery, reducedMotion });
              }
            }}
            aria-label="Reset map view"
            title="Reset map view"
            className={controlClass}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {mode3d && terrainState === 'loading' && (
          <p
            role="status"
            className="flex items-center gap-2 whitespace-nowrap rounded-full border border-white/70 bg-clean-canvas/90 px-3 py-2 font-mono text-[8px] uppercase tracking-[0.14em] text-charcoal-accent shadow-[0_18px_50px_-28px_rgba(23,32,26,0.55)] backdrop-blur-md"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sunset-orange" aria-hidden="true" />
            Loading 3D terrain…
          </p>
        )}
      </div>

      {terrainState === 'failed' && (
        <div
          role="alert"
          className="absolute left-1/2 top-3 z-10 w-[min(92%,430px)] -translate-x-1/2 rounded-xl border border-subtle-ash bg-clean-canvas/95 p-3.5 shadow-[0_18px_50px_-24px_rgba(23,32,26,0.5)] backdrop-blur-md"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-sunset-orange" aria-hidden="true" />
            <p className="text-[12px] leading-[1.5] text-midnight-ink">
              3D terrain is unavailable right now — showing the flat map.
              {terrainError && <span className="mt-1 block font-mono text-[8px] leading-[1.5] text-charcoal-accent/75">{terrainError}</span>}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRetryTerrain}
            className="ml-[26px] mt-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-sunset-orange underline decoration-sunset-orange/30 underline-offset-4 hover:decoration-sunset-orange"
          >
            Retry
          </button>
        </div>
      )}

      {/* Map legend and compass */}
      {!activeTrailId && (
        <div className="pointer-events-none absolute bottom-14 left-3 z-10 flex items-center gap-2 md:bottom-4 md:left-4">
          <div className="hidden h-10 w-10 place-items-center rounded-full border border-white/70 bg-parchment-base/85 text-charcoal-accent shadow-[0_18px_50px_-28px_rgba(23,32,26,0.55)] backdrop-blur-md md:grid" aria-hidden="true">
            <Compass className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-3 rounded-full border border-white/70 bg-parchment-base/85 px-3.5 py-2 shadow-[0_18px_50px_-28px_rgba(23,32,26,0.55)] backdrop-blur-md">
            <span className="flex items-center gap-1.5 font-mono text-[7.5px] uppercase tracking-[0.12em] text-charcoal-accent">
              <span className="h-2 w-2 rounded-full bg-midnight-ink ring-2 ring-clean-canvas" aria-hidden="true" />
              Trailhead
            </span>
            <span className="h-3 w-px bg-subtle-ash" aria-hidden="true" />
            <span className="flex items-center gap-1.5 font-mono text-[7.5px] uppercase tracking-[0.12em] text-charcoal-accent">
              <span className="grid h-3.5 w-3.5 place-items-center rounded-full border border-charcoal-accent bg-clean-canvas font-mono text-[6px] leading-none text-midnight-ink" aria-hidden="true">3</span>
              Cluster
            </span>
            <span className="h-3 w-px bg-subtle-ash" aria-hidden="true" />
            <span className="flex items-center gap-1.5 font-mono text-[7.5px] uppercase tracking-[0.12em] text-charcoal-accent">
              <span className="h-0.5 w-4 rounded-full bg-sunset-orange" aria-hidden="true" />
              Route
            </span>
          </div>
        </div>
      )}

      {/* 3D provenance note (plan D2: visual context only) */}
      {mode3d && terrainState === 'ok' && activeTrail && (
        <p className="absolute bottom-3 left-3 z-10 max-w-xs rounded-lg border border-white/60 bg-parchment-base/85 px-3 py-2 text-[10px] leading-[1.5] text-charcoal-accent shadow-sm backdrop-blur-md md:bottom-[76px] md:left-4">
          3D terrain is visual context only — profile heights come from
          {' '}{activeTrail.elevationSource?.dataset ?? 'a vetted DEM'}; both views are approximate.
        </p>
      )}
    </div>
  );
}
