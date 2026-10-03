# Auckland Trails Guide — detailed improvement plan

Status: historical terrain plan, with current follow-up work recorded below.

Prepared: 2026-09-26. Research and evidence: [3D terrain quality research](./3d-terrain-quality-plan.md). That document contains primary-source links and the recorded verification baseline. Findings apply to the working tree reviewed during that investigation; recheck affected files before implementation because other edits may be in progress.

## Follow-up implementation — 2026-10-03

Local implementation adds retryable trail loading, cancellation-safe terrain
listeners, map context-loss recovery, accessible zoom/reset, duration/difficulty
filters and sorting shared with URL/map state, and scrollable mobile panels.
Trail details expose route sources and review dates separately from dated
visitor advice. Official visitor pages were checked for Rangitoto, Tāwhitokino
and Huia/Karamatura; these notes do not assert live track status.

Remaining data work is explicit: establish the Karamatura carpark connector
against trustworthy geometry, reconcile DOC's 7 km Rangitoto return walk with
the current 4.7 km trace, and measure better profile sources for Henderson
Creek/Opanuku. No coordinates or heights have been guessed to close these
issues. Continue with the existing pinned LINZ LiDAR sampling tools before
changing sources. Nearby sorting remains conditional on a location feature.
Physical iPhone/Android and independent terrain validation remain open;
headless/narrow-viewport checks cannot close them. No custom hosting, backend,
offline maps, deployment or release is included in this follow-up.

## Outcome and investment decision

Improve the reliability of routes and elevation profiles first. Then introduce optional 3D terrain only if a small pilot demonstrates credible terrain, useful presentation and acceptable mobile performance.

The first investment is a bounded 3–5 developer-day milestone: repair the checks, reassess the data, and build a three-route terrain pilot. This work should leave useful data-quality improvements even if 3D is postponed. Completing a hosted-terrain version is estimated at 8–13 developer days total, including the first milestone, assuming no major route reconstruction. These are effort estimates for one developer familiar with the stack, not guaranteed calendar dates. Custom terrain hosting is a separate, conditional 3–5 day extension whose feasibility must be measured first.

### Scope

- Reliable geometry comparisons, elevation sampling and reproducible audits.
- Traceable source metadata and evidence-based exception handling.
- Correct profiles and clear distinction between path length and journey distance.
- Three-route pilot, followed by a broader representative benchmark if successful.
- Optional 3D main map, preserved search/selection/parking behavior, accessible controls and failure recovery.
- Controlled rollout and a small maintenance process.

### Deferred work

Photorealistic buildings/trees, turn-by-turn navigation, live location tracking, offline map downloads, a globe, custom 3D meshes, full Auckland LiDAR hosting, and a new backend are outside the initial scope. Do not add a generic provider framework: a small explicit source configuration is enough. Live closure integration is a separate capability; retain official source links and dated manual checks without suggesting they are live.

## Baseline and priorities

| Priority | Finding | User consequence | Required response |
|---|---|---|---|
| P0 | Geometry metric uses separate longitude scales for compared paths | Good routes can be reported kilometres apart | Repair metric before route correction |
| P0 | Missing elevation samples can become zero | False dips or apparently valid heights | Preserve missing state and prevent invalid publication |
| P0 | `nzdem8m` incorrectly described as LiDAR | Confidence exceeds source quality | Correct provenance and reassess claims |
| P1 | Coordinate cache rounds to roughly 9–11 m and lacks source identity | Nearby steep-slope samples or different datasets can be confused | Version cache and retain sufficient precision |
| P1 | Reports not bound to current geometry/profile hashes | Stale evidence can pass verification | Hash inputs and processing configuration |
| P1 | Nominal profile distances can differ from sampled locations | Chart and cross-check may compare different places | Store actual sample positions and distances |
| P1 | Existing exception codes can suppress warnings indefinitely | Acknowledgement can outlive its evidence | Scope exceptions to evidence/version and review date |
| P2 | Main map is Leaflet and flat | Limited terrain exploration | Migrate only after pilot decision |

