# 3D terrain: data-quality research and implementation plan

Research date: 2026-09-26. Scope: the current working tree, 57 trails, a MapLibre terrain map with draped routes. Planning only; no application code or trail data changed.

## Decision

Make trustworthy data the first milestone, before the renderer migration. Use bare-earth LINZ LiDAR DEMs as the reference where coverage exists. Evaluate Mapterhorn as the simplest hosted delivery option, MapTiler as a managed alternative, and a small, versioned Auckland terrain tile set derived from LINZ as the fallback if hosted coverage/provenance fails. Do not assume a visually convincing surface is accurate.

The earlier 3–5 day estimate covered rendering and UI. Budget roughly 8–13 developer days for the quality-first hosted path, with additional time for unresolved trail corrections. A custom tile pipeline would add approximately 3–5 days, subject to data volume and tooling. These are estimates, not a delivery commitment.

## What the current review established

1. **The elevation source is misidentified.** `scripts/lib/elevation.mjs` requests OpenTopoData `nzdem8m`. Its documentation explicitly calls this an interpolation of 20 m contours from LINZ 1:50,000 maps, downloaded May 2020. It is not the modern LiDAR DEM described by repository comments, README and some exception reasons. LINZ describes the contour product as suitable for cartographic visualisation, not terrain analysis. Correct metadata before evaluating discrepancies; do not automatically trust the current profile over SRTM.
2. **The existing geometry fidelity metric has a reproducible projection defect.** `scripts/lib/fidelity.mjs` calculates a different longitude scale for each path from that path's first latitude, then multiplies absolute longitude by it. Both paths must share a local origin and projection. A two-point path `(174.7,-36.8) → (174.7,-36.81)` compared with the identical segment in reverse reports mean/max distance 2033.47 m, rather than zero. Existing deviation numbers cannot be treated as measured route errors until recomputed.
3. **Strict verification currently passes with exceptions.** `npm run verify -- --strict` returned 0 errors, 0 unacknowledged warnings, and 19 acknowledgements. It scored 37 council routes, flagged 10 for fidelity, and flagged 6 elevation comparisons. These are baseline outputs, not proof that those routes are wrong: the fidelity bug may distort them. Mercer Bay's existing report shows a 123 m maximum elevation disagreement; that requires fresh sampling and investigation, not an assumption about which source is right.
4. **Missing elevations can become sea level.** Despite its fail-loud comment, `fetchElevations` returns `results.get(i) ?? 0`. OpenTopoData documents null for missing/out-of-coverage samples. HTTP success does not establish valid elevation coverage. Individual missing samples can survive the all-zero-profile check.
5. **Cache precision and provenance are inadequate for fine terrain.** Keys round coordinates to four decimals (approximately 11 m latitude and 9 m longitude at Auckland). Nearby points can share a cached height. Persisted results do not identify dataset version, datum or interpolation. A source change must invalidate old entries explicitly.
6. **Cross-check freshness is incomplete.** The report identifies trails by id, without hashes binding the report to geometry and profile content. Verification checks for missing trail ids but can accept a stale result after editing an existing trail. Fewer than eight matched samples are silently skipped instead of being classified as unassessed.
7. **Profile sampling needs alignment work.** `buildElevationProfile` samples the next path vertex at nominal target distances, advances one target per vertex, and caps output around 30 points. The cross-check independently reconstructs positions using rounded distances. Store actual sample coordinates and cumulative distances; test sparse segments and out-and-back routes explicitly. Densifying a bad route does not make its geometry correct.

## What “good data” means

Keep four separate assessments: horizontal route accuracy; terrain elevation quality; correct route-to-terrain rendering; current trail accessibility. Agreement between the chart and the surface is consistency, not independent validation if they share a source. A historical LiDAR survey cannot establish whether a track is open today.

Use bare-earth DEMs for hills, not DSMs that include tree canopies and buildings. Bare-earth data will not model bridge decks, boardwalks or tunnels correctly; identify those segments and retain limitations rather than inventing altitude. Separate capture date, publication date, processing date and last access-status check.

