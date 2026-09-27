import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MlMap,
  Marker,
  AttributionControl,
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
import type { Trail, TrailSummary } from '../types';
import { getMapLibreStyle, TERRAIN_SOURCE, TERRAIN_RELIEF_LAYER, TERRAIN_EXAGGERATION, is3dTerrainEnabled, is3dRouteAllowed, is3dTerrainPreview } from '../tile-provider';
import { trailMatchesFilters } from '../trail-filters';
import { createCustomIconHtml, handleMarkerKeydown } from './map-marker-icon';
import type { TrailMapProps } from './LeafletTrailMap';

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
function whenStyleReady(map: MlMap, fn: () => void): void {
  if (map.isStyleLoaded()) fn();
  else map.once('load', fn);
}

/** Longest the camera waits flat for DEM data before pitching anyway. */
const TERRAIN_SETTLE_TIMEOUT_MS = 4000;

/** Shade the draped surface so real relief reads at exaggeration 1.0. */
function addReliefShading(map: MlMap): void {
  if (map.getLayer(TERRAIN_RELIEF_LAYER.id)) return;
  map.addLayer(TERRAIN_RELIEF_LAYER, map.getLayer('route-outline') ? 'route-outline' : undefined);
}

function removeReliefShading(map: MlMap): void {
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
    if (!container) return undefined;

    const map = new MlMap({
      container,
      style: getMapLibreStyle(),
      center: [174.77, -36.85],
      zoom: 11,
    });
    mapRef.current = map;
    // Component-rendered controls replace the built-in navigation control so
    // labels and focus behavior stay accessible (plan D2).
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

    const onContextLost = () => setWebglLost(true);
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
      map.addSource('route', { type: 'geojson', data: routeCollection(latestRef.current.activeTrail) });
      map.addLayer({
        id: 'route-outline',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#000000',
          'line-width': 10,
          'line-opacity': 0.8,
        },
      });
      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#f9a916',
          'line-width': 4,
          'line-opacity': 0.9,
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
    whenStyleReady(map, onStyleReady);

    return () => {
      for (const el of markersRef.current) el.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [mapKey]);

  // ── Route data updates (never move the camera) ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    whenStyleReady(map, () => {
      const source = map.getSource('route') as GeoJSONSource | undefined;
      source?.setData(routeCollection(activeTrail));
    });
  }, [activeTrail]);

  // ── Parking markers: DOM elements so they stay keyboard operable ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;

    for (const summary of summaries) {
      const isActive = summary.id === activeTrailId;
      if (activeTrailId && !isActive) continue;
      if (!trailMatchesFilters(summary, filterFamilyBiking, searchQuery)) continue;

      const element = document.createElement('div');
      element.innerHTML = createCustomIconHtml(isActive, summary.name);
      const button = element.firstElementChild as HTMLElement | null;
      if (button) {
        button.addEventListener('click', () => selectRef.current(summary.id));
        button.addEventListener('keydown', (event) => {
          handleMarkerKeydown(
            { originalEvent: { key: event.key, preventDefault: () => event.preventDefault() } },
            () => selectRef.current(summary.id),
          );
        });
      }
      const marker = new Marker({ element })
        .setLngLat([summary.parking.coordinate.lng, summary.parking.coordinate.lat])
        .addTo(map);
      markersRef.current.push(marker);
    }

    return () => {
      for (const el of markersRef.current) el.remove();
      markersRef.current = [];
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

  // ── 3D terrain opt-in (plan B5/D2: flat default, exaggeration 1.0) ──
  // The rollout flag (E3) gates the feature; the data stamp gates the route;
  // the stage allowlist paces the expansion.
  const terrainPreview = is3dTerrainPreview();
  const terrain3dEligible = !!activeTrail && (terrainPreview || (
    is3dTerrainEnabled()
    && (activeTrail.terrain3d?.eligible ?? false)
    && is3dRouteAllowed(activeTrail.id)
  ));
  useEffect(() => {
    const map = mapRef.current;
    if (!mode3d || !map) return;
    if (!is3dTerrainEnabled() && !is3dTerrainPreview()) return;
    // Lets a deferred 2D teardown see whether a newer 3D run took the map:
    // React runs the next effect body only after this cleanup has returned.
    const token = ++terrainRunRef.current;
    // terrainState is already 'loading': the handlers that raise mode3d set
    // it, and this effect only transitions loading→ok/failed asynchronously.
    let cancelled = false;
    let settled = false;
    let settleTimer: number | undefined;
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
        map.off('sourcedata', onFirstTile);
        setTerrainState('ok');
        // Visual-context pitch, tuned ~50° per plan D2.
        if (rm) map.jumpTo({ pitch: 50 });
        else map.easeTo({ pitch: 50, duration: 600 });
      };
      const onFirstTile = (event: unknown) => {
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
    whenStyleReady(map, enable);

    return () => {
      cancelled = true;
      window.clearTimeout(settleTimer);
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
    moveCamera(map, { center: cam.center, zoom: cam.zoom }, rm);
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
    moveCamera(map, { center: cam.center, zoom: cam.zoom }, ctx.reducedMotion);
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
      <div className="h-full w-full flex items-center justify-center bg-parchment-base text-center px-6">
        <div>
          <p className="text-sm font-medium text-midnight-ink">3D map unavailable</p>
          <p className="mt-1 text-sm text-stone-400">
            The map renderer lost its graphics context. Use the trail list to
            browse routes, distances, and parking details, or try the map again.
          </p>
          <button
            type="button"
            onClick={handleWebglRetry}
            className="mt-3 rounded-md border border-subtle-ash bg-white px-3 py-1.5 text-sm font-medium hover:bg-parchment-base"
          >
            Try the map again
          </button>
        </div>
      </div>
    );
  }

  const toggleLabel = mode3d ? 'Switch to flat 2D map' : 'Switch to 3D terrain view';

  return (
    <div className="flex-1 relative h-full w-full bg-parchment-base">
      <div key={mapKey} ref={containerRef} className="w-full h-full" style={{ zIndex: 0 }} />

      {/* Accessible map controls (plan D2) */}
      <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-2">
        {terrain3dEligible && (
          <button
            type="button"
            onClick={handleToggle3d}
            aria-pressed={mode3d}
            aria-label={toggleLabel}
            className="rounded-md border border-subtle-ash bg-white/95 px-3 py-1.5 text-sm font-semibold shadow-sm hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-sunset-orange"
          >
            {mode3d ? '2D' : '3D'}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            const map = mapRef.current;
            if (!map) return;
            if (activeTrailId && activeTrail && activeTrail.path.length > 0) {
              frameRoute(map, activeTrail, reducedMotion);
            } else {
              frameTrailheads(map, { summaries, filterFamilyBiking, searchQuery, reducedMotion });
            }
          }}
          aria-label="Reset map view"
          className="rounded-md border border-subtle-ash bg-white/95 px-2.5 py-1.5 text-sm font-medium shadow-sm hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-sunset-orange"
        >
          ⤾
        </button>
        {mode3d && terrainState === 'loading' && (
          <p
            role="status"
            className="whitespace-nowrap rounded-md border border-subtle-ash bg-white/95 px-3 py-1.5 text-xs font-medium text-midnight-ink shadow-sm"
          >
            Loading 3D terrain…
          </p>
        )}
      </div>

      {terrainState === 'failed' && (
        <div
          role="alert"
          className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-md border border-subtle-ash bg-white/95 px-4 py-2 shadow-md"
        >
          <p className="text-sm text-midnight-ink">
            3D terrain is unavailable right now — showing the flat map.
            {terrainError && <span className="block mt-1 text-xs">{terrainError}</span>}
          </p>
          <button
            type="button"
            onClick={handleRetryTerrain}
            className="ml-2 text-sm font-medium text-sunset-orange underline hover:no-underline"
          >
            Retry
          </button>
        </div>
      )}

      {terrainPreview && activeTrail && (
        <div role="status" className="absolute bottom-14 left-3 right-3 rounded bg-amber-50 px-3 py-2 text-xs text-amber-950 shadow">
          Local 3D preview — unvalidated terrain. For visual testing only.
        </div>
      )}

      {/* 3D provenance note (plan D2: visual context only) */}
      {mode3d && terrainState === 'ok' && activeTrail && (
        <p className="absolute bottom-3 left-3 z-10 max-w-xs rounded-md bg-white/90 px-3 py-1.5 text-xs text-stone-400 shadow-sm">
          3D terrain is visual context only — profile heights come from
          {' '}{activeTrail.elevationSource?.dataset ?? 'a vetted DEM'}; both views are approximate.
        </p>
      )}
    </div>
  );
}
