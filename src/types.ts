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

/** Dated planning advice from an official visitor page; not live track status. */
export interface TrailAccess {
  notes: string[];
  sourceUrl: string;
  checkedOn: string;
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
  /** Authored journey shape; geometry inference is used when absent.
   *  "out-and-back-traced": geometry already contains both legs — never doubled. */
  journeyType?: "loop" | "one-way" | "out-and-back" | "out-and-back-traced" | "unknown";
  parking: {
    name: string;
    description: string;
    coordinate: Coordinate;
  };
  source: TrailSource;
  access?: TrailAccess;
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
  access?: TrailAccess;
  elevationProfile: ElevationPoint[];
  /** Journey accounting; absent in legacy data → treat as unknown. */
  journey?: TrailJourney;
  /** Profile-height provenance; absent in legacy data → unassessed. */
  elevationSource?: ElevationProvenance;
  /** Availability of the optional terrain view; not independent quality validation. */
  terrain3d?: { eligible: boolean };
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
  /** Count of no-data samples (water/coverage gaps) filled with measured
   *  heights from the LINZ LiDAR 1m gap-fill table; absent when there were
   *  none. Fills are measurements of the same ground from a finer survey,
   *  never interpolations from neighbouring samples. */
  gapSamples?: number;
  gapNote?: string;
}

/** Journey accounting: geometry length vs represented journey distance. */
export interface TrailJourney {
  type: "loop" | "one-way" | "out-and-back" | "out-and-back-traced" | "unknown";
  /** Length of the traced geometry itself (km). */
  geometryKm: number;
  /** Distance the elevation chart spans (km); geometry × 2 for outward-only
   *  out-and-backs whose return leg is constructed in the profile. */
  journeyKm: number;
}
