import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MlMap,
  Marker,
  AttributionControl,
  LngLatBounds,
  setWorkerUrl,
  getWorkerUrl,
} from 'maplibre-gl';
import type { GeoJSONSource, FlyToOptions } from 'maplibre-gl';
// Vite bundles the worker (with its shared-chunk imports) and returns the
// emitted asset URL; maplibre-gl v6 loads its tile/DEM worker as a module
// Worker and needs this under Vite in both dev and production.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

// Must run before any Map instance is created (module top level).
if (getWorkerUrl() !== maplibreWorkerUrl) {
  setWorkerUrl(maplibreWorkerUrl);
}
import type { Trail, TrailSummary } from '../types';
import { getMapLibreStyle, TERRAIN_SOURCE, TERRAIN_EXAGGERATION, is3dTerrainEnabled, is3dRouteAllowed } from '../tile-provider';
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

type CameraMove = NonNullable<Parameters<MlMap['jumpTo']>[0]>;

function moveCamera(map: MlMap, options: CameraMove, reducedMotion: boolean): void {
  if (reducedMotion) map.jumpTo(options);
  else map.flyTo(options as FlyToOptions);
}

/** Layout-aware fit padding: desktop sidebar is 400px; mobile map is the bottom half. */
function fitPadding(): PaddingOptionsLike {
  const isMobile = window.matchMedia('(max-width: 767px)').matches;
  return isMobile
    ? { top: 40, bottom: Math.round(window.innerHeight * 0.45), left: 40, right: 40 }
    : { top: 80, bottom: 80, left: 440, right: 80 };
}

/** Run once the style is ready (sources/layers need it; camera math does not). */
function whenStyleReady(map: MlMap, fn: () => void): void {
  if (map.isStyleLoaded()) fn();
  else map.once('load', fn);
}

/** Local structural type matching maplibregl.PaddingOptions. */
type PaddingOptionsLike = { top: number; bottom: number; left: number; right: number };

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
  const [webglLost, setWebglLost] = useState(false);
  const [mapKey, setMapKey] = useState(0);

  // Latest values for map-event callbacks without re-initialising the map.
  const latestRef = useRef({ summaries, activeTrail, activeTrailId, filterFamilyBiking, searchQuery, reducedMotion });
  latestRef.current = { summaries, activeTrail, activeTrailId, filterFamilyBiking, searchQuery, reducedMotion };

  const markersRef = useRef<HTMLElement[]>([]);

  // ── Map lifecycle (StrictMode-safe: every effect cleans up fully) ──
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const map = new MlMap({
      container,
      style: getMapLibreStyle() as never,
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
      // basemap tile is non-fatal and must not take the map down.
      const msg = String((e as { error?: { message?: string } })?.error?.message ?? '');
      if (/dem|terrain|mapterhorn/i.test(msg)) setTerrainState('failed');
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
      source?.setData(routeCollection(latestRef.current.activeTrail) as never);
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
      source?.setData(routeCollection(activeTrail) as never);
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
      new Marker({ element })
        .setLngLat([summary.parking.coordinate.lng, summary.parking.coordinate.lat])
        .addTo(map);
      markersRef.current.push(element);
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
  const terrain3dEligible = is3dTerrainEnabled()
    && (activeTrail?.terrain3d?.eligible ?? false)
    && (!activeTrailId || is3dRouteAllowed(activeTrailId));
  useEffect(() => {
    const map = mapRef.current;
    if (!mode3d || !map) return;
    if (!is3dTerrainEnabled()) return;
    // terrainState is already 'loading': the handlers that raise mode3d set
    // it, and this effect only transitions loading→ok/failed asynchronously.
    let cancelled = false;
    const rm = latestRef.current.reducedMotion;

    const enable = () => {
      if (cancelled) return;
      try {
        if (!map.getSource('terrain')) {
          map.addSource('terrain', TERRAIN_SOURCE as never);
        }
        map.setTerrain({ source: 'terrain', exaggeration: TERRAIN_EXAGGERATION });
        if (cancelled) return;
        setTerrainState('ok');
        // Visual-context pitch, tuned ~50° per plan D2.
        if (rm) map.jumpTo({ pitch: 50 });
        else map.easeTo({ pitch: 50, duration: 600 });
      } catch {
        if (!cancelled) setTerrainState('failed');
      }
    };

    // The source needs style readiness; DEM tile failures surface via the
    // map 'error' handler and flip the retryable drill.
    whenStyleReady(map, enable);

    return () => {
      cancelled = true;
      if (mapRef.current === map) {
        try {
          map.setTerrain(null);
          if (map.getPitch() !== 0) {
            if (rm) map.jumpTo({ pitch: 0 });
            else map.easeTo({ pitch: 0, duration: 400 });
          }
        } catch { /* style/context may already be gone during unmount */ }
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
    const cam = map.cameraForBounds(b, { padding: fitPadding() });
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
      padding: fitPadding(),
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
    // Off→on across a tick re-runs the terrain effect cleanly.
    setTerrainState('loading');
    setMode3d(false);
    window.setTimeout(() => setMode3d(true), 0);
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
      </div>

      {terrainState === 'failed' && (
        <div
          role="alert"
          className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-md border border-subtle-ash bg-white/95 px-4 py-2 shadow-md"
        >
          <p className="text-sm text-midnight-ink">
            3D terrain is unavailable right now — showing the flat map.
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

      {/* 3D provenance note (plan D2: visual context only) */}
      {mode3d && terrainState === 'ok' && activeTrail && (
        <p className="absolute bottom-3 left-3 z-10 max-w-xs rounded-md bg-white/90 px-3 py-1.5 text-xs text-stone-400 shadow-sm">
          3D terrain is visual context only — profile heights come from
          {' '}{activeTrail.elevationSource?.dataset ?? 'a vetted DEM'}; the chart stays the source of truth.
        </p>
      )}
    </div>
  );
}
