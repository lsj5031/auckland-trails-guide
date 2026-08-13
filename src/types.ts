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

/** Where the trail geometry comes from — authored in trails/*.yaml. */
export interface TrailSource {
  osmRelation?: number;
  osmWays?: number[];
  gpxFile?: string;
  manual?: Coordinate[];
  sourceUrl?: string;
}

/** What an author writes in trails/*.yaml (the input to sync-trails). */
export interface TrailInput {
  id: string;
  name: string;
  description: string;
  distanceKm: number;
  difficulty: "Easy" | "Moderate" | "Hard";
  familyBiking: boolean;
  paceMinPerKm?: number;
  parking: {
    name: string;
    description: string;
    coordinate: Coordinate;
  };
  source: TrailSource;
}

/** Lightweight per-trail metadata used by the list view (no path/elevation). */
export interface TrailSummary {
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
}

export interface Trail extends TrailSummary {
  path: Coordinate[];
  geometry?: TrailGeometrySource;
  elevationProfile: ElevationPoint[];
}