Recorded baseline: 57 trails, strict verification passing with 19 acknowledged issues; 37 council-route comparisons, 10 fidelity flags, six elevation flags. Recompute after fixing the metric; these are not counts of confirmed bad routes.

## Milestone A — trustworthy measurements

Target: 1–2 days. Dependencies: none. Deliver as small reviewable changes before introducing a renderer.

### A1. Fix geometry comparison

Files: `scripts/lib/fidelity.mjs`, `scripts/lib/fidelity.test.ts`, callers in `scripts/verify-trails.mjs` and the route-audit generator where applicable.

Actions:

1. Use one shared local coordinate origin and longitude scale for both paths, or an established projection if the current local approximation proves insufficient. Subtract the shared origin before converting degrees to metres.
2. Retain bidirectional comparisons so a route subset cannot pass solely because its points lie on the reference line.
3. Add regular-distance sampling for aggregate metrics so dense sections do not dominate the mean. Report p95, maximum and coverage; label discrete/sampled Hausdorff estimates accurately.
4. Distinguish invalid geometry, no reference, wrong route identity and actual mismatch in results.
5. Recompute comparisons against the existing pinned council snapshot first. Refresh remote data separately so the metric change and source changes remain distinguishable.

Acceptance:

- The identical segment `(174.7,-36.8) → (174.7,-36.81)`, with reference vertices reversed, measures approximately zero rather than the reproduced 2033.47 m.
- Known offsets at Auckland latitude produce distances within an explicit tolerance (target ≤1% or 0.5 m, whichever is larger, for the selected short fixtures).
- Identical closed loops with different first vertices pass; an incomplete route fails the reverse coverage check.
- Vertex densification does not materially change regularly sampled summary metrics.
- Every remaining large discrepancy has a review location and source identity, rather than only a number.

### A2. Make elevation ingestion honest

Files: `scripts/lib/elevation.mjs`, `scripts/lib/elevation-crosscheck.mjs`, `scripts/sync-trails.mjs`, appropriate focused tests.

Actions:

1. Represent missing values explicitly during acquisition; distinguish them from numeric zero and negative elevations.
2. Validate response status, expected sample count, matched coordinates and finite numeric heights before accepting results.
3. Reject invalid cache entries. Do not let a null cached response bypass validation.
4. Fail generation of a required profile when samples are missing. Include trail id and coordinates in the failure report.
5. Stage validated output before replacing an existing per-trail JSON file, so a failed refresh preserves the previous published version. Confirm existing write behavior and add only the staging needed.
6. Correct the contour/LiDAR wording in README, comments and affected exception explanations. Do not silently rewrite historical review conclusions as newly verified facts.

Acceptance tests: missing API result, null height, malformed response, non-finite cached value, legitimate zero, legitimate negative value, and failed refresh preserving the old output. HTTP success alone must not produce a valid profile.

### A3. Version acquisition caches

Files: both elevation clients and their tests; `.gitignore` only if a new cache location requires it.

Use an explicit cache namespace containing dataset id/version, interpolation method, datum and processing version. Retain coordinates at enough precision to avoid merging nearby samples; use canonical sample coordinates rather than arbitrary four-decimal buckets. Record retrieval time and source asset identifiers when available.

Do not mix old unversioned entries with a new source. Leave legacy caches isolated for reproducibility; avoid deleting them as part of routine migration. When a hosted source has no immutable revision, record retrieval time and response content hash and disclose the weaker reproducibility.

Acceptance: points separated by a few metres do not collide; changing source or interpolation does not reuse a prior value; same input/source produces a deterministic cache key.

### A4. Bind audits to their evidence

Files: `scripts/crosscheck-elevation.mjs`, `scripts/verify-trails.mjs`, `scripts/build-route-audit-view.mjs`, `scripts/lib/schema.mjs`, `src/types.ts`, existing `knownIssues` metadata.

Each report records schema version, generator version, generation time, geometry hash, profile hash where relevant, reference snapshot/source identity and comparison settings. Use canonical serialization or the repository's existing hashing approach; timestamps must not cause content-based validity checks to fail on unchanged inputs.

