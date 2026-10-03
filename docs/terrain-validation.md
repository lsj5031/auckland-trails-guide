> Review correction (updated 2026-09-29): production 3D is **enabled on every
> route** — the only gate is the per-route `terrain3d.eligible` stamp, generated
> from `scripts/lib/terrain3d-approvals.mjs`, where `APPROVE_ALL_ROUTES = true`
> today. sync-trails stamps from that file and verify-trails errors if stamp
> and approval disagree, so changing the rollout is a reviewed data change
> (`APPROVE_ALL_ROUTES = false` + edit the list, re-run
> `npm run sync-trails -- --offline`), not a code change. There is no feature
> flag and no rollback switch either — a bad change is fixed forward. The
> earlier E1/E3 completion claims below are historical evidence,
> not release approval: no independent LINZ terrain assessment or physical-device
> validation has been completed, and a SRTM sanity-check pass alone is still
> insufficient to approve a new route. Missing heights are rejected at generation
> time; where the primary source has explicit no-data (water/estuary cells),
> measured heights from the LINZ LiDAR 1m bare-earth DEM fill those cells via
> `data/elevation-gap-fills.json` (counted per trail in `elevationSource.gapSamples`).
>
> Regression verification now covers container-based framing, marker disposal,
> actual terrain/pitch reset on failure, retry, and cache memory/disk round trips.

# Terrain validation — evidence and release record (B4 pilot, E1–E3)

Status: Milestone E record (2026-09-26). Desktop/headless evidence is recorded
here; named physical-device checks remain open (no device access in this
environment) and are listed under "Open device checks" below.

## Local follow-up checks — 2026-10-03

Current local work passes lint/typecheck, 167 tests, strict trail verification
(six acknowledged issues), byte-identical offline regeneration and production
build. Browser checks used Chrome for Testing 153.0.8010.36 on macOS arm64,
against the Vite development server, at 1440×900 and 390×844 with DPR 2.

- Easy walks up to 60 minutes produce 28 cards and 28 map markers; URL state
  restores the controls, Clear filters restores all 57, and empty results leave
  zero markers. The narrow guide panel scrolls to its last card and to visitor
  advice without horizontal overflow.
- Simulated transient summary and trail fetch failures display errors; Retry
  fetches successfully, and selected-trail/back navigation preserves discovery
  state. No unhandled page errors were observed in those checks.
- Rangitoto reveals real hosted terrain at pitch 50. Zoom changes the camera
  by ±1; Reset returns pitch/bearing to 0 and detaches terrain. Forcing actual
  WebGL context loss with `WEBGL_lose_context` shows the recovery screen; Retry
  creates one canvas and one selected marker, starting flat. Map controls
  measure 44×44 CSS pixels, and only one attribution control is present.

These are local browser/interaction checks, not physical-phone performance
measurements or independent terrain accuracy validation. The production site
has not been updated by this follow-up; device checks below remain open.

## Running the B4 pilot preview

```bash
npx vite --port=3000            # from the repo root
# open http://localhost:3000/scripts/pilot/terrain-preview.html
# DEM-failure drill: append ?failterrain=1, or use the "Simulate DEM failure" button
```

Isolated from the app flow by design (no import from `src/`, served only as a
static file). Routes, parking markers, 2D/3D toggle and exaggeration 1.0 are
per plan B4.

## E1 — numerical release criteria assessment

Against the plan's proposed targets (pilot basis: 3 routes, 57-trail cross-check,
SRTM 30m reference; no independent LiDAR ground truth was fetched):

