import React, { useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Polyline, Marker, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { Trail, TrailSummary } from '../types';
import L from 'leaflet';
import { getTileProvider } from '../tile-provider';
import { trailMatchesFilters } from '../trail-filters';
import { createCustomIconHtml, handleMarkerKeydown } from './map-marker-icon';

export interface TrailMapProps {
  summaries: TrailSummary[];
  activeTrail: Trail | null;
  activeTrailId: string | null;
  onTrailSelect: (id: string | null) => void;
  filterFamilyBiking: boolean;
  searchQuery: string;
}

function parkingBounds(summaries: TrailSummary[]) {
  const points = summaries.map((summary) => (
    [summary.parking.coordinate.lat, summary.parking.coordinate.lng] as L.LatLngTuple
  ));
  return points.length > 0 ? L.latLngBounds(points) : null;
}

function BoundsController({
  summaries,
  activeTrail,
  activeTrailId,
  filterFamilyBiking,
  searchQuery,
}: Omit<TrailMapProps, 'onTrailSelect'>) {
  const map = useMap();
  useEffect(() => {
    if (activeTrailId) {
      // Wait for the selected trail's geometry before recentering on it.
      if (activeTrail && activeTrail.path.length > 0) {
        const bounds = L.latLngBounds(activeTrail.path.map((p) => [p.lat, p.lng] as L.LatLngTuple));
        map.fitBounds(bounds, { padding: [80, 80] });
      }
      return;
    }

    // No selection: frame the trailheads (parking) of the visible trails.
    const visible = summaries.filter((summary) => trailMatchesFilters(summary, filterFamilyBiking, searchQuery));
    const bounds = parkingBounds(visible);
    if (bounds?.isValid()) {
      map.fitBounds(bounds, { padding: [80, 80], maxZoom: searchQuery || filterFamilyBiking ? 13 : 11 });
    }
  }, [activeTrailId, activeTrail, filterFamilyBiking, searchQuery, summaries, map]);
  return null;
}

function createCustomIcon(isActive: boolean, trailName: string): L.DivIcon {
  return L.divIcon({
    html: createCustomIconHtml(isActive, trailName),
    className: '',
    iconSize: [32, 32],
    iconAnchor: [16, 32],
  });
}

function getOrCreateIcon(cache: Map<string, L.DivIcon>, isActive: boolean, trailName: string): L.DivIcon {
  const key = isActive ? `a\0${trailName}` : `i\0${trailName}`;
  let icon = cache.get(key);
  if (!icon) {
    icon = createCustomIcon(isActive, trailName);
    cache.set(key, icon);
  }
  return icon;
}

/**
 * Leaflet rendering of the trail map. Retained (plan D3) as the non-WebGL
 * fallback and as the renderer for the route-audit view; the primary map is
 * MapLibre (MapLibreTrailMap) with the same props.
 */
export default function LeafletTrailMap({
  summaries,
  activeTrail,
  activeTrailId,
  onTrailSelect,
  filterFamilyBiking,
  searchQuery,
}: TrailMapProps) {
  const tileProvider = getTileProvider();
  const iconCache = useMemo(() => new Map<string, L.DivIcon>(), []);

  return (
    <div className="flex-1 relative h-full w-full bg-parchment-base">
      <MapContainer
        center={[-36.85, 174.77]}
        zoom={11}
        zoomControl
        className="w-full h-full"
        style={{ zIndex: 0 }}
      >
        <TileLayer attribution={tileProvider.attribution} url={tileProvider.url} />

        <BoundsController
          summaries={summaries}
          activeTrail={activeTrail}
          activeTrailId={activeTrailId}
          filterFamilyBiking={filterFamilyBiking}
          searchQuery={searchQuery}
        />

        {activeTrail && activeTrail.path.length > 0 && (
          <React.Fragment key={`route-${activeTrail.id}`}>
            {/* Outer stroke (background) */}
            <Polyline
              positions={activeTrail.path.map((p) => [p.lat, p.lng] as L.LatLngTuple)}
              pathOptions={{
                color: '#000000',
                weight: 10,
                opacity: 0.8,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
            {/* Inner stroke */}
            <Polyline
              positions={activeTrail.path.map((p) => [p.lat, p.lng] as L.LatLngTuple)}
              pathOptions={{
                color: '#f9a916',
                weight: 4,
                opacity: 0.9,
                lineCap: 'round',
                lineJoin: 'round',
              }}
              eventHandlers={{
                click: () => onTrailSelect(activeTrail.id),
              }}
            />
          </React.Fragment>
        )}

        {/* Parking Markers */}
        {summaries.map((summary) => {
          const isActive = summary.id === activeTrailId;
          if (activeTrailId && !isActive) return null;
          if (!trailMatchesFilters(summary, filterFamilyBiking, searchQuery)) return null;

          return (
            <Marker
              key={`parking-${summary.id}`}
              position={[summary.parking.coordinate.lat, summary.parking.coordinate.lng]}
              icon={getOrCreateIcon(iconCache, isActive, summary.name)}
              keyboard={false}
              eventHandlers={{
                click: () => onTrailSelect(summary.id),
                keydown: (e) => handleMarkerKeydown(e, () => onTrailSelect(summary.id)),
              }}
            />
          );
        })}
      </MapContainer>
    </div>
  );
}