“1 m resolution” describes grid spacing, not guaranteed vertical accuracy. Likewise 0.1 m RGB encoding increments are precision, not survey accuracy. Record each survey's stated horizontal/vertical accuracy and datum from its metadata; do not apply a national accuracy number to every acquisition or to forested slopes.

## Source options

| Option | Evidence | Assessment / condition |
|---|---|---|
| LINZ LiDAR DEM COGs + STAC | Official open archive, bare-earth products and acquisition metadata | Preferred reference. Intersect all routes and view buffers with actual survey footprints; verify islands and survey boundaries. Requires conversion for MapLibre terrain delivery. |
| Mapterhorn hosted terrain | Advertises partial NZ 1 m coverage and global 30 m coverage; documents Terrarium-encoded 512 px WebP tiles | First hosted candidate. Verify Auckland-specific source footprints, acquisition dates, delivered detail at each zoom, attribution, caching terms and availability. Partial NZ coverage is not proof of coverage for these trails. |
| MapTiler Terrain RGB | Official docs describe a global composite, approximately 30×30 m regions, up to zoom 14 | Managed candidate for overview terrain. Do not assume local LiDAR detail without evidence; test coastal cliffs and small volcanic cones. Check current plan, limits and attribution before selection. |
| Mapbox Terrain-DEM | Official docs state Mapbox SDK-only, mixed vertical datums and data up to zoom 14 | Not a drop-in MapLibre source. An alternative if deliberately choosing Mapbox SDK and its terms; no established Auckland accuracy advantage from this research. |
| Existing nzdem8m / SRTM | Contour-derived national grid / independent coarser radar DEM | Useful legacy baseline and gross-disagreement checks, not the high-quality reference for this upgrade. |

The LINZ layer page for Auckland Part 2 2024 redirected to the general catalogue during research. Search discovery alone does not validate that survey's exact coverage or accuracy. Retrieve STAC/survey metadata in the benchmark phase. No ready-to-use official LINZ RGB terrain endpoint was confirmed; imagery/hillshade tiles must not be mistaken for elevation tiles.

## Implementation sequence and acceptance

### 1. Repair the measurement baseline — 1–2 days

- Correct the contour/LiDAR descriptions in code, docs and issue acknowledgements.
- Fix fidelity calculations using a shared local projection/origin. Add tests for reversed identical geometry, known 5/20/100 m offsets, different start vertices on a loop, and bidirectional coverage. Sample lines at regular spacing so vertex density does not dominate summary metrics; call the resulting Hausdorff estimate sampled, not exact.
- Preserve missing elevations as missing; validate cached values and response locations/counts. Permit a valid zero and valid negative ground height. Make missing required samples block profile generation rather than synthesizing sea level.
- Version cache keys with dataset/version, interpolation, datum and sufficient coordinate precision. Keep legacy cache isolated.
- Bind reports and accepted exceptions to geometry/profile/source hashes and processing version. Treat insufficient coverage as unassessed and release-blocking for 3D approval.
- Regenerate the offline audit after fixes. Review every remaining exception using evidence and source identity. Do not blindly retrace routes to satisfy a broken or mismatched reference.

Output: trustworthy baseline report, specific unresolved routes, and reproducible tests. Do not begin mass data correction based on the old kilometre-scale fidelity values.

### 2. Benchmark source quality — 2–3 days

Start with 8 representative routes: Rangitoto, a central volcanic cone such as Māngere Mountain, Mercer Bay, Te Henga, Karamatura/Mount Donald McLean, a flat waterfront route such as Westhaven, a forested Hunua route such as Cossey Massey, and Tāwharanui. This covers islands, cones, cliffs, forest, water boundaries and regional survey edges. Include Henderson Creek as a geometry-check regression case.

For each route:

