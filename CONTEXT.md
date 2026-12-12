# Auckland Trails Guide — Context

## Domain

An interactive web app for discovering accessible walking and biking trails in Auckland, New Zealand. Targets locals and visitors looking for ~1.5 hour walks with practical info (parking, duration, difficulty, biking suitability).

## Data Model

Core entity is `Trail` (defined in `src/types.ts`):

- **id** — URL-safe slug used for map highlighting and selection
- **name** — Display name (bilingual Māori/English where official)
- **description** — 2-3 sentence natural-language summary
- **durationMinutes / distanceKm** — Estimated time and length
- **familyBiking** — Boolean; if true, the trail card shows a "Family Bike" badge, and a filter button hides non-bike trails
- **difficulty** — One of "Easy" / "Moderate" / "Hard" (shown as a badge)
- **parking** — `{ name, description, coordinate }` rendered in the detail card with a "Get Directions" link (Google Maps)
- **path** — Array of `{ lng, lat }` waypoints rendered as map polylines
- **elevationProfile** — Array of `{ distance(km), elevation(m) }` points rendered as a hand-rolled SVG area chart

## Architecture

```
trail-repository.ts  ──→  App.tsx  ──→  Sidebar.tsx  (thin shell)
     ↑                                    ├── TrailListView.tsx   (list + filter)
  public/trails/<id>.json                 └── TrailDetailView.tsx  (detail card + parking + elevation chart)
     ↑                                           │
  sync-trails.mjs                                └── ElevationProfile.tsx  (SVG area chart — no Recharts)
     ↑
  trails/*.yaml

ErrorBoundary.tsx  (wraps entire App)
```

### Data flow

- **App.tsx** calls `loadTrailSummaries()` and, on selection, `getTrailById()` from the trail-repository seam, holding `activeTrailId` (string | null) plus the selected trail's geometry.
- **Sidebar** is a thin shell that reads `activeTrailId` to decide which view to render:
  - `null` → `TrailListView` (shows filtered list, filter toggle button, trail count footer)
  - set → `TrailDetailView` (shows trail name, badges, description, parking with directions, elevation chart)
- **Map.tsx** reads both state values. It dims inactive trails and also dims non-family-biking trails when the filter is active. Parking markers are hidden for dimmed/filtered trails.
- **trail-repository.ts** fetches `public/trail-summaries.json` (list metadata) and per-trail `public/trails/<id>.json` (geometry, on demand) behind `loadTrailSummaries()` and `getTrailById()` — a seam that isolates data source decisions. Today it loads static JSON; a future API adapter would implement the same interface.
- **tile-provider.ts** wraps the map's tile/style sources behind exported constants: the OpenFreeMap vector style, the Mapterhorn terrain DEM (with its relief hillshade layer), and the opt-in LINZ aerial imagery source (pilot).
- **ErrorBoundary.tsx** wraps the entire app with a styled fallback UI (refresh button, expandable error details).

### Architectural seams

1. **TrailRepository** (`src/trail-repository.ts`) — Interface: `loadTrailSummaries(): Promise<TrailSummary[]>` and `getTrailById(id: string): Promise<Trail | undefined>`. Currently fetches static JSON from `public/`; `getTrailById` downloads only the selected trail's geometry. To swap in a remote API, replace the implementation behind these functions — no callers need to change.

2. **TileProvider** (`src/tile-provider.ts`) — Exported source constants: `MAP_STYLE_URL` (OpenFreeMap Positron), `TERRAIN_SOURCE`/`TERRAIN_RELIEF_LAYER`/`TERRAIN_EXAGGERATION` (Mapterhorn DEM + hillshade), and `AERIAL_SOURCE`/`AERIAL_SOURCE_ID`/`AERIAL_LAYER_ID` (LINZ aerial, opt-in pilot). Each carries its own attribution; the map component installs them behind user toggles with failure fallbacks.

