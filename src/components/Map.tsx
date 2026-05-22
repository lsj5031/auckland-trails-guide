import React, { useEffect } from 'react';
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

// Custom hook to fit bounds when active trail changes
function BoundsController({ trails, activeTrailId }: { trails: Trail[]; activeTrailId: string | null }) {
  const map = useMap();
  useEffect(() => {
    if (activeTrailId) {
      const trail = trails.find((t) => t.id === activeTrailId);
      if (trail && trail.path.length > 0) {
        const leafletBounds = L.latLngBounds(trail.path.map((p) => [p.lat, p.lng]));
        map.fitBounds(leafletBounds, { padding: [80, 80] });
      }
    }
  }, [activeTrailId, trails, map]);
  return null;
}

// Marker icon using Lucide rendering
function createCustomIcon(isActive: boolean) {
  const html = renderToStaticMarkup(
    <div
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
      >
        <polygon points="3 11 22 2 13 21 11 13 3 11" />
      </svg>
    </div>,
  );

  return L.divIcon({
    html,
    className: '',
    iconSize: [32, 32],
    iconAnchor: [16, 32],
  });
}

export default function TrailMap({
  trails,
  activeTrailId,
  onTrailSelect,
  filterFamilyBiking,
  searchQuery,
}: TrailMapProps) {
  const tileProvider = getTileProvider();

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

        <BoundsController trails={trails} activeTrailId={activeTrailId} />

        {trails.map((trail) => {
          const isActive = trail.id === activeTrailId;
          const query = searchQuery.toLowerCase().trim();
          const matchesSearch = !query || (trail.name + ' ' + trail.description).toLowerCase().includes(query);
          const isDim = (activeTrailId !== null && !isActive) || (filterFamilyBiking && !trail.familyBiking) || (!matchesSearch);

          const positions: L.LatLngTuple[] = trail.path.map((p) => [p.lat, p.lng]);

          return (
            <React.Fragment key={`route-${trail.id}`}>
              {/* Outer stroke (background) */}
              <Polyline
                positions={positions}
                pathOptions={{
                  color: isActive ? '#000000' : isDim ? '#e2e2e7' : '#27262b',
                  weight: isActive ? 10 : isDim ? 2 : 5,
                  opacity: isDim ? 0.3 : 0.8,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              {/* Inner stroke */}
              <Polyline
                positions={positions}
                pathOptions={{
                  color: isActive ? '#f9a916' : '#ffffff',
                  weight: isActive ? 4 : isDim ? 1 : 3,
                  opacity: isDim ? 0.3 : 0.9,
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
          if (filterFamilyBiking && !trail.familyBiking) return null;

          return (
            <Marker
              key={`parking-${trail.id}`}
              position={[trail.parking.coordinate.lat, trail.parking.coordinate.lng]}
              icon={createCustomIcon(isActive)}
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