1. Verify route identity, direction, loop/out-and-back semantics and source acquisition date against Council/DOC records; inspect aerial imagery where the path is visible. Do not treat OSM or an official route line as survey-grade ground truth. Check bridges, parking access and current official closure information separately.
2. Select LINZ bare-earth COGs using actual footprint overlap, not a bounding-box claim. Record dataset ids, survey dates, CRS, vertical datum, native resolution, published accuracy, license, asset hashes/ETags and no-data policy.
3. Sample matched positions every 10–20 m plus turning points, summits and cliff approaches; use denser sampling only when justified by source detail and route accuracy. Record actual positions. Interpolate the geometry, not unknown path bends.
4. Compare hosted tile elevations at fixed zooms 12/14/16 with native LINZ values after explicitly resolving datum differences. Record signed bias, median/mean absolute error, RMSE, p95, maximum, valid-data fraction and map locations of outliers. Stratify by open ground, forest, coast and steep slopes. No unexplained blanket vertical offset correction.
5. Test cross-slope uncertainty: shift uncertain route positions by plausible horizontal offsets and measure height sensitivity. A 10 m horizontal error on a 45° slope can create about 10 m height error even with an excellent DEM.
6. Inspect terrain at tile/survey seams and at the intended maximum camera pitch. Preserve screenshots with source/zoom/version. Compare hosted delivery against the original source: if both use LINZ, this tests processing fidelity, not independent real-world accuracy. Use survey control/independent evidence where available, and state remaining uncertainty.

Choose the provider only after this scorecard. If hosted terrain meets the requirements, avoid building a tiler. If it fails on the routes that matter, generate a bounded Auckland tile set from vetted LINZ COGs with documented reprojection, resampling, nodata handling and lossless height encoding; publish immutable versioned tiles to object storage/CDN. Include adequate camera-visible buffers and a defined lower-resolution background so panning does not expose abrupt terrain cutoffs. Measure storage/request cost before publishing.

### 3. Establish the release gates — included in phases 1–2

These are proposed product thresholds to validate in the pilot, not claims about current data accuracy:

| Check | Initial gate |
|---|---|
| Provenance | Every enabled route and its terrain samples have known source/version/date/datum, or an explicitly bounded documented limitation. |
| Required elevation coverage | 100% valid samples along enabled routes; no silent zero fills. Adjacent ocean is handled intentionally, not counted as a ground-data failure. |
| Hosted terrain vs vetted reference | On stable open ground at detail zoom: target median absolute difference ≤2 m and p95 ≤5 m. Investigate every >10 m residual. Forest/cliff/coast results are reviewed separately with slope and horizontal uncertainty; no blanket pass based on aggregate mean. |
| Route alignment | Against an appropriate independently reviewed reference: initial target p95 ≤10 m where that reference supports it; inspect all >20 m deviations and any crossing of a cliff/water boundary. Uncertain source lines need review rather than a numerical accuracy claim. |
| Profile vs display terrain | Same datum and documented source family/version. Differences due to display downsampling are measured at fixed zoom; the profile must not change when the user zooms. |
| Exceptions | No unresolved missing coverage, source mismatch or misleading route placement on enabled routes. An acknowledged warning alone is not approval; require evidence, owner, review date and expiry/hash binding. |
| Reproducibility | Source/geometry/profile changes invalidate relevant reports; CI fails stale or unassessed results. |

If a hosted global 30 m source fails the close-up thresholds, either restrict its role to an explicitly approximate overview or use better local tiles. Do not relax the thresholds after seeing failures merely to get a green build. Threshold changes require a documented product/accuracy rationale.

### 4. Implement map and coherent profiles — 3–5 days