Classify each check as passed, failed or unassessed. Sparse or absent reference coverage is unassessed, not an implicit pass. All trails remain visible in the report, including routes with no council reference.

Exceptions need a specific check, evidence link, reason, review date and affected input hash; add expiry when the claim is time-sensitive. A changed input makes the exception require review again. Geometry, elevation and access status must have separate assessments: one broad `verified` flag cannot attest to all three.

Rollout policy: integrity failures such as invalid numbers or falsified missing values block generation. Existing unresolved quality issues can remain documented in the current 2D experience while being ineligible for 3D; they must not disappear from reports. New or worsened issues and stale evidence fail the relevant strict gate.

Acceptance: editing an existing trail's path/profile invalidates its report; changing the reference or algorithm invalidates affected results; insufficient coverage cannot satisfy 3D eligibility; unchanged data passes offline verification reproducibly.

### Milestone A deliverable

A corrected baseline table for all 57 trails, grouped by actionable cause: checker fixed; reference identity needs review; route needs correction; elevation source needs improvement; insufficient evidence. No mass retracing based on the previous broken scores.

## Milestone B — bounded three-route pilot

Target: 2–3 days after or partly overlapping A. Budget for A+B: 3–5 days. This includes a minimal local MapLibre view needed to inspect draping, not the production migration.

### B1. Pilot selection

| Route | Purpose | Questions |
|---|---|---|
| Rangitoto summit | Island and large volcanic landform | Is actual LiDAR coverage present? Is summit shape credible? Does the path follow the slope? |
| Mercer Bay | Coastal cliffs and existing elevation disagreement | Is the route horizontally aligned? Is the height error due to contours, source datum, coastline sampling or route position? |
| Westhaven waterfront | Flat ground, water boundary and structures | Is the surface stable and flat? Are bridges/boardwalks incorrectly pulled to bare ground? Does 3D add useful information? |

A route that fails horizontal validation remains useful as a diagnostic fixture but cannot be declared a terrain-quality success until its location is resolved. Henderson Creek is an additional audit-regression case, not a fourth required 3D pilot.

### B2. Retrieve traceable reference data

Start from official LINZ STAC and bare-earth DEM COGs. Inspect footprint intersection with routes and surrounding camera-visible terrain. Record source id, asset URL, capture range, publication/retrieval date, horizontal CRS, vertical datum, native grid spacing, published accuracy and license/attribution. A collection bounding box or national coverage claim is insufficient.

Use a small offline geospatial script with GDAL/rasterio if needed for COG access and reprojection; keep those dependencies outside the browser app. Read only the pilot area/windows initially. Pin tooling versions and document a runnable command. Avoid downloading a regional LiDAR point cloud when raster DEMs already meet the task.

Resolve vertical datums explicitly before numerical comparison. Do not apply a fitted offset just to improve scores. No-data land, open water and real below-sea-level ground must remain distinct.

### B3. Compare delivery candidates

Evaluate Mapterhorn first and MapTiler second. Fetch a bounded set of actual tiles and decode heights using the documented encoding. Confirm tile size, supported maximum source zoom and any fallback coverage. Viewing an overscaled tile at zoom 16 must not be reported as new zoom-16 source detail.

Sample along validated routes every 10–20 m, including significant bends and terrain transitions. Save coordinates and source heights; densification provides sampling locations, not evidence of missing trail bends. Compare at display zooms 12, 14 and 16 while recording the actual source zoom.

Metrics: signed bias, mean/median absolute error, RMSE, p95, maximum, valid fraction, and residual coordinates. Separate coast/cliff, forest and stable open ground. Review source seams and positional uncertainty. If a hosted source derives from the same LINZ survey, label the comparison processing fidelity rather than independent accuracy validation.

### B4. Build the minimum visual pilot

Use a local isolated preview with the three routes, parking markers, 2D/3D toggle and exaggeration 1.0. Keep it out of the default application flow. Capture fixed-camera screenshots and record terrain source, zoom, pitch and source version.

