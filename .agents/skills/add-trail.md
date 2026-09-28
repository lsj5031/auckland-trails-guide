# Add a Trail (OSM Ways Source)

Use this skill when adding a new walking trail to the Auckland Trails Guide
using OpenStreetMap way IDs as the geometry source. Covers research,
YAML authoring, syncing, verification, gotchas, and deployment.

---

## When to Use

- A user asks to add a new walking/biking trail to the project.
- A user asks to add "similar trails" from a list of Auckland candidates.
- The trail's geometry should come from OSM (most common case).

**Do NOT use this skill for:**
- Auckland Council AKL Paths trails — scaffold from the council layer instead:
  `node scripts/scaffold-council-trail.mjs --objectid <n>` (see README).
- Trails sourced from GPX files. See README.md "Syncing trail geometry" instead.
- Trails sourced from OSM relations. The workflow is different (`osmRelation` key).
- Fixing bugs in the sync pipeline itself. That's in `scripts/lib/`.

---

## Workflow Overview

```
Research → Create YAML → Fast Sync → Update distance → Final Sync → Verify → Deploy
  │                                                          │
  └── Overpass queries     ←──  If "Failed to chain"  ←──────┘
                            add more connecting ways
```

---

## Step 1: Research the Trail

### 1a. Primary source: Auckland Council AKL Paths

**Always start here.** Auckland Council's AKL Paths page is the official,
most accurate source for trail metadata:

```
https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/aklpaths.html
```

And the "Find a Walk" index lists every trail with individual pages:

```
https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/find-a-walk.html
```

For each trail, the council provides:
- Official name and description
- Distance in km (authoritative)
- Difficulty level
- Parking/starting location (often with coordinates on PDF maps)
- Whether it's a loop, return, or one-way
- Surface type and accessibility info

**Cross-reference against existing trails.** Before creating a YAML, check
that the trail isn't already in the project:

```bash
ls trails/ | grep -i trail-name
```

### 1b. Web research (supplementary)

If the council page lacks coordinates or specific details, supplement with:
- Google Maps satellite view (for parking coordinates)
- AllTrails / Wild Things / Freewalks.nz (for user reviews and photos)
- OpenStreetMap.org (for path visibility and way density)

### 1c. Query Overpass API for OSM ways

Use the primary Overpass endpoint: `https://overpass-api.de/api/interpreter`

**Finding named ways:**

```bash
curl -s -H 'User-Agent: AucklandTrailsGuide/1.0' \
  'https://overpass-api.de/api/interpreter' \
  --data-urlencode 'data=[out:json][timeout:30];
    way["highway"~"footway|path|cycleway|track"]["name"~"TrailName",i](BBOX);
    out body;
    >;
    out skel qt;'
```

Parse the output to extract way IDs, names, start/end coordinates, and point counts.

**If no named ways are found**, broaden the search to ALL highway ways in the area:

```bash
curl -s ... --data-urlencode 'data=[out:json][timeout:30];
  way["highway"~"footway|path|cycleway|track"](BBOX);
  out body;
  >;
  out skel qt;'
```

Then manually identify which ways form the trail by:
- Looking at start/end coordinates for connectivity
- Checking which ways share nodes (are actually connected on the ground)
- Looking for clusters of connected ways in the expected trail shape

### 1d. Check connectivity (CRITICAL)

**This step is essential.** The stitcher chains ways by greedy nearest-neighbor
with a max gap of 0.5km. Named ways alone may not connect.

Use a Python script to check which ways share nodes:

```python
# Build node->ways index
node_ways = {}
for w in ways:
  for n in w['nodes']:
    node_ways.setdefault(n, []).append(w['id'])

# Find shared-node connections
for w in ways:
  shared = set()
  for n in w['nodes']:
    for wid in node_ways.get(n, []):
      if wid != w['id']: shared.add(wid)
```

**If ways don't share nodes**, you MUST find connecting unnamed ways.
Query Overpass for ALL highway ways in the area and add the connectors
to your YAML's `osmWays` list.

