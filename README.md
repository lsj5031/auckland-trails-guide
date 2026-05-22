# Auckland Trails Guide

Interactive map and guide to ~1.5 hour walks in Auckland, New Zealand. Filter by family biking, view elevation profiles, and get driving directions to parking.

## Features

- **Interactive Map** — Leaflet map with CartoDB tiles (no API key required)
- **11 Auckland Trails** — curated walks from central city to west coast
- **Family Biking Filter** — shows only trails suitable for kids on bikes
- **Elevation Profiles** — per-trail elevation charts (recharts)
- **Parking Locations** — pinpoints with Google Maps directions link
- **Responsive Layout** — sidebar on desktop, stacked on mobile

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | React 19 + TypeScript |
| Build | Vite 6 |
| Styling | Tailwind CSS v4 |
| Maps | Leaflet + react-leaflet (CartoDB tiles) |
| Charts | Recharts |
| Icons | Lucide React |
| Deploy | Cloudflare Pages |

## Getting Started

```bash
npm install
npm run dev        # dev server at http://localhost:3000
npm run build      # production build to dist/
npm run preview    # preview production build
```

## Adding a Trail

Trails are defined in `src/data.ts` as an array of `Trail` objects. The type is in `src/types.ts`:

```typescript
interface Trail {
  id: string;                    // url-friendly slug
  name: string;                  // display name
  description: string;           // 2-3 sentence description
  durationMinutes: number;       // estimated time
  distanceKm: number;            // total distance
  familyBiking: boolean;         // suitable for family cycling?
  difficulty: "Easy" | "Moderate" | "Hard";
  parking: {
    name: string;
    description: string;
    coordinate: { lng: number; lat: number };
  };
  path: Coordinate[];            // GPS waypoints for the trail line
  elevationProfile: ElevationPoint[];  // { distance(km), elevation(m) } samples
}
```

## Deploying to Cloudflare Pages

### Automatic (via Git)

1. Push this repo to GitHub/GitLab
2. In Cloudflare Pages dashboard: **Create a project** → connect your git repo
3. Build settings are auto-detected from `wrangler.toml`:
   - **Build command:** `npm run build`
   - **Output directory:** `dist`
4. Deploy

### Manual (via Wrangler CLI)

```bash
npm install -g wrangler
wrangler pages deploy dist --project-name=auckland-trails-guide
```

### Environment Variables

Set `VITE_MAPBOX_ACCESS_TOKEN` in the Cloudflare Pages dashboard if you switch to Mapbox tiles (the app currently uses free CartoDB tiles and does not need this).

## Project Structure

```
src/
  data.ts              Trail data (all 11 walks)
  types.ts             TypeScript interfaces
  App.tsx              Root layout: sidebar + map
  utils.ts             cn() helper, bounding-box math
  components/
    Map.tsx            Leaflet map with trail polylines + markers
    Sidebar.tsx        Trail list, detail view, parking card
    ElevationProfile.tsx  Recharts elevation area chart
```

## Trails

| # | Trail | Location | Distance | Duration | Difficulty | Bike |
|---|-------|----------|----------|----------|------------|------|
| 1 | Cornwall Park & One Tree Hill Loop | Epsom | 5.2 km | 90 min | Moderate | Yes |
| 2 | Tamaki Drive Coastal Path | Ōrākei → Mission Bay | 6.0 km | 80 min | Easy | Yes |
| 3 | Ōrākei Basin Walkway | Ōrākei | 3.5 km | 60 min | Easy | No |
| 4 | Western Springs to Meola Reef | Western Springs | 4.8 km | 75 min | Easy | Yes |
| 5 | Maungawhau / Mount Eden Summit Path | Mount Eden | 2.1 km | 45 min | Easy | No |
| 6 | Pukekawa / Auckland Domain Heritage Loop | Grafton | 4.0 km | 90 min | Easy | Yes |
| 7 | Takaparawhau / Bastion Point & Savage Memorial | Ōrākei | 3.0 km | 60 min | Easy | Yes |
| 8 | Maungauika / North Head Historic Walk | Devonport | 2.5 km | 60 min | Moderate | No |
| 9 | Kitekite Falls Track | Piha | 2.8 km | 75 min | Moderate | No |
| 10 | Muriwai Gannet Colony Walk | Muriwai | 2.5 km | 45 min | Easy | No |
| 11 | Ambury Regional Park Farm Walk | Māngere Bridge | 3.5 km | 60 min | Easy | Yes |