Inspect mobile touch behavior, terrain holes, seam artifacts, coastline handling, path visibility and camera framing. Include a DEM request failure. The spike should reuse the current route JSON and preserve the ability to select a different candidate source through simple configuration.

### B5. Decision record

Produce a short table with source coverage, measured error by terrain class, visual findings, first-load bytes, mobile observations, license/attribution requirements, source versionability and cost estimate. Estimate cost from tile requests per representative session × anticipated sessions, plus storage/egress if relevant; traffic assumptions remain explicit until real analytics are available. No paid subscription or deployment is part of the planning task.

Decision options:

- **Proceed:** hosted terrain passes pilot requirements, gives useful context on hilly routes and behaves acceptably on target phones.
- **Proceed with restricted scope:** enable vetted hilly routes only; retain a flat experience elsewhere. Do not describe coarse or unassessed coverage as high-resolution terrain.
- **Defer 3D:** data quality, provider reliability or mobile usability is inadequate. Keep the completed audit/profile improvements.
- **Investigate custom tiles:** only when failures are attributable to hosted delivery and the product benefit justifies additional maintenance. Scope a bounded tile-generation benchmark before committing.

## Milestone C — improve profiles and resolve route data

Target: 1–2 days for pipeline work, plus explicitly tracked manual correction effort. Depends on A and the reference/source decision in B.

### C1. Sample once at known positions

Files: `scripts/lib/elevation.mjs`, `scripts/sync-trails.mjs`, `scripts/crosscheck-elevation.mjs`, `src/types.ts`, `scripts/lib/schema.mjs`, `src/components/ElevationProfile.tsx` if its input changes.

Generate samples using true cumulative geometric distance. Include sample coordinates and distances in an audit artifact; the public chart payload can remain compact. Compare reference heights at those same coordinates rather than reconstructing a vertex from a rounded chart distance.

Keep detailed underlying samples for quality assessment and simplify only the displayed profile. If ascent/descent is calculated, define the sampling and smoothing rules first so changing density does not inflate total climb. The numerical profile comes from a fixed vetted source and must not depend on map zoom.

### C2. Model journey distance correctly

Distinguish route geometry length, official advertised distance and journey type: loop, one-way, out-and-back, or unknown. Introduce explicit authored metadata only where it is needed and verified. Do not infer an out-and-back solely because advertised distance is close to twice the path length.

For confirmed out-and-back geometry that stores only the outward leg, construct the return profile explicitly, excluding a duplicated turnaround point. If geometry already contains both legs, do not double it. Unknown cases stay flagged rather than receiving a guessed profile.

Acceptance fixtures: sparse vertices spanning several target intervals; loop; one-way; outward-only out-and-back; fully traced return journey; route with a missing sample; valid zero/negative elevations; chart ending at the represented journey distance.

### C3. Correct remaining routes individually

Use the corrected audit to prioritize wrong identity/large displacement, coastal cliffs, parking connectivity and large unexplained elevation residuals. Check official route records and suitable imagery; record any limitation under forest or at structures. Source agreement is evidence, not survey certification.

Edit authored YAML or source inputs, regenerate public JSON through the pipeline, rerun affected audits and review the before/after overlay. Preserve original references and change reasons. Do not edit generated JSON by hand.

## Milestone D — production 3D map

Target: 2–3 days once the pilot succeeds. Depends on B; enabling each route also depends on its quality results from C.

### D1. Renderer migration

Files: `src/components/Map.tsx`, `src/tile-provider.ts`, `src/components/map-marker-icon.tsx`, map-specific styles, `package.json`/lockfile; minimal `src/App.tsx` changes only as needed.

Replace the main map with MapLibre while preserving its existing props and lazy loading. Retain Leaflet for `RouteAuditView.tsx`; do not bundle both renderers eagerly in the primary experience. Confirm the production build's actual chunk loading.

Use an explicit terrain configuration alongside the base-map configuration: tile URL, encoding, tile size, maximum source zoom, attribution and source identity. Keep base-map imagery separate from elevation data. Port the selected route to GeoJSON `[lng, lat]`, preserving outline styling, search filtering, marker selection and active-state behavior.