### 1e. Verify parking coordinates

Cross-reference the parking location against:
- Google Maps satellite view
- Auckland Council park pages
- Existing trail YAMLs for nearby parking spots

---

## Step 2: Create the YAML File

Create `trails/<id>.yaml` with this exact structure:

```yaml
# Short comment describing the trail

id: trail-slug           # URL-safe, lower-kebab-case, unique
name: "Trail Name"       # Display name (use Māori diacritics where official)
description: "A clear description of the trail. Include key features, views,
and terrain. Always end with 'Walking time is about XX minutes.
Path type: Walking.'"    # Walking / Cycling / Shared / Loop as appropriate
difficulty: Easy         # One of: Easy | Moderate | Hard
distanceKm: X.X          # BEST GUESS — will be updated after syncing
familyBiking: false      # true ONLY if fully paved, gentle grades, no stairs
parking:
  name: "Parking location name"
  description: "Free parking at [location details]."
  coordinate: { lng: XXX.XXXX, lat: -XX.XXXX }
source:
  osmWays: [id1, id2, id3, ...]   # Numeric OSM way IDs
  sourceUrl: "https://www.openstreetmap.org/way/firstWayId"  # First way's URL
geometrySource: "osm"
quality: "partial"       # "partial" for OSM-sourced unless verified in person
reviewedOn: "YYYY-MM-DD" # Today's date
sourceIds: ["way/id1", "way/id2", "way/id3", ...]  # String format: "way/NNN"
```

### Field reference

| Field | Required | Notes |
|-------|----------|-------|
| `id` | Yes | URL-safe slug, must match filename without `.yaml` |
| `name` | Yes | Display name |
| `description` | Yes | Include walking time estimate |
| `difficulty` | Yes | Easy / Moderate / Hard |
| `distanceKm` | Yes | Best guess; will be corrected after sync |
| `familyBiking` | Yes | Almost always `false` |
| `parking.*` | Yes | At minimum: name, coordinate |
| `source.osmWays` | Yes | Array of numeric OSM way IDs |
| `source.sourceUrl` | Yes | URL to the first OSM way |
| `geometrySource` | Yes | Always `"osm"` for this workflow |
| `quality` | Yes | Use `"partial"` for OSM; `"verified"` only if ground-truthed |
| `reviewedOn` | Yes | ISO date string |
| `sourceIds` | Yes | String array in `"way/NNN"` format, same as osmWays |

### Walking time estimation

| Difficulty | Pace      |
|-----------|-----------|
| Easy      | 10 min/km |
| Moderate  | 12 min/km |
| Hard      | 15 min/km |

Round to nearest 5 minutes. Use the **synced** distance, not your guess.

### Parking coordinate precision

Use 3-4 decimal places for lat/lng:
- `lng: 174.7633, lat: -36.8803` — good (4 decimal places)
- `lng: 174.718, lat: -36.8535` — acceptable (3 decimal places)
- Avoid: `lng: 174.7, lat: -36.8` — too coarse

---

## Step 3: Fast Sync (No Elevation)

Run an initial sync **without elevation data** to quickly test if the ways chain:

```bash
node scripts/sync-trails.mjs --only trail-id --no-elevation
```

### Interpreting output

```
[1/1] trail-id … 2.0km 36pts partial
```

- **2.0km**: The calculated distance. **Write this down — you'll need it.**
- **36pts**: Number of simplified path points.
- **partial**: Quality (matches your YAML).

### If it fails: "ERROR: Failed to chain OSM ways"

This means the stitcher couldn't connect your ways. Reasons:

1. **Ways are too far apart** (>0.5km gap). Find connecting unnamed ways.
2. **Ways are disconnected** — no shared nodes and not within maxGapKm.
3. **Wrong area** — ways might not be the right trail.

Go back to Step 1d and find more connecting ways. If no connectors exist
in OSM, the trail **cannot be added** with this method. Remove the YAML
and try a different trail.

---

## Step 4: Update YAML to Match Synced Distance

After a successful fast sync, update the YAML:

