import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { createMockTrail } from '../__tests__/trail-helpers';

type Callback = (event?: unknown) => void;
interface MapDouble {
  events: Record<string, Callback>;
  layers: Record<string, unknown>;
  pitch: number;
  cameraForBounds: Mock;
  setTerrain: Mock;
  easeTo: Mock;
}
const state = vi.hoisted(() => ({ maps: [] as MapDouble[], markers: [] as { remove: Mock }[], width: 390, height: 422 }));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: 'worker.js' }));
vi.mock('maplibre-gl', () => ({
  getWorkerUrl: () => 'worker.js', setWorkerUrl: vi.fn(), AttributionControl: class {},
  LngLatBounds: class { extend() { return this; } },
  Marker: class {
    remove = vi.fn(); setLngLat() { return this; } addTo() { return this; }
    constructor() { state.markers.push(this); }
  },
  Map: class {
    events: Record<string, Callback> = {}; sources: Record<string, { setData: Mock }> = {};
    layers: Record<string, unknown> = {}; pitch = 0;
    constructor() { state.maps.push(this); }
    on(name: string, ...args: (Callback | string)[]) { this.events[name] = args.at(-1) as Callback; }
    isStyleLoaded() { return true; }
    addControl() {} remove() {}
    addLayer(layer: { id: string }, _beforeId?: string) { this.layers[layer.id] = layer; }
    getLayer(id: string) { return this.layers[id]; }
    removeLayer(id: string) { delete this.layers[id]; }
    off(name: string) { delete this.events[name]; }
    // False until a test delivers the first DEM tile: the map holds the camera
    // flat until the source reports loaded.
    isSourceLoaded() { return false; }
    addSource(id: string) { this.sources[id] = { setData: vi.fn() }; }
    getSource(id: string) { return this.sources[id]; }
    removeSource(id: string) { delete this.sources[id]; }
    getContainer() { return { clientWidth: state.width, clientHeight: state.height }; }
    cameraForBounds = vi.fn(() => ({ center: [174.7, -36.8], zoom: 12 }));
    setTerrain = vi.fn();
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
  act(() => map.events.sourcedata?.({ sourceId: 'terrain', tile: {} }));
}
beforeEach(() => {
  state.maps = []; state.markers = [];
  vi.stubEnv('VITE_ENABLE_3D_TERRAIN', 'true');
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
  vi.useRealTimers();
});

it('disables terrain and resets pitch on failure, then retries with a fresh source', () => {
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  expect(map.pitch).toBe(0);
  firstTerrainTile(map);
  expect(map.pitch).toBe(50);
  act(() => map.events.error({ sourceId: 'terrain', error: new Error('HTTP 503') }));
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
  act(() => map.events.error({ sourceId: 'terrain', error: new Error('HTTP 503') }));
  expect(map.layers['relief-hillshade']).toBeUndefined();
  expect(screen.getByRole('alert')).toBeInTheDocument();
});

it('keeps 3D when an unrelated style error merely mentions a dem-like name', () => {
  render(<TrailMap {...props} />);
  const map = state.maps[0];
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  act(() => map.events.error({ error: new Error('layers.demo-layer.paint: bad value') }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(map.setTerrain).not.toHaveBeenCalledWith(null);
  firstTerrainTile(map);
  expect(map.pitch).toBe(50);
});

it('offers local 3D for an unapproved route without enabling production rollout', () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_PREVIEW_3D_TERRAIN', 'true');
  vi.stubEnv('VITE_ENABLE_3D_TERRAIN', 'false');
  render(<TrailMap {...props} activeTrail={{ ...trail, terrain3d: { eligible: false } }} />);
  expect(screen.getByRole('status')).toHaveTextContent('unvalidated terrain');
  fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
  expect(state.maps[0].setTerrain).toHaveBeenLastCalledWith({ source: 'terrain', exaggeration: 1 });
});

it('ignores the preview switch in production for an unapproved route', () => {
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_PREVIEW_3D_TERRAIN', 'true');
  render(<TrailMap {...props} activeTrail={{ ...trail, terrain3d: { eligible: false } }} />);
  expect(screen.queryByRole('button', { name: 'Switch to 3D terrain view' })).not.toBeInTheDocument();
  expect(screen.queryByText(/Local 3D preview/)).not.toBeInTheDocument();
});