Manage map initialization, source/layer updates, listeners and destruction deliberately so React rerenders or StrictMode do not create duplicate maps or handlers. Wait for style readiness before installing sources; reapply needed layers if the style changes.

### D2. Interaction design

- Start with flat overview, north up. Let the user opt into 3D for a selected eligible route.
- Default terrain exaggeration to 1.0 and use approximately 45–60° pitch, tuned on devices.
- Provide accessible 2D/3D, zoom and reset controls. Preserve keyboard-operable parking markers and clear focus.
- Respect reduced-motion preferences for camera transitions.
- Fit the full route with padding appropriate to the desktop sidebar and mobile half-screen layout.
- Preserve user camera exploration until a deliberate trail/filter selection requires reframing; avoid resetting on unrelated renders.
- Show a short reason when 3D is unavailable for a route. Surface source/date/approximation information without exposing raw audit implementation details.

### D3. Failure behavior

For a terrain-request failure, keep the trail and base map usable in a flat view and display a concise retryable message. Do not silently depict a missing land tile as valid sea level. For unavailable WebGL or context loss, provide the existing list/detail/parking experience and, if practical with the retained dependency, a lazily loaded Leaflet map. A flat MapLibre view is not a non-WebGL fallback.

No profile heights are obtained from the user's current camera or mutable rendered tiles. Existing route deep links and browser history remain valid.

## Milestone E — validation and staged release

Target: 1–3 days depending on device access and remaining data issues; partly overlaps C/D.

### E1. Numerical release criteria

These are proposed product targets, to be finalized from the pilot before evaluating the broad release. They are not established provider guarantees.

| Dimension | Proposed criterion |
|---|---|
| Required height coverage | 100% of required route samples valid; zero silent missing-to-zero substitutions |
| Provenance | Known source/version or explicitly documented version limitation, datum and processing settings for every enabled route |
| Terrain delivery vs reference | Stable open-ground detail view: median absolute residual ≤2 m, p95 ≤5 m; every >10 m residual investigated |
| Complex terrain | Coast/cliff/forest results assessed separately with horizontal uncertainty; aggregate averages cannot hide misleading sections |
| Horizontal alignment | Initial p95 target ≤10 m only where the chosen reference supports that claim; inspect all >20 m deviations and hazardous-looking boundary crossings |
| Staleness | Any changed geometry, elevation source, profile, reference or algorithm invalidates relevant evidence |
| Eligibility | Unassessed/failed routes cannot acquire 3D approval through a general warning acknowledgement |
| Profiles | Correct position/distance association; deterministic source; independent of display zoom |

For a sparse pilot class, report the sample count and full residual distribution; do not overinterpret p95. Do not weaken thresholds solely to pass a candidate. Document justified product changes such as limiting a source to overview use.

### E2. Verification layers

1. Focused unit tests for projection, missing data, cache identity, sample alignment and audit invalidation.
2. Deterministic repository checks using pinned data: `npm run lint`, `npm test`, `npm run verify -- --strict`, offline regeneration/diff check and `npm run build`. Existing `npm run check` does not replace an explicit strict invocation.
3. Real-browser interaction checks for map loading, selection, filtering, deep links, pitched framing, controls, draping and fallback. App tests currently mock the map; retain them for app state behavior but do not treat them as renderer validation.
4. Named iPhone/Safari and mid-range Android/Chrome checks, plus desktop browsers. Record hardware, browser versions, viewport, network and cold/warm cache conditions.
5. Per-route visual review for the eight representative terrain cases from the research report, followed by review of all flagged routes before eligibility.

Performance targets to validate: initial useful terrain view within about 3 seconds under a defined test setup; about 30 fps or better while panning after tiles load; no repeated context loss or unbounded resource growth when switching routes. Measure both cold and warm loads separately, first-load bytes, tile counts and time until the route is visible. Choose realistic final budgets after recording baseline device behavior.

### E3. Rollout and rollback