1. **distanceKm**: Set to the synced value (e.g., `2.0` not `2.5`).
2. **description walking time**: Recalculate using the pace table and synced distance.
3. **sourceIds**: Match exactly what's in `osmWays` (if you added connectors).

Then optional: re-sync to pick up changes (not strictly necessary if only
description/distance changed, but safe).

---

## Step 5: Final Sync (With Elevation)

Run the full sync to get elevation profile:

```bash
node scripts/sync-trails.mjs --only trail-id
```

This fetches elevation data (caches locally) and produces the final
`public/trails/<id>.json` entry.

---

## Step 6: Verify Everything

### 6a. Run the full check suite

```bash
npm run check
```

This runs: lint → verify-trails → tests. All must pass.

### 6b. Regenerate route audit data

```bash
node scripts/build-route-audit-view.mjs
```

This fetches the latest Auckland Council paths and writes
`public/route-audit-data.json`. Always run after adding trails.

### 6c. Preview locally (optional)

```bash
npm run dev
```

Open http://localhost:3000, click the new trail, verify it renders.

### 6d. Browser verify on deployed site

After deploying (Step 7), navigate to the deployed URL and:
- Click the new trail in the sidebar
- Verify the map centers and shows the path
- Check the detail card: name, distance, description, parking
- Verify elevation profile renders
- Check browser console for errors

---

## Step 7: Commit and Deploy

```bash
git add trails/trail-id.yaml public/trails/trail-id.json public/trail-summaries.json public/route-audit-data.json
git commit -m "feat(trails): add Trail Name (X.Xkm)"
npm run build
npm run deploy              # this branch: cf → Worker (build lands in .cloudflare/output/)
# master instead: npx wrangler pages deploy dist --project-name=auckland-trails-guide
```

Full workflow, auth and cutover status: see the `deploy` skill.

---

## Gotchas & Common Pitfalls

### 🔴 OSM Data Fragmentation

Many Auckland trails are poorly mapped in OSM. Named trail segments
are often disconnected with gaps of several km. The stitcher's
`maxGapKm = 0.5` means gaps > 500m break the chain.

**Solution:** Find ALL connecting unnamed ways by querying the full
area and checking connectivity. If the trail spans 7km but OSM only
has 2km of named ways with gaps, the trail is **not viable**.

### 🔴 Short Traced Sections

Some OSM areas have only a fraction of the actual trail. Example:
Ōtuataua Stonefields synced to 0.6km but the reserve has 2.5-3km loops.

**Solution:** Be honest in the description. Say "This traced section..."
and note that longer loops are available in the reserve. Don't
exaggerate what the geometry covers.

### 🔴 Overpass Rate Limiting

The main Overpass endpoint rate-limits aggressively. Symptoms:
XML error pages or `rate_limited` in responses.

**Mitigations:**
- Use `--no-elevation` during development (elevation API also rate-limits)
- Query broad areas once, parse the full result, instead of many small queries
- The project caches OSM data in `.osm-cache/` for reuse

### 🟡 distanceKm Mismatch

The YAML `distanceKm` is a human estimate. The sync script calculates
the actual path distance and may double it for out-and-back trails.

**Always update distanceKm to match the synced value.**

### 🟡 Out-and-Back Detection

The sync script automatically detects out-and-back trails: if
`oneWayKm ≈ authoredDistance / 2` (within 45% tolerance), it
doubles the distance. Make sure your authored distance is close
to the return (full) distance, not the one-way distance.

### 🟡 sourceIds Format

Must be strings in `"way/NNN"` format, not bare numbers:
- ✅ `sourceIds: ["way/123", "way/456"]`
- ❌ `sourceIds: [123, 456]`

### 🟡 Walking Time vs Distance

Always estimate walking time from the **synced** distance, not
the guessed distance. A trail synced to 2.0km at Easy pace =
~20 minutes, not the 30 minutes you might have guessed for 2.5km.

### 🔴 Parking Too Far From Ways

