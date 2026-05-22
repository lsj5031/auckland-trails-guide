export interface Coordinate {
  lng: number;
  lat: number;
}

export interface ElevationPoint {
  distance: number; // in km
  elevation: number; // in meters
}

export type TrailGeometryQuality = "verified" | "partial" | "manual-review-needed";

export interface TrailGeometrySource {
  source: "council" | "official-map-trace" | "osm" | "manual";
  quality: TrailGeometryQuality;
  reviewedOn: string;
  sourceIds: string[];
  sourceUrl?: string;
  notes?: string;
}

export interface Trail {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  distanceKm: number;
  familyBiking: boolean;
  difficulty: "Easy" | "Moderate" | "Hard";
  parking: {
    name: string;
    description: string;
    coordinate: Coordinate;
  };
  path: Coordinate[];
  geometry?: TrailGeometrySource;
  elevationProfile: ElevationPoint[];
}