3. **Flyover** (`src/flyover.ts`) — Pure camera-plan maths for the 15-second route flyover (issue #1 pilot): path metrics, smoothed tangential bearings (circular mean, no wrap flips), frame sampling, the reduced-motion still frame, and the eye-altitude/clearance check that mirrors MapLibre's `getCameraAltitude()`. No MapLibre import — the map component applies frames with `jumpTo`.

## Design Decisions

- **No router**: Single-page app with declarative list/detail toggle — no need for react-router
- **CartoDB raster tiles over Mapbox**: Free, no API key required; attribution bundled as a seam for future swaps
- **Static SPA**: No server-side rendering needed. Deploys to Cloudflare Pages as a pure static site
- **No state library**: Two useState hooks in App.tsx are sufficient for this scope
- **Hand-rolled SVG chart over Recharts**: The elevation profile renders 5-9 data points. Adding a ~200 KB Recharts + D3 dependency was overkill. The SVG chart is 100 lines of React and handles hover/tooltip natively.
- **Tailwind v4**: Uses `@theme` for a custom palette (parchment-base, muted-sage, goldenrod-pop, etc.) and the `@tailwindcss/vite` plugin
- **All coordinates use** `{ lng, lat }` order (GeoJSON convention)

## State Management

`App.tsx` manages two pieces of state:

| State | Type | Default | Purpose |
|-------|------|---------|---------|
| `activeTrailId` | `string \| null` | `null` | Null shows the trail list; set shows the detail view. The map fits bounds to the selected trail. |
| `filterFamilyBiking` | `boolean` | `false` | When true, both the Sidebar list and Map dim/hide trails that aren't family-biking suitable. |

Both are passed to both `Sidebar` and `Map` — the filter is applied consistently across the entire UI.

## Trails Index

The app includes **57 trails** spanning these Auckland regions:

- **Central isthmus**: Mt Eden, Auckland Domain, Cornwall Park, Dove-Myer Robinson Park / Judges Bay, Ōwairaka / Mt Albert Summit, Monte Cecilia Park
- **Eastern waterfront**: Tamaki Drive, Ōrākei Basin, Bastion Point, Tahuna Tōrea, Achilles Point to St Heliers
- **North Shore**: North Head, Onepoto Domain, Tuff Crater, Milford to Takapuna, Te Atatū Peninsula
- **West Coast**: Kitekite Falls (Waitākere), Muriwai Gannet Colony, Mercer Bay Loop, Bethells Beach, Omanawanui Track, Comans Track and Mercer Bay Loop, Te Waha Point, Slip/Pipeline/Beveridge Loop, Te Henga Walkway, Karamatura to Mount Donald McLean, Weona Westmere Coastal
- **South**: Ambury Regional Park, Māngere Lagoon, Māngere Mountain, Ōtuataua Stonefields
- **North of Auckland**: Long Bay, Shakespear Regional Park, Wenderholm, Tāwharanui, Tāwharanui Point Loop, Ōrewa Estuary
- **South-East**: Howick Foreshore, Maraetai Beach, Waitawa Regional Park, Duder Farm, Ōmana Regional Park, Blockhouse Bay, Cossey Massey Loop (Hunua), Wairoa Loop and Suspension Bridge (Hunua), Tawhitokino Beach Path, Pakuranga Rotary Walkway, Tapapakanga Coastal Loop, Tapapakanga Historic Loop
- **North-West**: Western Springs / Meola Reef, Hobsonville Point
- **Central**: Waiatarua Wetland, Waiatarua Reserve
- **Islands**: Rangitoto Island Summit Track

16 trails are marked `familyBiking: true` (shared paths with council cycling times, flat paved surfaces). The filter shows only these trails when toggled.

## Adding Trails

Create a new `trails/<id>.yaml` file with metadata and geometry source, then run `npm run sync-trails`:

1. A unique URL-safe `id` (used as a slug and filename)
2. Accurate GPS waypoints as the geometry source (manual coords, OSM relation/ways, or GPX file)
3. Parking coordinates (verified against Google Maps / Auckland Council data)
4. Realistic `familyBiking` assessment: generally true if the trail is fully paved with gentle grades and no stairs

See README.md "Syncing trail geometry" and "Adding a Trail" sections for the full YAML schema and workflow.

## Testing

- **Framework**: Vitest + React Testing Library + jsdom
- **Command**: `npm test` (runs `vitest run`)
- **Test files** are co-located next to their source files (e.g., `ElevationProfile.test.tsx` next to `ElevationProfile.tsx`)
- **Test helpers**: `src/__tests__/trail-helpers.ts` provides `createMockTrail()` and `createMockTrails()` for reusable test data
- **Setup**: `src/test-setup.ts` imports jest-dom matchers and stubs `fetch` to serve the trail JSON files from disk
- **Coverage**: trail-repository, tile-provider, flyover, ElevationProfile, TrailListView, TrailDetailView, the MapLibre map component (framing, terrain lifecycle, aerial fallback, flyover controls)

## Deploy

- **Platform**: Cloudflare Worker with static assets — the site is live at
  `https://trail.liu.nz` (custom domain) and the workers.dev URL. The legacy
  Pages project was **deleted** 2026-09-29, along with `wrangler.toml` and the
  global `wrangler` install, so `cf deploy` is the only deploy path
  (README → Deploying to Cloudflare)
- **Custom domain**: `trail.liu.nz`, moved off the Pages project 2026-09-29 —
  `cloudflare.config.ts` → `"domains": ["trail.liu.nz"]` (becomes
  `routes: [{ pattern, custom_domain: true }]`). It also sets
  `"workersDev": true` / `"previewUrls": true` explicitly: with routes present,
  `cf` defaults both to **false** and silently kills the workers.dev URL
  (error 1042).
- **3D terrain**: **enabled on every route**, in dev and prod alike — the only
  gate is the route's `terrain3d.eligible` stamp, generated from
  `scripts/lib/terrain3d-approvals.mjs` (`APPROVE_ALL_ROUTES = true` today);
  verify-trails errors if stamp and approval disagree. No feature flag, no
  allowlist env var, no dev-only preview. To narrow: set
  `APPROVE_ALL_ROUTES = false` + edit the list, run
  `npm run sync-trails -- --offline`. Details: `docs/terrain-validation.md`.
- **Config**: `cloudflare.config.ts` (cf/Workers). `wrangler.toml` was deleted
  2026-09-29 with the Pages project — it had no effect on the build (verified
  by rebuilding without it)
- **SPA fallback**: `assets.notFoundHandling: "single-page-application"` — there
  is **no `public/_redirects`**: Workers rejects the Pages catch-all
  `/* /index.html 200` (API error 100324, "infinite loop") at upload time, and a
  narrow `/route-audit /index.html 200` rule came back as a 307 to `/`, which
  would break `App.tsx`'s `pathname === '/route-audit'` check. Routing is
  hash-based (`src/route.ts`), so every real request is `/` anyway. Consequence:
  if `master` is ever deployed to Pages again, `/route-audit` 404s there.
- **Headers**: `public/_headers` — 3 cache rules, confirmed applied on Workers
- **Build**: `npm run build` → `.cloudflare/output/v0/workers/default/assets/`
  (`dist/` on `master`, which has no Cloudflare Vite Plugin)
- **Deploy**: `npm run deploy` (= `cf deploy`)