1. Land data-integrity fixes independently of 3D.
2. Keep the terrain prototype off the main flow until B's decision is recorded.
3. Release the production renderer behind a simple configuration flag; initially enable only approved pilot routes.
4. Expand to the broader representative set, then other vetted routes. Mixed eligibility is acceptable and explicit.
5. Retain a one-change flag rollback to flat behavior. Retain the previous immutable trail/terrain data versions so a source update can be reverted without reconstructing data.
6. Review provider failures, rendering failures and user-reported location issues. Add lightweight counters only through existing analytics if available; do not introduce a new telemetry platform for this feature.

## Minimal metadata and artifact design

Reuse the existing authored YAML → generated public JSON pipeline. Extend `scripts/lib/schema.mjs` and its TypeScript mirror together. Keep large source footprints, detailed samples and residuals out of the initial public summaries.

Suggested artifacts, with final names chosen during implementation:

- `data/terrain-sources.json`: pinned source metadata and attribution; no credentials.
- `data/terrain-quality-report.json`: input hashes, sample metrics and per-route assessment; may be split if it becomes large.
- A compact generated eligibility/source summary in per-trail JSON, loaded only when a trail is selected.
- `docs/terrain-provider-decision.md`: benchmark evidence, costs/assumptions, chosen provider and limitations.
- `docs/terrain-validation.md`: device matrix, fixed-camera evidence and release decision.

Prefer a few explicit fields over a universal quality system. Preserve current public consumers during migration: introduce compatible optional fields, regenerate data, update consumers, then tighten requirements for eligible trails. An absent new field means unassessed, never implicitly approved.

## Suggested pull-request sequence

| PR | Scope | Dependency | Review evidence |
|---|---|---|---|
| 1 | Geometry metric fix and provenance wording | None | Reproducer plus known-distance tests |
| 2 | Missing elevation handling and cache versioning | None; coordinate with PR 1 | Failure fixtures and no-data-loss refresh test |
| 3 | Hash-bound audit reports and reassessed exceptions | 1–2 | Before/after baseline for 57 trails |
| 4 | Pilot scripts, source manifest and provider decision | 1–3 | Three-route scorecard and screenshots; stop/go decision |
| 5 | Position-aware profiles and targeted route corrections | 3–4 | Sample alignment tests and regenerated diffs |
| 6 | MapLibre main map and failure handling | 4; 5 for enabled data | Browser behavior and mobile measurements |
| 7 | Broader eligibility and release configuration | 5–6 | Completed release checklist and rollback proof |

If a PR becomes dominated by unrelated route repairs, split those by route or region so renderer work remains reviewable. Existing unrelated working-tree changes must be preserved and excluded from these PRs.

## Maintenance after launch

Assign an implementation owner for the scripts/renderer and a data reviewer for exceptions and source selection; one person can fill both roles but both responsibilities must be explicit. No background monitoring has been scheduled by this plan.

- On every route/profile edit: regenerate affected outputs and audits; invalidate stale eligibility automatically.
- On source/version updates: compare old and new samples, review affected seams/outliers, then publish a new immutable version.
- Initially monthly: check provider notices, source availability and unresolved exceptions. Adjust cadence from actual change rates.
- Before recommending a route or after a reported closure/major landscape event: check official status; store the dated result separately from terrain approval. Add a live status adapter only as a separately scoped improvement.
- On user reports of bad alignment: record route id/location, reproduce against pinned versions and prioritize location/coverage errors over visual polish.

## Completion and stop conditions

The initial 3–5 day milestone is complete when the geometry metric is credible, missing elevations cannot masquerade as valid heights, the baseline is regenerated, and the three-route pilot has a documented provider/quality/usefulness decision. If source access or major route ambiguity prevents a conclusion within that effort, stop the pilot with measured findings and a specific blocker; do not automatically expand scope.

The production feature is complete when every enabled route has current evidence, profile and terrain limitations are understood, the existing app behavior is preserved, device/failure checks pass, costs and attribution are documented, and disabling 3D restores a useful flat experience.

The sensible default is to finish Milestones A and B first. Improvements from A remain valuable even if the final decision is to keep the map in 2D.
