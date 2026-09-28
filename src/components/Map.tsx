import React from 'react';
import { hasWebGL } from '../tile-provider';
import type { Trail, TrailSummary } from '../types';

export interface TrailMapProps {
  summaries: TrailSummary[];
  activeTrail: Trail | null;
  activeTrailId: string | null;
  onTrailSelect: (id: string | null) => void;
  filterFamilyBiking: boolean;
  searchQuery: string;
}

/**
 * Renderer dispatcher (plan D1/D3). The main app renders with MapLibre only:
 * shipping a second full map stack (Leaflet) for the no-WebGL path cost more
 * than it saved, so without a usable WebGL context we show a plain message and
 * leave the list/detail experience untouched. Leaflet survives only in the
 * lazily loaded /route-audit tool.
 *
 * Lazy so the ~1 MB maplibre-gl chunk is only fetched once the map is shown.
 */
const MapLibreTrailMap = React.lazy(() => import('./MapLibreTrailMap'));

const webglAvailable = hasWebGL();

export default function TrailMap(props: TrailMapProps) {
  if (!webglAvailable) {
    return (
      <div className="flex h-full w-full items-center justify-center px-6 text-center text-sm text-midnight-ink">
        This browser can&apos;t draw the map (WebGL is unavailable). Trail
        details, elevation profiles and the trail list still work.
      </div>
    );
  }

  return (
    <React.Suspense fallback={<div className="h-full w-full bg-parchment-base" />}>
      <MapLibreTrailMap {...props} />
    </React.Suspense>
  );
}
