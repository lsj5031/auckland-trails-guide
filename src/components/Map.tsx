import React, { useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Polyline, Marker, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { Trail } from '../types';
import L from 'leaflet';
import { renderToStaticMarkup } from 'react-dom/server';
import { getTileProvider } from '../tile-provider';

interface TrailMapProps {
  trails: Trail[];
  activeTrailId: string | null;
  onTrailSelect: (id: string | null) => void;
  filterFamilyBiking: boolean;
  searchQuery: string;
}

function trailMatchesFilters(trail: Trail, filterFamilyBiking: boolean, searchQuery: string) {
  const query = searchQuery.toLowerCase().trim();
  const matchesSearch = !query || (trail.name + ' ' + trail.description).toLowerCase().includes(query);
  return matchesSearch && (!filterFamilyBiking || trail.familyBiking);
}

function getTrailBounds(trails: Trail[]) {
  const points = trails.flatMap((trail) => trail.path.map((p) => [p.lat, p.lng] as L.LatLngTuple));
  return points.length > 0 ? L.latLngBounds(points) : null;
}

function BoundsController({
  trails,
  activeTrailId,
  filterFamilyBiking,
  searchQuery,
}: {
  trails: Trail[];
  activeTrailId: string | null;
  filterFamilyBiking: boolean;
  searchQuery: string;
}) {
  const map = useMap();
  useEffect(() => {
    if (activeTrailId) {
      const trail = trails.find((t) => t.id === activeTrailId);
      if (trail && trail.path.length > 0) {
        const leafletBounds = L.latLngBounds(trail.path.map((p) => [p.lat, p.lng]));
        map.fitBounds(leafletBounds, { padding: [80, 80] });
      }
      return;
    }

    const visibleTrails = trails.filter((trail) => trailMatchesFilters(trail, filterFamilyBiking, searchQuery));
    const leafletBounds = getTrailBounds(visibleTrails);
    if (leafletBounds?.isValid()) {
      map.fitBounds(leafletBounds, { padding: [80, 80], maxZoom: searchQuery || filterFamilyBiking ? 13 : 11 });
    }
  }, [activeTrailId, filterFamilyBiking, searchQuery, trails, map]);
  return null;
}

// Marker icon using Lucide rendering
function createCustomIconHtml(isActive: boolean, trailName: string): string {
  const label = `Parking: ${trailName}`;
  return renderToStaticMarkup(
    <div
      role="img"
      aria-label={label}
      style={{
        width: '32px',
        height: '32px',
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
        backgroundColor: isActive ? '#f9a916' : '#27262b',
      }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke={isActive ? '#000000' : '#ffffff'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polygon points="3 11 22 2 13 21 11 13 3 11" />
      </svg>
    </div>,
  );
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
  const key = `${isActive ? 'active' : 'inactive'}:${trailName}`;
  let icon = cache.get(key);
  if (!icon) {
    icon = createCustomIcon(isActive, trailName);
    cache.set(key, icon);
  }
  return icon;
}

export default function TrailMap({
  trails,
  activeTrailId,
  onTrailSelect,
  filterFamilyBiking,
  searchQuery,
}: TrailMapProps) {
  const tileProvider = getTileProvider();
  const hasActiveFilter = filterFamilyBiking || searchQuery.trim().length > 0;
  const iconCache = useMemo(() => new Map<string, L.DivIcon>(), []);

  return (
    <div className="flex-1 relative h-full w-full bg-parchment-base">
      <MapContainer
        center={[-36.85, 174.77]}
        zoom={11}
        zoomControl={false}
        className="w-full h-full"
        style={{ zIndex: 0 }}
      >
        <TileLayer attribution={tileProvider.attribution} url={tileProvider.url} />

        <BoundsController
          trails={trails}
          activeTrailId={activeTrailId}
          filterFamilyBiking={filterFamilyBiking}
          searchQuery={searchQuery}
        />

        {trails.map((trail) => {
          const isActive = trail.id === activeTrailId;
          const matchesFilters = trailMatchesFilters(trail, filterFamilyBiking, searchQuery);
          const shouldRenderRoute = activeTrailId ? isActive : hasActiveFilter && matchesFilters;
          if (!shouldRenderRoute) return null;

          const positions: L.LatLngTuple[] = trail.path.map((p) => [p.lat, p.lng]);

          return (
            <React.Fragment key={`route-${trail.id}`}>
              {/* Outer stroke (background) */}
              <Polyline
                positions={positions}
                pathOptions={{
                  color: isActive ? '#000000' : '#27262b',
                  weight: isActive ? 10 : 3,
                  opacity: isActive ? 0.8 : 0.35,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              {/* Inner stroke */}
              <Polyline
                positions={positions}
                pathOptions={{
                  color: isActive ? '#f9a916' : '#ffffff',
                  weight: isActive ? 4 : 2,
                  opacity: isActive ? 0.9 : 0.55,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
                eventHandlers={{
                  click: () => onTrailSelect(trail.id),
                }}
              />
            </React.Fragment>
          );
        })}

        {/* Parking Markers */}
        {trails.map((trail) => {
          const isActive = trail.id === activeTrailId;
          if (activeTrailId && !isActive) return null;
          if (!trailMatchesFilters(trail, filterFamilyBiking, searchQuery)) return null;

          return (
            <Marker
              key={`parking-${trail.id}`}
              position={[trail.parking.coordinate.lat, trail.parking.coordinate.lng]}
              icon={getOrCreateIcon(iconCache, isActive, trail.name)}
              eventHandlers={{
                click: () => onTrailSelect(trail.id),
              }}
            />
          );
        })}
      </MapContainer>
    </div>
  );
}
