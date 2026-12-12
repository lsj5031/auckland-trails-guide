# Aerial imagery + route flyover pilot — Mercer Bay Loop (issue #1)

Status: pilot shipped 2026-12-04 as an **opt-in** pair of controls (aerial
imagery toggle, route flyover). Nothing is on by default and no rollout
decision has been made. Evidence in this doc comes from a real Chrome session
against the Vite dev server (desktop 1440×900 and phone 390×844) plus curl
probes against the LINZ endpoint.

## Scope

- One route in depth: **Mercer Bay Loop** (`public/trails/mercer-bay-loop.json`,
  2.07 km coastal cliff loop, committed profile max **261 m**).
- The controls are generic (any route gets them); only the *evidence* is
  Mercer Bay-specific, matching the issue's "validate on one route first".
- Terrain, exaggeration (1.0), route geometry and the committed elevation
  profile are untouched. Imagery is visual context only — it is **not**
  evidence about profile accuracy (the terrain pilot measured p95 ~49 m
  disagreement at Mercer Bay cliffs; see `docs/terrain-provider-decision.md`).

## LINZ aerial imagery — access findings

Endpoint: `https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/{z}/{x}/{y}.webp`
(LINZ Basemaps XYZ, Web Mercator Quad, webp).

1. **A key is required.** The first probe returned `200` with *and* without
   `?api=…` — but every one of those 200s carried `x-cache: Hit from
   cloudfront`. On a cache **miss** the key-free request returns
   `400 {"message":"API Key Invalid: missing"}` at every zoom tested
   (z14–z18). Key-free access is an accident of CDN caching, not a service.
2. **LINZ's published docs example key works** on cache misses at z14–z18
   (`Miss from cloudfront` → `200`). The pilot uses that key
   (`AERIAL_DOCS_KEY` in `src/tile-provider.ts`) and says so in code: it is
   LINZ's own example, rate-limited standard access (1,000 req/min,
   1M req/month, dynamic keys renewed after 90 days). **Before expanding
   beyond the pilot, register with basemaps@linz.govt.nz for our own key**
   (developer access for public sites).
3. **Coverage at Mercer Bay Loop** (Piha, ~174.482°E 36.986°S): z15–z17 tiles
   all resolve; the framed desktop view sits at z17 and every tile in the
   viewport loaded. Response headers on every tile: `access-control-allow-origin: *`,
   `content-type: image/webp`, `cache-control: public, max-age=604800,
   stale-while-revalidate=86400`.
4. **Attribution** (required, carried on the source so MapLibre's control
   shows it, plus an on-map note while the layer is on): "Sourced from LINZ
   CC BY 4.0 — Imagery Basemap contributors", linking LINZ's attribution page.

### Measured in-browser (Chrome, dev server, Mercer Bay framed view)

Captured with the browse network recorder across a page reload + aerial
toggle (25 aerial tile requests, all z17):

| Metric | Value |
|---|---|
| Tiles requested | 25 (all z17) |
| Failures | 0 |
| Transfer | 341,230 B total · 13,649 B mean |
| Duration per tile | median 32 ms · max 470 ms (cold CDN miss) · min 8 ms |
| CDN | 17 hits / 8 misses |

Warm reloads afterwards showed zero new tile requests (7-day cache), so the
toggle's repeat cost is ~0; the cold cost of one framed Mercer Bay view is
~0.34 MB on top of the basemap.

## Matched-camera comparison

Same camera for both layers (the toggle never moves the camera; framing comes
from `cameraForBounds` on the route). Screenshots in `docs/pilot-assets/`:

| File | View |
|---|---|
| `basemap-desktop.png` / `aerial-desktop.png` | 1440×900, atlas basemap vs LINZ imagery |
| `basemap-phone.png` / `aerial-phone.png` | 390×844, mobile map dialog, same pair |
| `fallback-drill.png` | offline drill: imagery refused, basemap intact |
| `flyover-mercer-bay.mp4` | 15 s flyover recording (21.5 s capture incl. lead-in) |

Pixel diffs (browse `screenshot_diff`, same camera, threshold 0.1): desktop
**59.5%** of pixels changed, phone **82.7%** — the imagery layer renders and
dominates the frame while labels/roads/route stay above it (imagery is
inserted below the first symbol layer).

