import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createMockTrail } from '../__tests__/trail-helpers';

type Callback = (event?: unknown) => void;
interface MapDouble {
  events: Record<string, Set<Callback>>;
  emit: (name: string, event?: unknown) => void;
  on: (name: string, callback: Callback) => void;
  sources: Record<string, { setData: Mock }>;
  /** The spec each addSource was called with, by source id. */
  sourceSpecs: Record<string, unknown>;
  layers: Record<string, unknown>;
  /** Layer ids in insertion order, honouring beforeId. */
  layerOrder: string[];
  /** Every addLayer call with its beforeId, for layer-placement assertions. */
  layerInserts: { id: string; beforeId?: string }[];
  pitch: number;
  cameraForBounds: Mock;
  setTerrain: Mock;
  easeTo: Mock;
  jumpTo: Mock;
  remove: Mock;
  zoomIn: Mock;
  zoomOut: Mock;
  setPaintProperty: Mock;
  setLayoutProperty: Mock;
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
    sourceSpecs: Record<string, unknown> = {};
    onceEvents: Record<string, Set<Callback>> = {};
    layers: Record<string, unknown> = {}; layerOrder: string[] = []; layerInserts: { id: string; beforeId?: string }[] = []; pitch = 0;
    setPaintProperty = vi.fn(); setLayoutProperty = vi.fn();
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
    addSource(id: string, spec?: unknown) {
      this.sources[id] = { setData: vi.fn() };
      this.sourceSpecs[id] = spec;
    }
    addLayer(layer: { id: string }, beforeId?: string) {
      this.layers[layer.id] = layer;
      this.layerInserts.push({ id: layer.id, beforeId });
      const at = beforeId ? this.layerOrder.indexOf(beforeId) : -1;
      if (at === -1) this.layerOrder.push(layer.id);
      else this.layerOrder.splice(at, 0, layer.id);
    }
    getLayer(id: string) { return this.layers[id]; }
    getStyle() {
      return { layers: [
        { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' },
        { id: 'place-label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place' },
      ] };
    }
    removeLayer(id: string) {
      delete this.layers[id];
      this.layerOrder = this.layerOrder.filter((id2) => id2 !== id);
    }
    off(name: string, callback: Callback) {
      this.events[name]?.delete(callback);
      this.onceEvents[name]?.delete(callback);
    }
    // False until a test delivers the first DEM tile: the map holds the camera
    // flat until the source reports loaded.
    isSourceLoaded() { return false; }
    getSource(id: string) { return this.sources[id]; }
    removeSource(id: string) { delete this.sources[id]; delete this.sourceSpecs[id]; }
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

describe('aerial imagery (issue #1 pilot)', () => {
  /** Deliver the first imagery tile — the signal the aerial note waits for. */
  function firstAerialTile(map: MapDouble) {
    act(() => map.emit('sourcedata', { sourceId: 'aerial', tile: {} }));
  }

  it('ships no aerial source or layer by default', () => {
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    expect(map.sourceSpecs.aerial).toBeUndefined();
    expect(map.layers['aerial-imagery']).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Show aerial imagery' })).toBeInTheDocument();
  });

  it('adds the LINZ raster layer beneath the first symbol layer on toggle', () => {
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Show aerial imagery' }));
    expect(map.sourceSpecs.aerial).toMatchObject({
      type: 'raster',
      tileSize: 256,
      maxzoom: 21,
    });
    const spec = map.sourceSpecs.aerial as { tiles: string[]; attribution: string };
    expect(spec.tiles[0]).toContain('basemaps.linz.govt.nz');
    // Attribution rides on the source, so MapLibre's control shows it.
    expect(spec.attribution).toContain('LINZ');
    // Below the first symbol layer: labels stay legible over the photo.
    expect(map.layerInserts.find((insert) => insert.id === 'aerial-imagery')?.beforeId).toBe('place-label');
    // Toggling flips the accessible name to the layer it switches back to.
    expect(screen.getByRole('button', { name: 'Show atlas basemap' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Loading aerial imagery…');
  });

  it('clears the loading note on the first imagery tile and credits LINZ', () => {
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Show aerial imagery' }));
    firstAerialTile(map);
    expect(screen.queryByText('Loading aerial imagery…')).not.toBeInTheDocument();
    expect(screen.getByText(/Aerial imagery: Sourced from LINZ CC BY 4.0/)).toBeInTheDocument();
  });

  it('falls back to the basemap on a tile failure and retries with a fresh source', () => {
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Show aerial imagery' }));
    expect(map.layers['aerial-imagery']).toBeDefined();
    act(() => map.emit('error', { sourceId: 'aerial', error: new Error('HTTP 503') }));
    // The imagery is gone, the atlas basemap is untouched, the toggle is off.
    expect(map.layers['aerial-imagery']).toBeUndefined();
    expect(map.sources.aerial).toBeUndefined();
    expect(map.layers['route-line']).toBeDefined();
    expect(screen.getByRole('button', { name: 'Show aerial imagery' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent('Aerial imagery is unavailable right now');
    fireEvent.click(screen.getByRole('button', { name: 'Retry aerial imagery' }));
    expect(map.sourceSpecs.aerial).toBeDefined();
    expect(map.layers['aerial-imagery']).toBeDefined();
    firstAerialTile(map);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('never reacts to an aerial-sounding error while the layer is off', () => {
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    act(() => map.emit('error', { error: new Error('linz style layer rejected') }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(map.layers['aerial-imagery']).toBeUndefined();
  });

  it('keeps aerial imagery attached across a trail selection', () => {
    const view = render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Show aerial imagery' }));
    firstAerialTile(map);
    const nextTrail = createMockTrail({ id: 'next-trail', terrain3d: { eligible: true } });
    view.rerender(<TrailMap {...props} activeTrail={nextTrail} activeTrailId={nextTrail.id} />);
    expect(map.layers['aerial-imagery']).toBeDefined();
    expect(map.sources.aerial).toBeDefined();
  });

  it('drops only the imagery when it fails while 3D terrain is flying', () => {
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Switch to 3D terrain view' }));
    firstTerrainTile(map);
    fireEvent.click(screen.getByRole('button', { name: 'Show aerial imagery' }));
    act(() => map.emit('error', { sourceId: 'aerial', error: new Error('HTTP 503') }));
    expect(map.setTerrain).not.toHaveBeenCalledWith(null);
    expect(map.pitch).toBe(50);
    expect(map.layers['relief-hillshade']).toBeDefined();
    expect(screen.getByRole('alert')).toHaveTextContent('Aerial imagery is unavailable');
  });
});

describe('route flyover (issue #1 pilot)', () => {
  /** Stubbed rAF: frames fire only when a test delivers a timestamp. */
  function stubRaf() {
    const pending = new Map<number, (t: number) => void>();
    let nextId = 1;
    const raf = vi.fn((cb: (t: number) => void) => {
      pending.set(nextId, cb);
      return nextId++;
    });
    const caf = vi.fn((id: number) => { pending.delete(id); });
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    const fire = (t: number) => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const cb of callbacks) cb(t);
    };
    return { raf, caf, fire, pendingCount: () => pending.size };
  }

  it('offers no flyover without a selected route', () => {
    render(<TrailMap {...props} activeTrail={null} activeTrailId={null} />);
    expect(screen.queryByRole('button', { name: 'Fly over this route' })).not.toBeInTheDocument();
  });

  it('flies the route on demand at the shared pitch and offers Stop', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const raf = stubRaf();
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Fly over this route' }));
    expect(raf.raf).toHaveBeenCalled();
    raf.fire(0);
    // First frame: pitched camera at the route start.
    const first = map.jumpTo.mock.calls.at(-1)![0] as { pitch: number; center: [number, number] };
    expect(first.pitch).toBe(50);
    expect(first.center[0]).toBeCloseTo(174.77, 3);
    expect(screen.getByRole('button', { name: 'Stop the route flyover' })).toBeInTheDocument();

    act(() => raf.fire(5_000));
    const mid = map.jumpTo.mock.calls.at(-1)![0] as { pitch: number; bearing: number };
    expect(mid.pitch).toBe(50);
    expect(Number.isFinite(mid.bearing)).toBe(true);
    // Markers are not rebuilt while the camera moves.
    expect(state.markers).toHaveLength(1);
    // The 15 s plan ends the flight on its own (state needs act to flush).
    act(() => raf.fire(20_000));
    expect(screen.getByRole('button', { name: 'Fly over this route' })).toBeInTheDocument();
    expect(raf.caf).toHaveBeenCalled();
  });

  it('stops on demand and stops moving', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const raf = stubRaf();
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Fly over this route' }));
    raf.fire(0);
    const callsAtStop = map.jumpTo.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Stop the route flyover' }));
    expect(raf.caf).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Fly over this route' })).toBeInTheDocument();
    // Late frames the stop cancelled must never reach the camera.
    raf.fire(6_000);
    raf.fire(9_000);
    expect(map.jumpTo.mock.calls).toHaveLength(callsAtStop);
  });

  it('stops on Escape', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const raf = stubRaf();
    render(<TrailMap {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fly over this route' }));
    expect(screen.getByRole('button', { name: 'Stop the route flyover' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Fly over this route' })).toBeInTheDocument();
    raf.fire(4_000);
    expect(raf.pendingCount()).toBe(0);
  });

  it('replaces the flight with a still 3D view under reduced motion', () => {
    // beforeEach stubs matchMedia to matches: true — reduced motion is on.
    const raf = stubRaf();
    render(<TrailMap {...props} />);
    const map = state.maps[0];
    fireEvent.click(screen.getByRole('button', { name: 'Fly over this route' }));
    expect(raf.raf).not.toHaveBeenCalled();
    expect(map.pitch).toBe(50);
    // One jump from the mount framing, one for the still frame.
    expect(map.jumpTo).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status')).toHaveTextContent('Reduced motion is on');
    expect(screen.getByRole('button', { name: 'Fly over this route' })).toBeInTheDocument();
  });

  it('cancels the flight when another trail is selected', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const raf = stubRaf();
    const view = render(<TrailMap {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fly over this route' }));
    act(() => raf.fire(0));
    const nextTrail = createMockTrail({ id: 'next-trail', terrain3d: { eligible: true } });
    view.rerender(<TrailMap {...props} activeTrail={nextTrail} activeTrailId={nextTrail.id} />);
    expect(raf.caf).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Fly over this route' })).toBeInTheDocument();
    raf.fire(7_000);
    expect(raf.pendingCount()).toBe(0);
  });

  it('leaves no pending frames behind on unmount', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const raf = stubRaf();
    const view = render(<TrailMap {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fly over this route' }));
    raf.fire(0);
    view.unmount();
    expect(raf.caf).toHaveBeenCalled();
    raf.fire(3_000);
    expect(raf.pendingCount()).toBe(0);
  });
});