| Dimension | Criterion | Status | Evidence |
|---|---|---|---|
| Height coverage | 100% valid samples, zero silent missing-to-zero | **Not met for legacy data** | Gap-filled profiles remain recorded; new generation rejects missing samples. No affected route is approved for 3D |
| Provenance | Known source/version per enabled route | **Met** | `elevationSource` on every trail (dataset, description, retrieval date); `data/terrain-sources.json` pins delivery + profile + reference sources |
| Terrain delivery vs reference | Stable ground: median ≤2 m, p95 ≤5 m | **Indeterminate** | Pilot measured vs the committed contour-interpolated profile, not LiDAR: MAE ~2.5–3.2 m, p95 ≤8.3 m on stable routes — consistent with the band, not proof of it |
| Complex terrain | Assessed separately | **Met (by exclusion)** | Mercer Bay class measured p95 ~49 m → ineligible; no aggregate hides it |
| Horizontal alignment | p95 ≤10 m where reference supports | **Not independently measured** | Cross-check compares heights at profile positions; no independent horizontal reference was run |
| Staleness | Evidence invalidates on change | **Met** | Cross-check reports carry `inputHash`; verify-trails rejects stale schema/hash; scoped acknowledgements bind `evidenceHash`+`expiresOn` |
| Eligibility | Unassessed/failed cannot pass via general acknowledgement | **Approval withdrawn** | All eligibility stamps are false; coarse SRTM agreement does not establish hosted terrain quality |
| Profiles | Correct position/distance; deterministic; zoom-independent | **Met** | Journey-aware sampling at exact target distances with lat/lng; fixed DEM source; no camera/zoom involvement (verified in code and by the D smoke test) |

Sparse-class caveat honoured: sample counts and full residual distributions are
in `public/terrain-pilot-results.json`; p95 is not overinterpreted for the
3-route classes.

## E2 — verification layers

1. **Unit tests** (129 passing): projection/known-distance (fidelity), no-data
   handling, cache versioning identity, journey sample alignment, audit hash
   invalidation (`scripts/lib/*.test.ts`).
2. **Deterministic repo checks**: `npm run lint` + `npm test` +
   `npm run verify -- --strict` (0 errors, 0 warnings, 4 acknowledged) +
   offline regeneration + `npm run build`. Strict verify is invoked explicitly;
   plain `npm run check` alone is not treated as the release gate.
3. **Real-browser interaction checks** (headless desktop Chrome 141,
   SwiftShader GL, production build): map loads; parking-marker selection
   updates the hash; deep link `#/trail/rangitoto-summit` renders the eligible
   route with its 3D toggle; 3D toggles with real Mapterhorn DEM tiles and
   shows a `role="status"` loading note until the DEM reports in, then the
   provenance note; blocked-DEM drill keeps the flat map usable and
   shows the retryable alert; retry recovers; reset control is keyboard
   focusable; zero console errors. App tests mock the renderer by design and
   are not treated as renderer validation.
4. **Named device checks**: not executed (no device access here) — see below.
5. **Per-route visual review**: pilot routes reviewed in the B4 preview
   (Rangitoto, Westhaven, Mercer Bay). Broader flagged-route review before any
   eligibility expansion is tracked as open work.

### Performance baseline (single sample, directional)

Production build, headless Chrome via SwiftShader (software GL), cold cache,
1400×900, 2026-09-26: canvas ~2.5 s; 3D toggle visible ~2.5 s; initial useful
terrain view **~2.9 s** (inside the ~3 s target even on software rendering);
cold transfer ~596 kB (app+basemap; per-tile terrain transfer sizes are not
reported cross-origin without Timing-Allow-Origin); 4 DEM + 29 basemap tiles
for the pitched Rangitoto view. Real-device fps and warm-load numbers remain
to be recorded; budgets stay provisional until then.

### Relief legibility at true scale

Terrain stays at exaggeration 1.0 (plan B5), so the draped mesh has to carry
the relief on its own. It did not: for the 260 m Rangitoto cone the pitched
3D view measured **no more local detail than the flat basemap** — mean
luminance std 19.3 and mean |detail| 3.46 over the map region (1440×900,
SwiftShader, 2026-09-27), i.e. the surface read as flat. `setLight` at
intensity 1.0 produced byte-identical frames, so lighting is not a lever for a
draped raster.

