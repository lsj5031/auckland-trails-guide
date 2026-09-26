# Auckland Trails Guide

Interactive map and guide to ~1.5 hour walks in Auckland, New Zealand. Filter by family biking, view elevation profiles, and get driving directions to parking.

## Features

- **Interactive Map** — Leaflet map with CartoDB tiles (no API key required)
- **57 Auckland Trails** — curated walks from central city to west coast
- **Family Biking Filter** — shows only trails suitable for kids on bikes
- **Elevation Profiles** — per-trail elevation charts (hand-rolled SVG)
- **Parking Locations** — pinpoints with Google Maps directions link
- **Responsive Layout** — sidebar on desktop, stacked on mobile

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | React 19 + TypeScript |
| Build | Vite 6 |
| Styling | Tailwind CSS v4 |
| Maps | Leaflet + react-leaflet (CartoDB tiles) |
| Charts | Hand-rolled SVG |
| Icons | Lucide React |
| Deploy | Cloudflare Pages |

## Getting Started

```bash
npm install
npm run dev        # dev server at http://localhost:3000
npm run build      # production build to dist/
npm run preview    # preview production build
```

### Verifying trail data

Run the trail data sanity checks after pulling new changes or before opening a PR:

```bash
npm run verify           # quick data sanity report (exit 1 only on hard errors)
npm run verify -- --strict   # also fail on warnings (use in CI)
npm run check            # tsc + verify-trails + vitest, all together
```

`npm run verify` checks every entry in `public/trails/<id>.json` for:

- required fields (id, name, parking, path, elevation profile, etc.)
- coordinates inside the Auckland bounding box
- path distance vs declared `distanceKm`
- long straight-line segments and sparse traces
- parking near the path start
- monotonically-increasing elevation profile distances
- consistency between `trails/*.yaml` and `public/trails/<id>.json`
- staleness of `public/route-audit-data.json` vs the trails
- council-geometry fidelity (Hausdorff + mean nearest-point distance against the
  council route in `route-audit-data.json`) for trails that claim a council OBJECTID
- elevation cross-check against the SRTM 30m reference DEM (profiles disagreeing
  with the independent DEM by more than 25m mean / 50m max are flagged)
- flat (all-zero) elevation profiles, which now fail the build

A reviewer can explicitly accept a known warning by adding a `knownIssues` block
to the trail's YAML (see below); `--strict` still fails on every *un*acknowledged
warning. CI runs `npm run verify -- --strict`.

If the audit JSON is stale, regenerate it with:

```bash
node scripts/build-route-audit-view.mjs   # fetches latest Auckland Council paths
```

Profiles use the LINZ national 8m DEM (`nzdem8m`, via OpenTopoData) as the
primary elevation source. OpenTopoData describes `nzdem8m` as an interpolation
of LINZ 1:50,000 20 m contours — a cartographic product suitable for
visualisation, **not** the modern LiDAR-derived DEM. The elevation cross-check
compares every committed profile against the independent SRTM 30m DEM —
regenerate its report after changing trail geometry:

```bash
node scripts/crosscheck-elevation.mjs              # cross-check every trail
node scripts/crosscheck-elevation.mjs --only <id>  # one trail
```

### Syncing trail geometry

Trail geometry is managed with a YAML-driven pipeline. `sync-trails.mjs` reads metadata from `trails/*.yaml` and resolves geometry from OSM, GPX files, or manual coordinates, writing one `public/trails/<id>.json` per trail (plus a lightweight `public/trail-summaries.json`).

```bash
npm run sync-trails              # sync all trails (fetches OSM data, calls elevation API)
npm run sync-trails -- --only <id>   # sync just one trail
npm run sync-trails -- --offline     # deterministic regen from committed JSON (no network)
npm run sync-trails -- --no-elevation # skip elevation API
npm run sync-trails -- --refresh-elevation  # reuse existing geometry; refresh elevation + duration only
```

After the first run, OSM data and elevations are cached locally (`.osm-cache/`, `.elevation-cache/`), so subsequent runs are fast and offline-capable.

`--offline` re-derives every YAML-authored field but reuses the committed
geometry/elevation (no network), so CI runs it and fails the build if the
regenerated `public/` data differs from what is committed — i.e. when a
`trails/*.yaml` edit wasn't followed by `npm run sync-trails`.

## Adding a Trail

### Quick workflow

1. Create `trails/<id>.yaml` with metadata and geometry source
2. Run `npm run sync-trails -- --only <id>` to resolve geometry
3. Run `npm run dev` to preview on the map

### Trail metadata (YAML)

