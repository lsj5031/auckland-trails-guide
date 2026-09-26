import React, { useState, Suspense, useEffect } from 'react';
import { getTrailById, loadTrailSummaries } from './trail-repository';
import type { Trail, TrailSummary } from './types';
import Sidebar from './components/Sidebar';
import ErrorBoundary from './components/ErrorBoundary';
import { hashFor, parseHash } from './route';
import type { RouteState } from './route';
import { scheduleWhenIdle } from './utils';

const loadMap = () => import('./components/Map');
const TrailMap = React.lazy(loadMap);
const loadDetailView = () => import('./components/TrailDetailView');
const loadRouteAuditView = () => import('./components/RouteAuditView');
const RouteAuditView = React.lazy(loadRouteAuditView);

export default function App() {
  const preloadMap = React.useCallback(() => { loadMap(); }, []);
  const preloadDetailView = React.useCallback(() => { loadDetailView(); }, []);
  const [route, setRoute] = useState<RouteState>(() => parseHash(window.location.hash));
  const activeTrailId = route.trailId;
  const filterFamilyBiking = route.familyBiking;
  const searchQuery = route.query;
  const [summaries, setSummaries] = useState<TrailSummary[] | null>(null);
  const [trailsById, setTrailsById] = useState<Record<string, Trail | undefined>>({});

  // Load the lightweight list metadata once, deferring the fetch until the
  // browser is idle after first paint so the list renders without waiting on
  // any trail geometry.
  useEffect(() => {
    let cancelled = false;
    const cancelIdle = scheduleWhenIdle(() => {
      loadTrailSummaries().then((loaded) => {
        if (!cancelled) setSummaries(loaded);
      });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, []);

  // Fetch the selected trail's geometry on demand, caching each result by id
  // so returning to a previously viewed trail needs no extra request.
  useEffect(() => {
    if (!activeTrailId) return;
    let cancelled = false;
    getTrailById(activeTrailId).then((trail) => {
      if (!cancelled) setTrailsById((previous) => ({ ...previous, [activeTrailId]: trail }));
    });
    return () => { cancelled = true; };
  }, [activeTrailId]);

  // Keep the selected trail, filter, and search in sync with the URL hash
  // (deep links, back/forward).
  useEffect(() => {
    const onHashChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const updateRoute = React.useCallback((next: RouteState) => {
    setRoute(next);
    const nextHash = hashFor(next);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const handleTrailSelect = React.useCallback((id: string | null) => {
    updateRoute({ ...route, trailId: id });
  }, [route, updateRoute]);

  const handleFilterChange = React.useCallback((familyBiking: boolean) => {
    updateRoute({ ...route, familyBiking });
  }, [route, updateRoute]);

  const handleSearchChange = React.useCallback((query: string) => {
    updateRoute({ ...route, query });
  }, [route, updateRoute]);

  if (window.location.pathname === '/route-audit') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<RouteAuditFallback />}>
          <RouteAuditView />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (!summaries) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-parchment-base text-midnight-ink font-sans">
        <div className="flex items-center gap-2 text-sm text-stone-400">
          <div className="h-1.5 w-1.5 rounded-full bg-stone-300 animate-pulse" />
          <span>Loading trails…</span>
        </div>
      </div>
    );
  }

  const activeTrail = activeTrailId ? trailsById[activeTrailId] : undefined;

  return (
    <ErrorBoundary>
      <div className="flex h-[100dvh] w-full bg-parchment-base text-midnight-ink font-sans flex-col md:flex-row">
        <div className="w-full h-1/2 md:h-full md:w-[400px] flex-shrink-0 z-10 shadow-xl overflow-hidden">
          <Sidebar
            summaries={summaries}
            activeTrailId={activeTrailId}
            activeTrail={activeTrail}
            onTrailSelect={handleTrailSelect}
            filterFamilyBiking={filterFamilyBiking}
            onFilterChange={handleFilterChange}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
            onPreloadMap={preloadMap}
            onPreloadDetailView={preloadDetailView}
          />
        </div>

        <div className="flex-1 relative h-1/2 md:h-full w-full">
          <Suspense fallback={<MapFallback />}>
            <TrailMap
              summaries={summaries}
              activeTrail={activeTrail ?? null}
              activeTrailId={activeTrailId}
              onTrailSelect={handleTrailSelect}
              filterFamilyBiking={filterFamilyBiking}
              searchQuery={searchQuery}
            />
          </Suspense>
        </div>
      </div>
    </ErrorBoundary>
  );
}

function MapFallback() {
  return (
    <div className="relative h-full w-full bg-[#e8e4db] overflow-hidden">
      {/* Tile grid mimicking Leaflet's unloaded tiles */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: [
            'linear-gradient(rgba(0,0,0,0.06) 1px, transparent 1px)',
            'linear-gradient(90deg, rgba(0,0,0,0.06) 1px, transparent 1px)',
          ].join(', '),
          backgroundSize: '64px 64px',
        }}
      />

      {/* Terrain blobs — subtle land-mass suggestions */}
      <div
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage: [
            'radial-gradient(ellipse at 18% 22%, #d4c9b4 0%, transparent 40%)',
            'radial-gradient(ellipse at 55% 65%, #c9d19c 0%, transparent 45%)',
            'radial-gradient(ellipse at 78% 18%, #d4c9b4 0%, transparent 35%)',
            'radial-gradient(ellipse at 35% 78%, #c9d19c 0%, transparent 40%)',
            'radial-gradient(ellipse at 8% 55%, #d4c9b4 0%, transparent 30%)',
            'radial-gradient(ellipse at 65% 40%, #c9d19c 0%, transparent 35%)',
          ].join(', '),
        }}
      />

      {/* Diagonal shimmer sweep */}
      <div
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(110deg, transparent 25%, rgba(255,255,255,0.25) 45%, rgba(255,255,255,0.35) 50%, rgba(255,255,255,0.25) 55%, transparent 75%)',
          backgroundSize: '250% 100%',
          animation: 'map-shimmer 2.8s ease-in-out infinite',
        }}
      />

      {/* Loading badge — sits where Leaflet attribution normally lives */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
        <div className="bg-white/80 backdrop-blur-sm rounded-md px-3 py-1.5 shadow-sm border border-subtle-ash/30">
          <div className="flex items-center gap-2 text-xs font-medium text-stone-400">
            <div className="h-1.5 w-1.5 rounded-full bg-stone-300 animate-pulse" />
            <span>Loading map…</span>
          </div>
        </div>
      </div>

      {/* Keyframe for the shimmer */}
      <style>{`
@keyframes map-shimmer {
  0%   { background-position: 250% 0; }
  100% { background-position: -250% 0; }
}
`}</style>
    </div>
  );
}

function RouteAuditFallback() {
  return (
    <div className="h-[100dvh] grid place-items-center bg-parchment-base text-midnight-ink">
      <span className="text-sm font-bold uppercase tracking-wider">Loading route audit…</span>
    </div>
  );
}