The renderer now adds a hillshade layer over the *same* DEM while 3D is on
(`TERRAIN_RELIEF_LAYER`, above the basemap, below the route). Shading only —
geometry and elevation are unchanged, so B5 is not violated. Measured on the
same region and camera: std **19.3 → 29.4**, detail **3.46 → 7.10**. The
basemap is untouched: a 2D frame captured before and after a 3D round trip is
pixel-identical (max channel difference 0). Values are directional rendering
measurements, not a perceptual study.

The style spec caps `hillshade-exaggeration` at 1 (values above it fail as an
*async* style error, not a throw); the unit test holds that bound.

### Transition sequencing (2D ↔ 3D)

Toggling 3D used to be one animation against two clocks: `terrainState` flipped
to `ok` and the camera eased to 50° as soon as the source was added, while the
DEM was still in flight. Instrumented with the network throttled to 3 s/tile
(headless Chrome, SwiftShader, 2026-09-27): the camera settled at **+638 ms**
and the first DEM tile landed at **+3127 ms**, leaving ~2.5 s of tilted, empty
plane with no loading affordance — which reads as a hang rather than a load.

The camera now waits. Enabling 3D applies the source, terrain and relief shade
immediately (so the shade filling in on the *flat* map is the progress signal)
but holds pitch at 0 until `map.isSourceLoaded('terrain')` reports the first
tile via `sourcedata`, announced by a `role="status"` note; a 4 s timeout
(`TERRAIN_SETTLE_TIMEOUT_MS`) guarantees a dead endpoint still gets a camera.
Measured after the change: fast network — note +82 → +501 ms, pitch then lands
by ~1.5 s; 3 s/tile — note +39 → +3281 ms, pitch 50 by ~4.1 s, no console
errors. Re-toggling with warm tiles skips the wait entirely (`isSourceLoaded`
is already true), so the note never appears twice in a row. Leaving 3D eases
the camera down first and drops terrain after it lands, so the island does not
flatten in one frame while still in view.

## E3 — rollout and rollback

1. Data-integrity fixes landed independently (Milestones A–C, separate commits).
2. Terrain prototype stayed out of the main flow (static pilot page, B4).
3. Production renderer is gated by one thing: the per-route
   `terrain3d.eligible` stamp generated from
   `scripts/lib/terrain3d-approvals.mjs` (`APPROVE_ALL_ROUTES = true` today,
   so every route gets the toggle). The old feature flag
   (`VITE_ENABLE_3D_TERRAIN`) and the allowlist (`VITE_3D_ROUTE_ALLOWLIST`)
   were deleted as redundant. The negative case is unit-tested: an ineligible
   route shows no 3D toggle.
4. Narrowing or expanding the rollout = edit `APPROVE_ALL_ROUTES` /
   `APPROVED_3D_ROUTES` and re-run `npm run sync-trails -- --offline`;
   mixed eligibility is explicit and expected.
5. **Rollback proof (executed 2026-09-26)**: with `VITE_ENABLE_3D_TERRAIN=false`
   the app serves flat — no 3D toggle is rendered anywhere, the map itself
   still works, verified in a real browser against the production build.
   Rolling back data is by restoring the previous immutable generated JSON
   (per-trail files are content-hashed by the summaries' `version` field).
   Superseded 2026-09-29: the flag was deleted, so this is historical — bad
   changes are fixed forward; the data-restore path above still applies.
6. Failure review: DEM tile failures surface as a retryable alert (drill-tested);
   context loss is caught and offers recovery; no new telemetry platform was
   introduced — review is via the existing audit artifacts and manual reports.

## Open device checks (to complete with hardware access)

- [ ] Named iPhone/Safari check: cold/warm load, pitched pan smoothness,
      context-loss recovery, control reachability.
- [ ] Mid-range Android/Chrome check: same matrix.
- [ ] Record hardware, browser versions, viewport, network condition, and
      first-load bytes on real devices (targets: initial useful view ≤3 s;
      ~30 fps panning after tiles load).
- [ ] Verify reduced-motion preference short-circuits camera animations on
      device (implemented via `prefers-reduced-motion`; unit-level logic only).