The stitcher's `maxGapKm = 0.5` (500m) applies from the **parking coordinate
to the first way endpoint**. If no way's start or end is within 500m of
parking, the stitcher finds zero candidates and fails silently.

This commonly happens with bush walks where OSM ways are deep inside a
reserve, far from any road access.

**How to diagnose:** Clear the OSM cache and run the debug script:

```bash
rm -rf scripts/.osm-cache/
node scripts/sync-trails.mjs --only trail-id --no-elevation
```

Then inspect the cached OSM geometry:

```python
import json
cache = json.load(open('scripts/.osm-cache/ways-HASH.json'))
ways = [e for e in cache['elements'] if e['type'] == 'way']
for w in ways:
    geom = w.get('geometry', [])
    start = geom[0] if geom else None
    end = geom[-1] if geom else None
    # Calculate distance from parking...
```

**CRITICAL:** Use `out geom` coordinates (actual path geometry), NOT `out skel`
node positions. The Overpass `out skel` query returns reference nodes which
may differ from the simplified `out geom` path.

**Solution:** If all way endpoints are >500m from any viable parking spot,
the trail **cannot be added** with this method. Remove the YAML.

### 🔴 Trail Viability Checklist

Before creating a YAML, run this quick go/no-go check. Most failures come
from skipping this step.

| ✅ | Check | Why it matters |
|----|-------|---------------|
| | Trail is listed on AKL Paths with distance < 5km | Long/one-way trails rarely work |
| | OSM has named ways in the area (≥3 ways found) | No ways = no geometry |
| | Ways share nodes (are connected) | Isolated ways can't chain |
| | Parking within 500m of at least one way endpoint in `out geom` | Stitcher starts from parking |
| | Trail is coastal/suburban, not deep bush | Bush trails tend to be way-to-parking > 500m |

**High-viability trail types** (almost always work):
- Coastal walkways with sealed surfaces and road-side parking
- Urban shared paths along roads (e.g., Te Atatū Shared Path)
- Summit tracks where the path starts right at the car park

**Low-viability trail types** (almost never work):
- Deep bush/reserve tracks far from any road
- Long one-way trails (≥6km) with fragmented OSM coverage
- Trail networks described as "varies" or "multiple loops" on AKL Paths

If ≥2 checks fail, skip the trail and pick a different candidate.

### 🟡 familyBiking

Almost all walking trails should be `familyBiking: false`.
Only set `true` if:
- Fully paved/sealed surface throughout
- No stairs
- No steep sections (>8% grade)
- Verified against Auckland Council's official bike path data

---

## Quick Reference: Commands

```bash
# Scaffold a council trail from its ArcGIS OBJECTID
node scripts/scaffold-council-trail.mjs --objectid <n> --dry-run

# Sync one trail (fast, skip elevation)
node scripts/sync-trails.mjs --only <id> --no-elevation

# Sync one trail (full, with elevation)
node scripts/sync-trails.mjs --only <id>

# Full check (lint + verify + test)
npm run check

# Regenerate route audit
node scripts/build-route-audit-view.mjs

# Build & deploy (this branch: cf → Worker; master: npx wrangler pages deploy dist)
npm run build && npm run deploy

# Dev server
npm run dev
```

---

## Quick Reference: Overpass Queries

```bash
# Named footways/paths in an area
curl -s -H 'User-Agent: AucklandTrailsGuide/1.0' \
  'https://overpass-api.de/api/interpreter' \
  --data-urlencode 'data=[out:json][timeout:30];
    way["highway"~"footway|path|cycleway|track"]["name"~"TrailName",i](SOUTH,WEST,NORTH,EAST);
    out body;>;out skel qt;'

# ALL highway ways in an area (for finding connectors)
curl -s -H 'User-Agent: AucklandTrailsGuide/1.0' \
  'https://overpass-api.de/api/interpreter' \
  --data-urlencode 'data=[out:json][timeout:30];
    way["highway"~"footway|path|cycleway|track"](SOUTH,WEST,NORTH,EAST);
    out body;>;out skel qt;'
```
