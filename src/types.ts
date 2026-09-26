export interface Coordinate {
  lng: number;
  lat: number;
}

export interface ElevationPoint {
  distance: number; // in km
  elevation: number; // in meters
  /** Position the height was sampled at (written by the sync pipeline; older
   *  profiles may omit it). Consumers must treat absence as unassessed. */
  lat?: number;
  lng?: number;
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
  /** Fetch geometry directly from the Auckland Council ArcGIS layer. */
  council?: {
    objectId: number;
    itemId?: number;
  };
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
  /** Explicit walking time (minutes); when absent, sync derives pace × distance. */
  durationMinutes?: number;
  parking: {
    name: string;
    description: string;
    coordinate: Coordinate;
  };
  source: TrailSource;
  /** Geometry provenance authored in YAML; sync falls back to computed values. */
  geometrySource?: TrailGeometrySource["source"];
  quality?: TrailGeometryQuality;
  reviewedOn?: string;
  sourceIds?: string[];
  reviewNotes?: string;
  /** Warnings a reviewer has explicitly accepted (see verify-trails.mjs). */
  knownIssues?: {
    code: string;
    reason?: string;
    acknowledgedOn?: string;
    /** Evidence hash the acknowledgement was reviewed against; a changed
     *  underlying input requires re-review before the acknowledgement counts. */
    evidenceHash?: string;
    /** Review-by date (YYYY-MM-DD) for time-sensitive acknowledgements. */
    expiresOn?: string;
  }[];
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
  /** Content hash of public/trails/<id>.json, used to cache-bust the per-trail fetch. */
  version?: string;
}

export interface Trail extends TrailSummary {
  path: Coordinate[];
  geometry?: TrailGeometrySource;
  elevationProfile: ElevationPoint[];
}

/** Optional per-trail elevation provenance written by the sync pipeline.
 *  An absent field means unassessed — never implicitly approved. */
export interface ElevationProvenance {
  /** Dataset id (e.g. "nzdem8m"). */
  dataset: string;
  /** Human-readable source description, including processing caveats. */
  description: string;
  /** Retrieval date (YYYY-MM-DD). */
  retrievedOn: string;
}
