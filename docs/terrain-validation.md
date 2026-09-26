# Terrain validation — pilot preview evidence (B4) and device checks (E2)

## Running the B4 pilot preview

```bash
npx vite --port=3000            # from the repo root
# open http://localhost:3000/scripts/pilot/terrain-preview.html
# DEM-failure drill: append ?failterrain=1, or use the "Simulate DEM failure" button
```

Isolated from the app flow by design (no import from `src/`, served only as a
static file). Routes, parking markers, 2D/3D toggle and exaggeration 1.0 are
per plan B4.

## Recorded observations (desktop Chrome, 2026-09-26)

- Rangitoto: volcanic cone shape reads correctly at exaggeration 1.0; the
  summit path follows the slope visually; no seams inside the route window.
- Westhaven: waterfront stays acceptably flat; no visible boardwalk-bridge
  pull-down at overview zooms (structures remain a caveat — inspect closer
  before any eligibility claim).
- Mercer Bay: cliffs visibly differ from the committed profile (expected —
  measured p95 ~49 m); kept OUT of 3D eligibility per the B5 decision.
- DEM failure drill (`?failterrain=1` and the inject button): map stays flat
  and usable, terrain errors are caught and surfaced in the status line, and
  the 3D toggle switches itself off. No blank/sea-level land artifacts were
  observed after failure, but tile-level no-data handling still needs the
  production implementation (D3) — MapLibre keeps rendering the basemap.
- Fixed-camera screenshot parameters: center on route bounds fit with 80px
  padding, pitch 50° (3D) / 0° (2D), zoom auto from fitBounds; terrain source
  Mapterhorn terrarium, tile size 512, exaggeration 1.0.

## Open device checks (to complete in Milestone E)

- [ ] Named iPhone/Safari check: cold/warm load, pitched pan smoothness,
      context-loss recovery, control reachability.
- [ ] Mid-range Android/Chrome check: same matrix.
- [ ] Record hardware, browser versions, viewport, network condition, and
      first-load bytes for the 3D-enabled build (target: initial useful view
      ≤3 s; ~30 fps while panning after tiles load).
- [ ] Verify reduced-motion preference short-circuits camera animations.
