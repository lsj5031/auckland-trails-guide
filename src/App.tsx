import React, { useState, Suspense } from 'react';
import { getAllTrails } from './trail-repository';
import Sidebar from './components/Sidebar';
import ErrorBoundary from './components/ErrorBoundary';
import RouteAuditView from './components/RouteAuditView';

const loadMap = () => import('./components/Map');
const TrailMap = React.lazy(loadMap);
const loadDetailView = () => import('./components/TrailDetailView');

export default function App() {
  const preloadMap = React.useCallback(() => { loadMap(); }, []);
  const preloadDetailView = React.useCallback(() => { loadDetailView(); }, []);
  const [activeTrailId, setActiveTrailId] = useState<string | null>(null);
  const [filterFamilyBiking, setFilterFamilyBiking] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  if (window.location.pathname === '/route-audit') {
    return (
      <ErrorBoundary>
        <RouteAuditView />
      </ErrorBoundary>
    );
  }

  const trails = getAllTrails();

  return (
    <ErrorBoundary>
      <div className="flex h-[100dvh] w-full bg-parchment-base text-midnight-ink font-sans flex-col md:flex-row">
        <div className="w-full h-1/2 md:h-full md:w-[400px] flex-shrink-0 z-10 shadow-xl overflow-hidden">
          <Sidebar
            trails={trails}
            activeTrailId={activeTrailId}
            onTrailSelect={setActiveTrailId}
            filterFamilyBiking={filterFamilyBiking}
            onFilterChange={setFilterFamilyBiking}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onPreloadMap={preloadMap}
            onPreloadDetailView={preloadDetailView}
          />
        </div>

        <div className="flex-1 relative h-1/2 md:h-full w-full">
          <Suspense fallback={<MapFallback />}>
            <TrailMap
              trails={trails}
              activeTrailId={activeTrailId}
              onTrailSelect={setActiveTrailId}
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
