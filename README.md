# Auckland Trails Guide

**Live site: [trail.liu.nz](https://trail.liu.nz)** — open it in any browser, no install.

[![Live site](https://img.shields.io/badge/live-trail.liu.nz-1f6f43)](https://trail.liu.nz) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Interactive map and guide to ~1.5 hour walks in Auckland, New Zealand. Filter by family biking, view elevation profiles, and get driving directions to parking.

## Demo

[![Demo of the Auckland Trail Guide: filtered trail index, elevation profile and 3D terrain](demo-video/poster.jpg)](demo-video/auckland-trails-guide-demo.mp4)

A 37-second walkthrough of the live site — filter the index to family biking,
search for a trail, read its access, elevation and parking notes, then tilt the
map into 3D terrain. The video is silent with on-screen captions; click the
poster to play it.

## Features

- **Interactive Map** — MapLibre GL map on OpenFreeMap vector tiles (OpenStreetMap data, no API key) re-themed to the guide palette, with trailhead clustering and opt-in 3D terrain
- **Aerial Imagery & Flyover (pilot)** — opt-in LINZ aerial imagery with automatic fallback to the atlas basemap, and a user-started 15-second route flyover (static still frame under reduced motion) — see `docs/aerial-imagery-flyover-pilot.md`
- **57 Auckland Trails** — curated walks from central city to west coast
- **Family Biking Filter** — shows only trails suitable for kids on bikes
- **Trail Discovery** — filter by duration and difficulty; sort by duration, distance or name, with shareable URL state
- **Elevation Profiles** — per-trail elevation charts (hand-rolled SVG)
- **Parking Locations** — pinpoints with Google Maps directions link
- **Visitor Advice** — dated official access notes on reviewed trails, plus route sources and geometry review dates
- **Responsive Layout** — sidebar on desktop, scrollable guide above the map on mobile
- **Recovery Controls** — retry failed trail downloads or a lost map context; accessible map zoom and reset

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | React 19 + TypeScript |
| Build | Vite 7 |
| Styling | Tailwind CSS v4 |
| Maps | MapLibre GL main map (OpenFreeMap vector tiles); Leaflet + OSM raster tiles for the `/route-audit` tool |
| Charts | Hand-rolled SVG |
| Icons | Lucide React |
| Deploy | Cloudflare Worker with static assets |

## Getting Started

```bash
npm install
npm run dev        # dev server at http://localhost:3000
npm run build      # production build (see "Deploying" for where it lands)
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
- shore-side trailhead names (wharf, beach, ferry, harbour …) whose route starts
  above 25m — a mis-placed parking marker re-anchors a chained route
- monotonically-increasing elevation profile distances
- consistency between `trails/*.yaml` and `public/trails/<id>.json`
- staleness of `public/route-audit-data.json` vs the trails
- council-geometry fidelity (Hausdorff + mean nearest-point distance against the
  council route in `route-audit-data.json`) for trails that claim a council OBJECTID
- elevation cross-check against the SRTM 30m reference DEM (profiles disagreeing
  with the independent DEM by more than 25m mean / 50m max are flagged)
- flat (all-zero) elevation profiles, which now fail the build
- profiles with no relief signal: every sample identical, or ≥80% of samples
  pinned to one number on a trail long enough to have relief
- a height the description promises but the route never climbs (claim more than
  50m above the profile maximum)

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
visualisation, **not** the modern LiDAR-derived DEM. Where that source has
explicit no-data (water and estuary cells the contour interpolation cannot
resolve), measured heights from the LINZ LiDAR 1m bare-earth DEM
(`s3://nz-elevation`, CC-BY-4.0) fill the gap — see
`data/elevation-gap-fills.json`, regenerated by
`scripts/pilot/lidar-gap-fill.py`; each trail records the count in
`elevationSource.gapSamples`. Gap cells without a measured height fail the
build; heights are never inferred from neighbouring samples. The elevation
cross-check compares every committed profile against the independent SRTM 30m
DEM — regenerate its report after changing trail geometry:

```bash
node scripts/crosscheck-elevation.mjs              # cross-check every trail
node scripts/crosscheck-elevation.mjs --only <id>  # one trail
```

A three-way sample of all 1,710 profile points (2026-09-27) measured the
committed `nzdem8m` profiles and the Mapterhorn DEM behind the 3D tiles against
the SRTM 30m reference: median MAE 5.5 m (nzdem8m) vs 6.2 m (Mapterhorn), with
32/57 and 40/57 trails above 5 m. Re-sourcing profiles from Mapterhorn would
therefore not improve agreement with the reference (better on some trails,
worse on others), so this ~5 m band is the noise floor between coarse DEMs —
not a defect a source swap fixes. Closing the gap needs a finer source (the
LINZ LiDAR DEM), not a different coarse one.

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

### 3D terrain

The 3D button appears on every trail in `npm run dev` and in production alike:
the single gate is the route's `terrain3d.eligible` stamp, generated from
`scripts/lib/terrain3d-approvals.mjs`. There is no feature flag, allowlist, or
dev-only preview mode; if a route lacks the button, approve it in that file and
re-run `npm run sync-trails -- --offline`.

### Aerial imagery and route flyover (pilot)

Two opt-in map controls, prototyped for Mercer Bay Loop in issue #1 and
available on every route:

- **Aerial imagery** (satellite button) swaps the atlas basemap for LINZ
  aerial photography, keeping labels, roads and the route above it. Tile
  failures fall back to the basemap automatically with a retryable alert —
  the drill is real, because LINZ standard access is keyed (the pilot uses
  LINZ's published docs example key; register a site key before expanding).
  See `docs/aerial-imagery-flyover-pilot.md` for access findings, measured
  tile cost and the fallback evidence.
- **Route flyover** ("Fly the route") flies the camera along the selected
  route for 15 seconds at the shared 50° pitch, with smooth bearings and a
  Stop control (Escape works too). Under `prefers-reduced-motion` it shows a
  still pitched view of the whole route instead of animating.

Both are camera/layer context only: neither changes route geometry nor the
committed elevation profile.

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
access:                      # optional: dated planning advice, not live track status
  notes: ["Check tide times before the coastal crossing."]
  sourceUrl: "https://www.aucklandcouncil.govt.nz/en/parks-recreation.html"
  checkedOn: "2026-10-03"   # date the visitor page was checked, separate from geometry review
paceMinPerKm: 12              # optional: overrides the per-difficulty pace
knownIssues:                 # warnings a reviewer has explicitly accepted
  - code: long-segment
    reason: "Council source has a straight section here; no denser source."
    acknowledgedOn: "2026-08-19"
```

Legacy trails were migrated to YAML in the `trails/` directory. Adding a trail now means creating a `trails/<id>.yaml` file and running `npm run sync-trails`.

Access advice is initially recorded for Rangitoto, Tāwhitokino and Karamatura.
Other trails do not imply a current access check. The 3D availability stamp also
does not certify terrain quality; independent terrain and physical-phone checks
remain open in `docs/terrain-validation.md`.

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

## Deploying to Cloudflare

> **Status — cut over to Cloudflare Workers (2026-09-29); Pages retired.** The
> site is live at <https://trail.liu.nz> (its custom domain) and
> <https://auckland-trails-guide.8scms9knt8xcaev53874.workers.dev>, served by a
> Cloudflare **Worker** with static assets via [`cf`](https://github.com/cloudflare/cf).
> The legacy `auckland-trails-guide` Pages project, `wrangler.toml`, and global
> Wrangler are gone, so `master.auckland-trails-guide.pages.dev` no longer
> resolves. Remaining checklist items are below.

### Build output

`npm run build` writes to `.cloudflare/output/v0/workers/default/assets/`
(cf's Build Output), **not** `dist/`. `dist/` was the Pages output directory and
exists only on `master`; with Pages retired there is nothing left to upload with
Wrangler.

### Deploy with cf

```bash
npm install -g cf          # once; needs Node 22+
cf auth login               # once — the Wrangler OAuth token expired 2026-08-28
npm run build
npm run deploy              # = cf deploy; --dry-run builds without uploading
```

A `failed to connect to the docker API` line after the build is harmless: it's
the plugin probing for Cloudflare Containers, which this project doesn't use.

### Cutover checklist (Pages → Workers)

1. [x] `cf auth login`
2. [x] `npm run build && npm run deploy` — first real deploy
3. [x] Move `trail.liu.nz` from Pages to the Worker (`domains` in
       `cloudflare.config.ts`; the Pages domain entry and its CNAME had to go
       first — API error 100117, "hostname already has externally managed DNS")
4. [ ] Browser-verify <https://trail.liu.nz> (trail count, a trail detail,
       `/route-audit`, no console errors)
5. [ ] Re-point bookmarks/scripts away from `master.auckland-trails-guide.pages.dev`
6. [x] Delete the `auckland-trails-guide` Pages project (done with
       `cf pages projects delete … -f`; the alias URL no longer resolves)
7. [x] Remove Wrangler: `npm uninstall -g wrangler` (plus `wrangler.toml`, which
       had no effect on the build — verified by rebuilding without it)

Note: `public/_redirects` was removed as part of step 2 — the Workers API rejects
its catch-all rule (error 100324) and canonicalises a narrow one into a 307 that
breaks `/route-audit`. SPA fallback now comes from `notFoundHandling`. If `master`
is ever deployed to Pages again, `/route-audit` will 404 there (hash routes are
unaffected).

### Retired: Wrangler / Pages

The `auckland-trails-guide` Pages project, `wrangler.toml`, and global Wrangler
were removed on 2026-09-29 — `cf deploy` from this branch is the only deploy
path. Deploying `master` the old way is no longer possible: the project is gone
and the machine's Wrangler OAuth token expired 2026-08-28.

### Environment Variables

None — the build takes no env vars, and there is no rollback flag: a bad 3D
change gets fixed forward.

## Project Structure

```
src/
  trail-repository.ts      Fetches per-trail geometry from public/trails/
  types.ts                 TypeScript interfaces (Trail, TrailInput, etc.)
  App.tsx                  Root layout: sidebar + map
  utils.ts                 cn() helper, bounding-box math
  components/
    Map.tsx                Map renderer dispatcher (lazy MapLibre, WebGL check)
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
