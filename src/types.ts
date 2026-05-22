export interface Coordinate {
  lng: number;
  lat: number;
}

export interface ElevationPoint {
  distance: number; // in km
  elevation: number; // in meters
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
  elevationProfile: ElevationPoint[];
}
