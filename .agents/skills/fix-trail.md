# Fix or Update an Existing Trail

Use this skill when modifying an existing trail's geometry, metadata, or
source data. Covers re-syncing, fixing broken trails, updating distances,
and regenerating dependent files.

---

## When to Use

- A trail's distance doesn't match the synced value (needs YAML update).
- A trail's description or metadata needs correction.
- OSM way IDs have changed or new ways are available.
- A trail failed to sync and needs investigation.
- Elevation data needs refreshing.
- The user asks to "fix", "update", or "repair" a trail.

**Do NOT use this skill for:**
- Adding a brand new trail. Use `add-trail.md` instead.
- Fixing bugs in the sync pipeline code. That's a code fix, not a trail fix.

---

## Common Scenarios

### Scenario A: Update distanceKm to match synced value

The most common issue. The YAML `distanceKm` is an estimate but sync may
calculate a different value (particularly for out-and-back trails where
the distance is doubled).

1. Check the current synced distance in `src/generated-trails.ts`:
   ```bash
   grep -A 2 "id: \"trail-id\"" src/generated-trails.ts
   ```

2. Update `distanceKm` in `trails/<id>.yaml` to match.

3. Update walking time in the description using the pace table:
   | Difficulty | Pace      |
   |-----------|-----------|
   | Easy      | 10 min/km |
   | Moderate  | 12 min/km |
   | Hard      | 15 min/km |

4. Re-sync, verify, and deploy.

### Scenario B: Trail syncs but path is too short

Some OSM areas have incomplete coverage. Example: a reserve has 3km of
loops but OSM only traces 0.6km.

1. First, check the official trail metadata on AKL Paths:
   ```
   https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/aklpaths.html
   ```

2. Try finding more OSM ways:
   - Query Overpass for ALL highway ways in the broader area
   - Check if additional ways share nodes with the existing set
   - Add any newly found connected ways to `osmWays`

3. If no additional ways exist in OSM:
   - Update the description to be honest about the traced section
   - Say "This traced section..." and note that more is available
   - Keep the existing ways — a partial trace is better than nothing

4. Re-sync and verify.

### Scenario C: "ERROR: Failed to chain OSM ways"

The stitcher can't connect the OSM ways into a continuous path.

**Diagnosis steps:**

1. **Check parking proximity:** Clear cache and sync:
   ```bash
   rm -rf scripts/.osm-cache/
   node scripts/sync-trails.mjs --only trail-id --no-elevation
   ```

2. Inspect the cached OSM geometry to check way endpoint distances:
   ```bash
   python3 << 'EOF'
   import json, glob, math
   # Find the cache file
   files = glob.glob('scripts/.osm-cache/ways-*.json')
   if not files: exit('No cache file found')
   cache = json.load(open(files[0]))
   ways = [e for e in cache['elements'] if e['type'] == 'way']
   print(f'{len(ways)} ways found:')
   # Read parking from YAML (approximate)
   parking_lng = 174.9006
   parking_lat = -37.0122
   def dist_km(a_lng, a_lat, b_lng, b_lat):
       R = 6371
       dlat = math.radians(b_lat - a_lat)
       dlon = math.radians(b_lng - a_lng)
       a = math.sin(dlat/2)**2 + math.cos(math.radians(a_lat)) * math.cos(math.radians(b_lat)) * math.sin(dlon/2)**2
       return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))
   for w in ways:
       g = w.get('geometry', [])
       if not g: continue
       s, e = g[0], g[-1]
       sd = dist_km(parking_lng, parking_lat, s['lon'], s['lat']) * 1000
       ed = dist_km(parking_lng, parking_lat, e['lon'], e['lat']) * 1000
       print(f'  way/{w["id"]}: start=({s["lon"]:.5f},{s["lat"]:.5f}) {sd:.0f}m  end=({e["lon"]:.5f},{e["lat"]:.5f}) {ed:.0f}m  pts={len(g)}')
   EOF
   ```

3. **Check if parking is within 500m** of any way endpoint. This is the
   most common failure mode. If all endpoints are >500m from parking,
   move the parking coordinate closer or pick a different trail.

4. **Check way connectivity:** Query Overpass to verify ways share nodes:
   ```bash
   curl -s -H 'User-Agent: AucklandTrailsGuide/1.0' \
     'https://overpass-api.de/api/interpreter' \
     --data-urlencode 'data=[out:json];way(id:ID1,ID2);out body;>;out skel qt;'
   ```
   Parse the node->ways index to find shared-node connections.

5. **Add connecting ways:** If named ways don't touch, find unnamed
   connectors and add them to `osmWays`.

6. **If all else fails:** The trail may not be viable with current OSM
   data. Remove the YAML and find a different trail. See the viability
   checklist in `add-trail.md` for selecting high-viability candidates.

### Scenario D: Update description or metadata

Simple text/metadata changes:

1. Verify correct metadata on AKL Paths:
   ```
   https://www.aucklandcouncil.govt.nz/en/parks-recreation/get-outdoors/aklpaths.html
   ```

2. Edit the `description`, `name`, `difficulty`, `familyBiking`, or
   `parking` fields in `trails/<id>.yaml`.

3. Re-sync (to regenerate `generated-trails.ts` with new values):
   ```bash
   node scripts/sync-trails.mjs --only trail-id --no-elevation
   ```

4. Verify and deploy.

### Scenario E: Replace OSM ways with better ones

If new OSM data is available (e.g., the area was recently mapped):

1. Query Overpass for the latest ways in the area.
2. Update `osmWays` in the YAML with the new way IDs.
3. Clear the OSM cache for a fresh fetch:
   ```bash
   rm -rf scripts/.osm-cache/
   ```
4. Fast sync to test:
   ```bash
   node scripts/sync-trails.mjs --only trail-id --no-elevation
   ```
5. If successful, update `distanceKm` to match, then full sync + deploy.

---

## Post-Fix Verification

After any fix, always:

```bash
# Verify trail data consistency
node scripts/verify-trails.mjs

# Full check suite
npm run check

# Regenerate route audit
node scripts/build-route-audit-view.mjs
```

Then commit and deploy (see `deploy.md` skill for the full workflow).

---

## Quick Reference: Debug Commands

```bash
# Check what OSM cache exists for a trail
ls scripts/.osm-cache/

# Clear cache for fresh network fetch
rm -rf scripts/.osm-cache/

# Query Overpass for specific ways (sanity check)
curl -s -H 'User-Agent: AucklandTrailsGuide/1.0' \
  'https://overpass-api.de/api/interpreter' \
  --data-urlencode 'data=[out:json];way(id:ID1,ID2);out geom;'

# Check generated-trails.ts for a specific trail
grep -A 30 'id: "trail-id"' src/generated-trails.ts

# Count total trails
grep -c 'id: "' src/generated-trails.ts
```
