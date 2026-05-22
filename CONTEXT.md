# Auckland Trails Guide — Context

## Domain

An interactive web app for discovering ~1.5 hour walking trails in Auckland, New Zealand. Targets locals and visitors looking for accessible, family-friendly walks with practical info (parking, duration, difficulty, biking suitability).

## Data Model

Core entity is `Trail` (defined in `src/types.ts`):

- **id** — URL-safe slug used for map highlighting and selection
- **name** — Display name (bilingual Māori/English where official)
- **description** — 2-3 sentence natural-language summary
- **durationMinutes / distanceKm** — Estimated time and length
- **familyBiking** — Boolean; if true, the trail card shows "Family Bike" badge, and a filter button hides non-bike trails
- **difficulty** — One of "Easy" / "Moderate" / "Hard" (shown as a badge)
- **parking** — `{ name, description, coordinate }` rendered in the detail card with a "Get Directions" link (Google Maps)
- **path** — Array of `{ lng, lat }` waypoints rendered as Leaflet polylines
- **elevationProfile** — Array of `{ distance(km), elevation(m) }` points rendered as a Recharts area chart

## Architecture

```
src/data.ts  ──→  App.tsx  ──→  Sidebar.tsx  (list/detail views)
                    │
                    └──→  Map.tsx  (Leaflet polylines + parking markers)
                              │
                              └──→  ElevationProfile.tsx  (Recharts chart)
```

State is minimal: a single `activeTrailId` (string | null) in `useState`. Null shows the trail list; set shows the detail view. Map always renders all trails, dimming inactive ones.

## Design Decisions

- **No router**: Single-page app with declarative list/detail toggle — no need for react-router
- **Leaflet over Mapbox**: CartoDB raster tiles are free and don't require an API key; Mapbox GL is included for future swap but not active
- **Static SPA**: No server-side rendering needed. The app is a pure static site that deploys to Cloudflare Pages
- **No state library**: useState is sufficient for this scope
- **Tailwind v4**: Uses `@theme` for a custom palette (parchment-base, muted-sage, goldenrod-pop, etc.) and `@tailwindcss/vite` plugin
- **All coordinates use** `{ lng, lat }` order (GeoJSON convention)

## Adding Trails

Edit `src/data.ts` (the `TRAILS` array). Each trail needs:
1. Accurate GPS waypoints along the route (the map draws polylines between them)
2. Elevation samples at key distance points
3. Correct parking coordinates (verified against Google Maps / Auckland Council data)
4. Realistic `familyBiking` assessment: generally true if the trail is fully paved with gentle grades and no stairs

## Deploy

- **Platform**: Cloudflare Pages
- **Config**: `wrangler.toml` (build command, output dir)
- **SPA fallback**: `public/_redirects` → `/* /index.html 200`
- **Build**: `npm run build` → outputs to `dist/`

## Trails Index

All 11 trails span these Auckland regions:
- **Central isthmus**: Mt Eden, Auckland Domain, Cornwall Park
- **Eastern waterfront**: Tamaki Drive, Ōrākei Basin, Bastion Point
- **Devonport / North Shore**: North Head
- **West Coast**: Kitekite Falls (Waitākere), Muriwai Gannet Colony
- **South**: Ambury Regional Park (Māngere)
