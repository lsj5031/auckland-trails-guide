import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { createMockTrail } from '../__tests__/trail-helpers';

type Callback = (event?: unknown) => void;
interface MapDouble {
  events: Record<string, Set<Callback>>;
  emit: (name: string, event?: unknown) => void;
  on: (name: string, callback: Callback) => void;
  sources: Record<string, { setData: Mock }>;
  layers: Record<string, unknown>;
  pitch: number;
  cameraForBounds: Mock;
  setTerrain: Mock;
  easeTo: Mock;
  jumpTo: Mock;
  remove: Mock;
  zoomIn: Mock;
  zoomOut: Mock;
}
const state = vi.hoisted(() => ({ maps: [] as MapDouble[], markers: [] as { remove: Mock }[], width: 390, height: 422, styleLoaded: true }));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: 'worker.js' }));
vi.mock('maplibre-gl', () => ({
  getWorkerUrl: () => 'worker.js', setWorkerUrl: vi.fn(), AttributionControl: class {},
  LngLatBounds: class { extend() { return this; } },
  Marker: class {
    remove = vi.fn(); setLngLat() { return this; } addTo() { return this; }
    constructor() { state.markers.push(this); }
  },
  Map: class {
    events: Record<string, Set<Callback>> = {}; sources: Record<string, { setData: Mock }> = {};
    onceEvents: Record<string, Set<Callback>> = {};
    layers: Record<string, unknown> = {}; pitch = 0;
    constructor() { state.maps.push(this); }
    on(name: string, ...args: (Callback | string)[]) {
      (this.events[name] ??= new Set()).add(args.at(-1) as Callback);
    }
    once(name: string, callback: Callback) { (this.onceEvents[name] ??= new Set()).add(callback); }
    emit(name: string, event?: unknown) {
      for (const callback of [...(this.events[name] ?? [])]) callback(event);
      for (const callback of [...(this.onceEvents[name] ?? [])]) {
        this.onceEvents[name].delete(callback);
        callback(event);
      }
    }
    isStyleLoaded() { return state.styleLoaded; }
    addControl() {}
    remove = vi.fn();
    addLayer(layer: { id: string }, _beforeId?: string) { this.layers[layer.id] = layer; }
    getLayer(id: string) { return this.layers[id]; }
    getStyle() {
      return { layers: [{ id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' }] };
    }
    removeLayer(id: string) { delete this.layers[id]; }
    off(name: string, callback: Callback) {
      this.events[name]?.delete(callback);
      this.onceEvents[name]?.delete(callback);
    }
    // False until a test delivers the first DEM tile: the map holds the camera
    // flat until the source reports loaded.
    isSourceLoaded() { return false; }
    addSource(id: string) { this.sources[id] = { setData: vi.fn() }; }
    getSource(id: string) { return this.sources[id]; }
    removeSource(id: string) { delete this.sources[id]; }
    getContainer() { return { clientWidth: state.width, clientHeight: state.height }; }
    cameraForBounds = vi.fn(() => ({ center: [174.7, -36.8], zoom: 12, bearing: 0 }));
    setTerrain = vi.fn();
    zoomIn = vi.fn(); zoomOut = vi.fn();
    jumpTo = vi.fn((options: { pitch?: number }) => { if (options.pitch !== undefined) this.pitch = options.pitch; });
    easeTo = this.jumpTo; flyTo = this.jumpTo;
    getPitch() { return this.pitch; }
  },
}));
import TrailMap from './MapLibreTrailMap';
const trail = createMockTrail({ id: 'rangitoto-summit', terrain3d: { eligible: true } });
const props = { summaries: [trail], activeTrail: trail, activeTrailId: trail.id, onTrailSelect: vi.fn(), filterFamilyBiking: false, searchQuery: '' };

/** Deliver the first DEM tile — the signal the 3D camera waits for. */
function firstTerrainTile(map: MapDouble) {
  act(() => map.emit('sourcedata', { sourceId: 'terrain', tile: {} }));
}
beforeEach(() => {
  state.maps = []; state.markers = [];
  state.styleLoaded = true;
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([[390, 422], [375, 333], [420, 1180]])('frames inside a %s × %s map container', (width, height) => {
  state.width = width; state.height = height;
  render(<TrailMap {...props} />);
  const options = state.maps[0].cameraForBounds.mock.calls[0][1];
  expect(width - options.padding.left - options.padding.right).toBeGreaterThan(width / 2);
  expect(height - options.padding.top - options.padding.bottom).toBeGreaterThan(height / 2);
});

it('removes marker instances on filter changes and unmount', () => {
  const view = render(<TrailMap {...props} />);
  const first = state.markers[0];
  view.rerender(<TrailMap {...props} searchQuery="no match" />);
  expect(first.remove).toHaveBeenCalledOnce();
  view.rerender(<TrailMap {...props} />);
  const last = state.markers.at(-1);
  view.unmount();
  expect(last!.remove).toHaveBeenCalledOnce();
});

it('waits flat until the first DEM tile lands, then pitches and clears the loading note', () => {
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  // Terrain and relief are installed, but the camera must not move onto an
  // empty plane — that is what made the toggle read as a hang.
  expect(map.setTerrain).toHaveBeenCalledWith({ source: 'terrain', exaggeration: 1 });
  expect(map.pitch).toBe(0);
  expect(screen.getByText('Loading 3D terrain…')).toBeInTheDocument();
  firstTerrainTile(map);
  expect(map.pitch).toBe(50);
  expect(screen.queryByText('Loading 3D terrain…')).not.toBeInTheDocument();
});

it('keeps terrain attached until the camera lands when leaving 3D', () => {
  // Animated camera: matchMedia reports no reduced-motion preference.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.useFakeTimers();
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  firstTerrainTile(map);
  expect(map.pitch).toBe(50);

  fireEvent.click(screen.getByRole('button', { name: 'Switch to flat 2D map' }));
  // Camera is still easing down: dropping the surface now would flatten the
  // island in one frame while still looking at it.
  expect(map.easeTo).toHaveBeenCalledWith({ pitch: 0, duration: 400 });
  expect(map.setTerrain).not.toHaveBeenCalledWith(null);

  act(() => { vi.advanceTimersByTime(400); });
  expect(map.setTerrain).toHaveBeenLastCalledWith(null);
  expect(map.layers['relief-hillshade']).toBeUndefined();
  expect(map.layers['relief-water-mask']).toBeUndefined();
  vi.useRealTimers();
});

it('disables terrain and resets pitch on failure, then retries with a fresh source', () => {
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  expect(map.pitch).toBe(0);
  firstTerrainTile(map);
  expect(map.pitch).toBe(50);
  act(() => map.emit('error', { sourceId: 'terrain', error: new Error('HTTP 503') }));
  expect(map.setTerrain).toHaveBeenLastCalledWith(null);
  expect(map.pitch).toBe(0);
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Switch to 3D terrain view' })).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(map.setTerrain).toHaveBeenLastCalledWith({ source: 'terrain', exaggeration: 1 });
  expect(map.pitch).toBe(0);
  firstTerrainTile(map);
  expect(map.pitch).toBe(50);
});

it('shades real relief while 3D is on and drops the shade when terrain fails', () => {
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  expect(map.layers['relief-hillshade']).toMatchObject({ type: 'hillshade', source: 'terrain' });
  // The DEM carries bathymetry; flat water is repainted above the shade.
  expect(map.layers['relief-water-mask']).toMatchObject({
    type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
  });
  act(() => map.emit('error', { sourceId: 'terrain', error: new Error('HTTP 503') }));
  expect(map.layers['relief-hillshade']).toBeUndefined();
  expect(map.layers['relief-water-mask']).toBeUndefined();
  expect(screen.getByRole('alert')).toBeInTheDocument();
});

it('keeps 3D when an unrelated style error merely mentions a dem-like name', () => {
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  act(() => map.emit('error', { error: new Error('layers.demo-layer.paint: bad value') }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(map.setTerrain).not.toHaveBeenCalledWith(null);
  firstTerrainTile(map);
  expect(map.pitch).toBe(50);
});

it('offers no 3D toggle for a route that has not been approved', () => {
  render(<TrailMap {...props} activeTrail={{ ...trail, terrain3d: { eligible: false } }} />);
  expect(screen.queryByRole('button', { name: 'Switch to 3D terrain view' })).not.toBeInTheDocument();
});

it('removes only its cancelled terrain listeners across toggles, failure, selection and unmount', () => {
  vi.useFakeTimers();
  const view = render(<TrailMap {...props} />);
  const map = state.maps[0];
  const otherListener = vi.fn();
  map.on('sourcedata', otherListener);
  for (let i = 0; i < 3; i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
    expect(map.events.sourcedata.size).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to flat 2D map' }));
    expect([...map.events.sourcedata]).toEqual([otherListener]);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  act(() => map.emit('error', { sourceId: 'terrain', error: new Error('HTTP 503') }));
  expect([...map.events.sourcedata]).toEqual([otherListener]);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(map.events.sourcedata.size).toBe(2);
  const nextTrail = createMockTrail({ id: 'next-trail', terrain3d: { eligible: true } });
  view.rerender(<TrailMap {...props} activeTrail={nextTrail} activeTrailId={nextTrail.id} />);
  expect([...map.events.sourcedata]).toEqual([otherListener]);
  firstTerrainTile(map);
  act(() => vi.advanceTimersByTime(4000));
  expect(otherListener).toHaveBeenCalledOnce();
  expect(map.pitch).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  view.unmount();
  expect([...map.events.sourcedata]).toEqual([otherListener]);
  expect(vi.getTimerCount()).toBe(0);
});

it('cleans the settled listener on timeout and ignores unrelated source data', () => {
  vi.useFakeTimers();
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  act(() => map.emit('sourcedata', { sourceId: 'route', tile: {} }));
  expect(map.pitch).toBe(0);
  act(() => vi.advanceTimersByTime(4000));
  expect(map.pitch).toBe(50);
  expect(map.events.sourcedata.size).toBe(0);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('cancels terrain and stale route callbacks while waiting for style readiness', () => {
  state.styleLoaded = false;
  const view = render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  fireEvent.click(screen.getByRole('button', { name: 'Switch to flat 2D map' }));
  const nextTrail = createMockTrail({ id: 'next-trail', path: [{ lat: -36.7, lng: 174.6 }, { lat: -36.8, lng: 174.9 }] });
  view.rerender(<TrailMap {...props} activeTrail={nextTrail} activeTrailId={nextTrail.id} />);
  state.styleLoaded = true;
  act(() => map.emit('load'));
  expect(map.setTerrain).not.toHaveBeenCalledWith({ source: 'terrain', exaggeration: 1 });
  expect(map.events.sourcedata?.size ?? 0).toBe(0);
  expect(map.sources.route.setData).toHaveBeenLastCalledWith({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[174.6, -36.7], [174.9, -36.8]] } }],
  });
});

it.each([false, true])('disposes context loss immediately and retries flat with current route (loading=%s)', (loading) => {
  vi.useFakeTimers();
  const view = render(<TrailMap {...props} />);
  const oldMap = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  if (!loading) firstTerrainTile(oldMap);
  act(() => oldMap.emit('webglcontextlost'));
  expect(oldMap.remove).toHaveBeenCalledOnce();
  expect(oldMap.events.sourcedata.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  const nextTrail = createMockTrail({
    id: 'next-trail', terrain3d: { eligible: true },
    path: [{ lat: -36.6, lng: 174.5 }, { lat: -36.9, lng: 175.1 }],
  });
  view.rerender(<TrailMap {...props} summaries={[nextTrail]} activeTrail={nextTrail} activeTrailId={nextTrail.id} />);
  fireEvent.click(screen.getByRole('button', { name: 'Try the map again' }));
  expect(state.maps).toHaveLength(2);
  const newMap = state.maps[1];
  expect(newMap.pitch).toBe(0);
  expect(newMap.sources.route.setData).toHaveBeenLastCalledWith({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[174.5, -36.6], [175.1, -36.9]] } }],
  });
  expect(newMap.cameraForBounds).toHaveBeenCalledOnce();
  expect(newMap.setTerrain).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Switch to 3D terrain view' })).toHaveAttribute('aria-pressed', 'false');
  act(() => oldMap.emit('error', { sourceId: 'terrain', error: new Error('late failure') }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  act(() => newMap.emit('webglcontextlost'));
  expect(newMap.remove).toHaveBeenCalledOnce();
});

it.each([true, false])('uses native accessible zoom controls with reduced motion=%s', (reducedMotion) => {
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
  fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
  expect(map.zoomIn).toHaveBeenCalledWith({ duration: reducedMotion ? 0 : 300 });
  expect(map.zoomOut).toHaveBeenCalledWith({ duration: reducedMotion ? 0 : 300 });
});

it('resets a pitched route to a flat north-up framed view', () => {
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  firstTerrainTile(map);
  map.cameraForBounds.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Reset map view' }));
  expect(map.pitch).toBe(0);
  expect(map.jumpTo).toHaveBeenCalledWith({ pitch: 0, bearing: 0 });
  expect(map.cameraForBounds).toHaveBeenCalledOnce();
  expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [174.7, -36.8], zoom: 12, bearing: 0 });
  expect(map.setTerrain).toHaveBeenLastCalledWith(null);
  expect(screen.getByRole('button', { name: 'Switch to 3D terrain view' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByText(/3D terrain is visual context only/)).not.toBeInTheDocument();
});
