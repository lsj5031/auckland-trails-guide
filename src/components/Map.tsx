import React from 'react';
import { Map as MapIcon } from 'lucide-react';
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
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-parchment-base px-6 text-center">
        <div className="topo pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div className="reveal relative max-w-sm">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-subtle-ash bg-clean-canvas text-charcoal-accent">
            <MapIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-5 font-display text-[30px] leading-none tracking-[-0.02em] text-midnight-ink">The map needs WebGL</p>
          <p className="mt-3 text-[12.5px] leading-[1.6] text-charcoal-accent">
            This browser can&apos;t draw the map. Trail details, elevation
            profiles and the full trail index still work.
          </p>
          <p className="mt-4 font-mono text-[8px] uppercase tracking-[0.16em] text-charcoal-accent/70">
            Trail index · Elevation · Access notes
          </p>
        </div>
      </div>
    );
  }

  return (
    <React.Suspense fallback={
      <div className="relative grid h-full w-full place-items-center overflow-hidden bg-parchment-base">
        <div className="topo pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <p className="relative flex items-center gap-2 font-mono text-[8px] uppercase tracking-[0.18em] text-charcoal-accent">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sunset-orange" aria-hidden="true" />
          Preparing the map
        </p>
      </div>
    }>
      <MapLibreTrailMap {...props} />
    </React.Suspense>
  );
}
