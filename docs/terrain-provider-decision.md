> Decision superseded after implementation review: these comparisons are exploratory
> evidence only. As of 2026-09-29, every route offers optional 3D, starting in 2D.
> Availability is a product rollout decision, not independent terrain validation;
> independent reference checks and physical-device validation remain open. The historical pilot results below
> remain available for the next assessment.

# Terrain provider decision — pilot results (Milestone B5)

Status: decision recorded 2026-09-26 from the three-route pilot. Numbers are
from `public/terrain-pilot-results.json`, produced by
`scripts/pilot/benchmark-terrain.py` (venv: `.scratch/venv`, numpy+Pillow).

## Setup

Hosted terrain candidates were evaluated per the plan: **Mapterhorn** first
(terrarium-encoded 512px webp tiles, `tiles.mapterhorn.com/{z}/{x}/{y}.webp`,
public TileJSON, no key), **MapTiler** second (`terrain-rgb-v2`, requires an
API key — not fetched during the pilot; the key-gated plan/limits remain
unchecked). Each pilot route was resampled every 15 m and compared against the
committed profile heights (LINZ 20m contour interpolation via `nzdem8m`) at
display zooms 12, 14 and 16, decoding each tile at its native resolution.

This measures **delivery fidelity between hosted DEMs and the committed
profile**, not absolute accuracy: both derive from national elevation
programmes, so the comparison is processing-fidelity, not independent
validation.

## Measured results (metres, signed bias vs committed profile)

| Route | Class | Zoom | MAE | p95 | max | Valid |
|---|---|---|---|---|---|---|
| Rangitoto summit | volcanic | 12 | 3.24 | 8.1 | 18.7 | 1.0 |
| Rangitoto summit | volcanic | 14 | 3.15 | 7.1 | 18.4 | 1.0 |
| Rangitoto summit | volcanic | 16 | 3.13 | 7.1 | 18.5 | 1.0 |
| Mercer Bay Loop | coast/cliff | 12 | 12.71 | 49.9 | 69.0 | 1.0 |
| Mercer Bay Loop | coast/cliff | 14 | 12.80 | 49.1 | 69.6 | 1.0 |
| Mercer Bay Loop | coast/cliff | 16 | 12.83 | 48.7 | 69.7 | 1.0 |
| Westhaven Promenade | flat waterfront | 12 | 2.46 | 8.2 | 8.9 | 1.0 |
| Westhaven Promenade | flat waterfront | 14 | 2.54 | 8.3 | 8.8 | 1.0 |
| Westhaven Promenade | flat waterfront | 16 | 2.55 | 8.3 | 8.9 | 1.0 |

## Findings

1. **No zoom sensitivity at all.** Metrics are effectively identical from z12
   to z16 on all three routes. Viewing an overscaled z16 tile must not be
   presented as z16 source detail — the pilot confirms the plan's warning.
2. **Stable ground (Rangitoto, Westhaven) is good.** MAE ~2.5–3.2 m, p95 ≤8 m
   vs the committed profile. Within the E1 target band for stable open ground
   (median ≤2 m, p95 ≤5 m measured against LiDAR — our comparison is against
   a contour profile, so treat this as consistent, not passing).
3. **Coastal cliffs disagree badly (Mercer Bay: p95 ~49 m).** Consistent with
   the pre-existing SRTM cross-check flag (~63 m worst). This is source-level
   disagreement on cliff edges (coastline sampling + contour interpolation vs
   bare-earth composite), not a route-position error.
4. **Water handling worked.** 100% valid samples on all routes including the
   waterfront; no missing-tile fallbacks were exercised (all tiles 200 OK).
5. **Cost:** Mapterhorn is a free public endpoint (Cloudflare R2). A session
   viewing one hilly route in 3D loads ~6–10 z12–z14 tiles (~0.5–1 MB);
   MapTiler's free tier (10k tile loads/mo) would also cover current traffic
   but needs a key and has stricter terms. No paid subscription is proposed.

## Decision

**Proceed with restricted scope** (plan option 2):

- Use **Mapterhorn** as the terrain source behind a config flag, exaggeration
  1.0, on routes whose quality evidence supports it.
- Present 3D as **visual context only** — the committed profile remains the
  numeric source of truth for the elevation chart.
- **Do not enable 3D for coast/cliff routes** until their horizontal/vertical
  disagreement is resolved against LiDAR reference data (Mercer Bay class).
- Flat and volcanic routes pass the pilot bar; the eligibility list is data
  (per-route assessment), not a hard-coded set.
- MapTiler stays documented as the fallback; revisit only if Mapterhorn
  availability or attribution terms change.
- Custom tile hosting is **not justified**: failures observed are source-data
  disagreement, not delivery failure.

## Limitations

- No true LiDAR ground truth was fetched (LINZ STAC/COG access deferred); the
  comparison baseline is the committed contour-interpolated profile.
- Mobile performance was not measured in this milestone (see Milestone E);
  the 3D flag stays off by default until then.
- One pilot run at one timestamp; hosted tiles are not versioned (record
  retrieval date, disclose weaker reproducibility).