Trails are authored in `trails/*.yaml` files and validated against a shared schema
(`scripts/lib/schema.mjs`, backed by `yaml` + `zod`; the TypeScript mirror is
`src/types.ts` `TrailInput`). Typos or unknown keys fail the sync/verify step
instead of being silently ignored:

```yaml
id: my-new-trail
name: "My New Trail"
description: "A scenic walk through native bush…"
distanceKm: 5.2
difficulty: Moderate
familyBiking: false
parking:
  name: "Trailhead carpark"
  description: "Gravel carpark at the end of Road"
  coordinate: { lng: 174.5, lat: -36.8 }
source:
  # Choose ONE of the following:
  osmRelation: 12345           # OSM route=hiking relation
  osmWays: [567, 890, 1234]    # OSM way IDs (greedy-chained from parking)
  gpxFile: my-new-trail.gpx   # GPX file in trails/ directory
  manual:                      # raw [lng, lat] pairs
    - [174.507819, -37.039490]
    - [174.508133, -37.039974]
  council:                     # fetch geometry from the Auckland Council ArcGIS layer
    objectId: 433
    itemId: 232
  sourceUrl: "https://…"       # optional: canonical source link
```

Optional fields (validated by `scripts/lib/schema.mjs`, mirrored in `src/types.ts`):

```yaml
durationMinutes: 60          # walking time; otherwise derived from description/pace
geometrySource: osm          # council | official-map-trace | osm | manual
quality: partial             # verified | partial | manual-review-needed
reviewedOn: "2026-08-19"
sourceIds: ["relation/12345"]
reviewNotes: "How the geometry was derived."
paceMinPerKm: 12              # optional: overrides the per-difficulty pace
knownIssues:                 # warnings a reviewer has explicitly accepted
  - code: long-segment
    reason: "Council source has a straight section here; no denser source."
    acknowledgedOn: "2026-08-19"
```

Legacy trails were migrated to YAML in the `trails/` directory. Adding a trail now means creating a `trails/<id>.yaml` file and running `npm run sync-trails`.

For a new Auckland Council trail, scaffold the YAML straight from the council
ArcGIS layer instead of hand-tracing:

```bash
node scripts/scaffold-council-trail.mjs --objectid 433                    # id from council name
node scripts/scaffold-council-trail.mjs --objectid 433 --id my-slug       # explicit id
node scripts/scaffold-council-trail.mjs --objectid 433 --dry-run          # print without writing
```

The scaffold uses `source: council`, so `sync-trails` re-fetches the geometry
from the council layer on demand (cached in `.council-cache/`; delete it to
force a refresh). Review the scaffolded `difficulty`, `familyBiking`, parking,
and description before setting `quality: verified`.

To re-trace an existing council-sourced trail from the authoritative ArcGIS
layer (e.g. to restore points lost to hand-simplification):

```bash
node scripts/retrace-council.mjs --only <id> --dry-run   # preview
node scripts/retrace-council.mjs --only <id>             # write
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
  trail-repository.ts      Fetches per-trail geometry from public/trails/
  types.ts                 TypeScript interfaces (Trail, TrailInput, etc.)
  App.tsx                  Root layout: sidebar + map
  utils.ts                 cn() helper, bounding-box math
  components/
    Map.tsx                Leaflet map with trail polylines + markers
    Sidebar.tsx            Trail list, detail view, parking card
    ElevationProfile.tsx   Hand-rolled SVG elevation chart
public/
  trails/                  Auto-generated per-trail geometry (do not edit)
  trail-summaries.json     Auto-generated lightweight list metadata
  route-audit-data.json    Council route audit snapshot
  elevation-crosscheck.json  LINZ nzdem8m vs SRTM disagreement report
trails/
  *.yaml                   Authored trail metadata + geometry source
scripts/
  sync-trails.mjs          Generates public/trails/ from trails/*.yaml
  verify-trails.mjs        Trail data sanity checks
  scaffold-council-trail.mjs  Scaffolds trails/<id>.yaml from a council OBJECTID
  crosscheck-elevation.mjs Cross-checks profiles against the SRTM 30m DEM
  retrace-council.mjs      Re-traces a trail from Auckland Council ArcGIS geometry
  lib/
    council.mjs            Auckland Council ArcGIS client + caching
    overpass.mjs           OSM Overpass API client + caching (multi-host fallback)
    stitch-ways.mjs        Greedy way-chain algorithm
    gpx.mjs                GPX file parser
    elevation.mjs          OpenTopoData LINZ nzdem8m client + caching (fails loud, no 0m fallback)
    elevation-crosscheck.mjs  SRTM 30m reference client + caching
    fidelity.mjs           Hausdorff + mean nearest-point geometry fidelity metrics
    utils.mjs              Shared helpers (haversine, simplify, format)
```

## License

MIT