- Replace the main Leaflet map with MapLibre; keep the audit map on Leaflet initially. Preserve the current props, search, markers, selection, URL behavior and lazy loading.
- Use raster-dem terrain with correct encoding/tile size/max zoom. Port the active trail to GeoJSON and preserve its black/yellow outline. Convert coordinates explicitly to [longitude, latitude].
- Start with flat overview and an optional 3D view at 45–60° pitch, terrain exaggeration 1.0. Avoid initial exaggeration that misrepresents slopes. Add reset and 2D controls; preserve accessible marker activation.
- Generate deterministic profiles offline from the vetted source with position-aware samples, separately recording geometric length and advertised journey distance. Handle out-and-back distance explicitly. Use denser underlying samples and simplify the chart only for presentation; document smoothing before deriving ascent/descent.
- Add concise user-facing source/date/approximation information. Keep raw metrics in the audit report. Check official access/closure status separately, with a source link and last-checked date; terrain approval does not imply the route is open.
- Handle terrain failures explicitly. Turning off terrain in MapLibre still requires WebGL; for unavailable WebGL, retain a Leaflet fallback or a useful list/detail experience.
- Keep the base map styling/provider separate from the terrain source. Confirm base tiles can be used with the renderer and retain all attribution.

### 5. Validate and roll out — 2–3 days, partly overlapping implementation

- Expand automated coverage/provenance checks to all 57 routes; manually review remaining outliers. Enable 3D only for vetted routes initially, with a clear approximate/limited state for others.
- Use real-browser checks: route framing at pitch, draping, marker occlusion, touch gestures, keyboard interaction, coastline/seams, failed DEM requests, and context loss. Existing App tests mock the map and cannot prove these behaviors.
- Establish representative mid-range Android and iPhone/Safari targets before measurements. Suggested provisional budgets: interactive 3D within 3 s on a defined warm/cold network setup and smooth panning around ≥30 fps after tiles load; record tile bytes and GPU/context failures. Adjust budgets based on named target devices, not desktop impressions.
- Run type/build/unit/data gates. Keep network acquisition outside deterministic CI; verify pinned snapshots/hashes in CI. Schedule periodic source/status checks with an actual owner or automation when implemented.
- Keep the 3D feature reversible; preserve the flat view. Record provider response failures and data-version changes. Revalidate affected routes after source updates, route edits or significant landscape change.

## Deliverables and definition of done

Deliver: corrected audit utilities; source/provenance manifest; machine-readable per-route benchmark and eligibility report; representative screenshots; provider/cost decision; source-consistent profiles; a reversible 3D map; and browser/device validation results. Completion means these gates pass for every route enabled in 3D, not merely that the terrain renders.

Not performed in this research: downloading and sampling LINZ COGs, verifying every Auckland survey footprint, decoded tile comparisons, new live Council/DOC closure checks, field validation, provider pricing/terms approval, or actual mobile rendering tests. Those are concrete tasks in the plan, not established results. Application implementation remains unmodified.

## Primary sources consulted

- OpenTopoData NZ DEM provenance: https://www.opentopodata.org/datasets/nzdem/
- OpenTopoData API, nodata and interpolation semantics: https://www.opentopodata.org/api/
- LINZ elevation archive, DEM/DSM distinction and contour-product limits: https://github.com/linz/elevation
- LINZ national elevation programme: https://www.linz.govt.nz/products-services/data/types-linz-data/elevation-data
- LINZ STAC entry point (linked by official repository; coverage to inspect): https://nz-elevation.s3-ap-southeast-2.amazonaws.com/catalog.json
- LINZ Basemaps service architecture: https://basemaps.linz.govt.nz/docs/
- Mapterhorn coverage overview: https://mapterhorn.com/
- Mapterhorn encoding/tile configuration: https://github.com/mapterhorn/mapterhorn
- Mapterhorn attribution entry point (per-source list needs further extraction): https://mapterhorn.com/attribution/
- MapTiler terrain resolution and delivery: https://docs.maptiler.com/guides/map-tiling-hosting/data-hosting/rgb-terrain-by-maptiler/
- Mapbox Terrain-DEM SDK restrictions, vertical datums and zoom limits: https://docs.mapbox.com/data/tilesets/reference/mapbox-terrain-dem-v1/
- MapLibre terrain example: https://maplibre.org/maplibre-gl-js/docs/examples/3d-terrain/