**Legibility reading (to be confirmed by human review of the attached
screenshots — the automated environment could not view images):** the aerial
photo shows the cliff edge, the track cut and the turn structure directly,
which the flat vector basemap only implies through contour-free shading. The
automated checks prove the layer renders and loads; the perceptual judgement
is deliberately left to the reviewer.

## Fallback drill (verified)

With the tab forced offline, toggling aerial on:

1. the imagery tile fetch fails (`AJAXError: Failed to fetch`);
2. the map error handler removes the aerial layer **and** source;
3. the toggle flips itself back off (`aria-pressed="false"`);
4. a `role="alert"` appears: "Aerial imagery is unavailable right now —
   showing the atlas basemap." with the failing URL;
5. the OpenFreeMap basemap, route line and 3D terrain are untouched
   (unit-tested: terrain stays attached and pitched when aerial fails);
6. back online, "Retry aerial imagery" re-adds the layer and the imagery note
   returns (verified in the browser).

This drill is real, not theoretical: without a key every cache-miss tile 400s,
so the fallback is what stands between the user and a blank map.

## Route flyover

`src/flyover.ts` (pure, unit-tested) + playback in `MapLibreTrailMap.tsx`:

- **15 seconds**, user-started ("Fly the route"), **stoppable** ("Stop
  flyover" button and Escape). Frames are precomputed at 50 ms spacing and
  sampled per animation frame, so playback tracks the display refresh rate.
- **Smooth turns**: bearings are circular means over a ±750 ms window, so a
  closed loop like Mercer Bay never whips the camera (unit test: no
  consecutive bearing step ≥ 90°).
- **Route in frame**: the base zoom comes from the same `cameraForBounds`
  framing the flat view uses, +0.35 toward the track; eased pacing (slow
  start/landing).
- **Pitch 50°**, shared with the 3D toggle, so the two compose: with 3D on the
  flyover flies the draped terrain; with 3D off it flies the flat map. The
  flyover never attaches or detaches terrain itself.
- **Terrain clearance**: eye altitude reproduces MapLibre 6.11.2's
  `getCameraAltitude()` exactly (verified against the library source:
  `cos(pitch)·(0.5/tan(fov/2)·height)/pixelsPerMeter`, fov 36.87°, 512 px
  tiles, R 6371008.8), minus the centre elevation term, which is treated as
  sea level to stay conservative. At the pilot's zoom range the eye sits
  ~3,300 m (desktop z14) to ~1,290 m (phone ~700 px pane, z15) above the
  look-at point — ≥ ~1,000 m above Mercer Bay's 261 m profile max everywhere
  the flyover operates. `terrainClearanceMeters()` is unit-tested against the
  committed profile.
- **Reduced motion**: `prefers-reduced-motion` replaces the flight with a
  single pitched still frame (whole route in frame, mid-route tangent) plus a
  status note; no animation is scheduled (unit-tested).
- Markers are not rebuilt while the camera moves (a `moveend` fires per
  frame); they refresh once when the flight stops. A new selection, Reset,
  WebGL-context loss or unmount cancels the flight.

## What is deliberately out of scope

- No video export, no elevation-profile validation, no per-route eligibility
  stamps for either control (the issue tracks those separately).
- No rollout: both controls are opt-in; nothing changes for a user who never
  clicks them.

## Open items

- [ ] Human review of the matched screenshots for the legibility judgement
      (cliff edge + turns) — the automated environment could not view images.
- [ ] Register a LINZ key for this site before any expansion past the pilot.
- [ ] Physical-device checks (iPhone/Safari, mid-range Android): flyover
      smoothness, aerial tile cost on mobile networks — same list as
      `docs/terrain-validation.md` "Open device checks".
- [ ] Decide expansion (imagery on more routes? flyover tuning?) based on the
      review above; keep elevation accuracy arguments out of it.

## Recommendation

The imagery layer is cheap (~0.34 MB cold per route view, 0 warm), fails
safe, and adds the one thing the vector basemap cannot show — the ground
itself at the cliff edge. Worth expanding **if** the human review confirms
legibility and a site-specific LINZ key is registered. The flyover is a
nice-to-have demonstrator: keep it opt-in as shipped, gather the device
checks, and only then consider promoting it (e.g. linking it from the trail
detail card).
