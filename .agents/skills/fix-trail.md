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

1. First, try finding more OSM ways:
   - Query Overpass for ALL highway ways in the broader area
   - Check if additional ways share nodes with the existing set
   - Add any newly found connected ways to `osmWays`

2. If no additional ways exist in OSM:
   - Update the description to be honest about the traced section
   - Say "This traced section..." and note that more is available
   - Keep the existing ways — a partial trace is better than nothing

3. Re-sync and verify.

### Scenario C: "ERROR: Failed to chain OSM ways"

The stitcher can't connect the OSM ways into a continuous path.

**Diagnosis steps:**

1. **Check parking proximity:** Clear cache and inspect geometry:
   ```bash
   rm -rf scripts/.osm-cache/
   node scripts/sync-trails.mjs --only trail-id --no-elevation
   ```
   
   Then inspect the cached data:
   ```bash
   python3 -c "
   import json
   cache = json.load(open('scripts/.osm-cache/ways-*.json'))
   ways = [e for e in cache['elements'] if e['type'] == 'way']
   for w in ways:
       g = w.get('geometry', [])
       if g:
           s, e = g[0], g[-1]
           print(f'{w[\\\"id\\\"]}: start=({s[\\\"lon\\\"]:.5f},{s[\\\"lat\\\"]:.5f}) end=({e[\\\"lon\\\"]:.5f},{e[\\\"lat\\\"]:.5f}) pts={len(g)}')
   "
   ```

2. **Check if parking is within 500m** of any way endpoint. This is the
   most common failure mode. If all endpoints are >500m from parking,
   move the parking coordinate closer.

3. **Check way connectivity:** Query Overpass to verify ways share nodes:
   ```bash
   curl ... overpass-api.de ... 'way(id:ID1,ID2,...);out body;>;out skel qt;'
   ```
   Parse the node->ways index to find shared-node connections.

4. **Add connecting ways:** If named ways don't touch, find unnamed
   connectors and add them to `osmWays`.

5. **If all else fails:** The trail may not be viable with current OSM
   data. Remove the YAML and find a different trail.

### Scenario D: Update description or metadata

Simple text/metadata changes:

1. Edit the `description`, `name`, `difficulty`, `familyBiking`, or
   `parking` fields in `trails/<id>.yaml`.

2. Re-sync (to regenerate `generated-trails.ts` with new values):
   ```bash
   node scripts/sync-trails.mjs --only trail-id --no-elevation
   ```

3. Verify and deploy.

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
