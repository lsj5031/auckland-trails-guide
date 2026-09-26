# Terrain validation — evidence and release record (B4 pilot, E1–E3)

Status: Milestone E record (2026-09-26). Desktop/headless evidence is recorded
here; named physical-device checks remain open (no device access in this
environment) and are listed under "Open device checks" below.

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
| Height coverage | 100% valid samples, zero silent missing-to-zero | **Met** | Elevation client represents no-data as explicit `null`; gaps are filled from nearest valid sample and counted in `elevationSource.gapSamples`; sync refuses all-zero profiles |
| Provenance | Known source/version per enabled route | **Met** | `elevationSource` on every trail (dataset, description, retrieval date); `data/terrain-sources.json` pins delivery + profile + reference sources |
| Terrain delivery vs reference | Stable ground: median ≤2 m, p95 ≤5 m | **Indeterminate** | Pilot measured vs the committed contour-interpolated profile, not LiDAR: MAE ~2.5–3.2 m, p95 ≤8.3 m on stable routes — consistent with the band, not proof of it |
| Complex terrain | Assessed separately | **Met (by exclusion)** | Mercer Bay class measured p95 ~49 m → ineligible; no aggregate hides it |
| Horizontal alignment | p95 ≤10 m where reference supports | **Not independently measured** | Cross-check compares heights at profile positions; no independent horizontal reference was run |
| Staleness | Evidence invalidates on change | **Met** | Cross-check reports carry `inputHash`; verify-trails rejects stale schema/hash; scoped acknowledgements bind `evidenceHash`+`expiresOn` |
| Eligibility | Unassessed/failed cannot pass via general acknowledgement | **Met** | `terrain3d.eligible` is derived only from cross-check classification `passed`; flags/acks do not grant eligibility |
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
   shows the provenance note; blocked-DEM drill keeps the flat map usable and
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

## E3 — rollout and rollback

1. Data-integrity fixes landed independently (Milestones A–C, separate commits).
2. Terrain prototype stayed out of the main flow (static pilot page, B4).
3. Production renderer is gated by `VITE_ENABLE_3D_TERRAIN` (default on), the
   per-route `terrain3d.eligible` stamp (cross-check passed only), and the
   stage-1 allowlist (`VITE_3D_ROUTE_ALLOWLIST`, defaulting to the two
   pilot-approved routes) — so the initial release enables 3D only on
   approved pilot routes per plan E3.3, while 54 cross-check-eligible routes
   wait for device validation. The stage-1 negative is browser-tested: a
   non-stage eligible route shows no 3D toggle.
4. Expansion to further routes = re-run cross-check + regenerate + widen the
   allowlist (or clear it); mixed eligibility is explicit and expected.
5. **Rollback proof (executed 2026-09-26)**: with `VITE_ENABLE_3D_TERRAIN=false`
   the app serves flat — no 3D toggle is rendered anywhere, the map itself
   still works, verified in a real browser against the production build.
   Rolling back data is by restoring the previous immutable generated JSON
   (per-trail files are content-hashed by the summaries' `version` field).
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
