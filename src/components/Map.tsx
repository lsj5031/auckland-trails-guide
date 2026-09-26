import React from 'react';
import { hasWebGL } from '../tile-provider';
import type { TrailMapProps } from './LeafletTrailMap';

/**
 * Renderer dispatcher (plan D1/D3). WebGL is probed once; a flat MapLibre view
 * is not a non-WebGL fallback, so without a usable WebGL context the app
 * renders the retained Leaflet map instead. Both renderers are lazy so the
 * primary bundle loads only the one actually used.
 */
const MapLibreTrailMap = React.lazy(() => import('./MapLibreTrailMap'));
const LeafletTrailMap = React.lazy(() => import('./LeafletTrailMap'));

const webglAvailable = hasWebGL();

export default function TrailMap(props: TrailMapProps) {
  const Renderer = webglAvailable ? MapLibreTrailMap : LeafletTrailMap;

  return (
    <React.Suspense fallback={<div className="h-full w-full bg-parchment-base" />}>
      <Renderer {...props} />
    </React.Suspense>
  );
}
