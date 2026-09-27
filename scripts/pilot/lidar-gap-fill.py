#!/usr/bin/env python3
"""Generate data/elevation-gap-fills.json: MEASURED heights at coordinates where
the primary profile source (nzdem8m) has explicit no-data.

Why: the primary source is a 20m-contour interpolation with no data over water,
so waterfront/estuary vertices came back null and the old pipeline filled them
from the nearest valid sample — a fabrication. The LINZ LiDAR 1m bare-earth DEM
covers nearly all of those cells (including mudflats), so the fills are now
measurements of the same ground from a finer survey, or the cell is left
missing and profile generation rejects it.

Discovery: a gap cell is a trail path vertex whose cached nzdem8m elevation is
an explicit null (`.elevation-cache/nzdem8m-v2/`, the sync pipeline's cache).
Sampling: every covering COG tile in the four Auckland surveys is tried and the
newest survey with a valid (non-nodata) value wins. COGs are EPSG:2193, so
WGS84 coordinates are reprojected before sampling.

Usage (needs rasterio in .scratch/venv, see docs/improvement-plan.md):
  .scratch/venv/bin/python scripts/pilot/lidar-gap-fill.py
"""
import datetime
import json
import os
import sys
import urllib.request
from glob import glob

import rasterio
from rasterio.warp import transform as rio_transform

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
CACHE_ROOT = os.path.join(ROOT, '.elevation-cache')
PRIMARY_NS = 'nzdem8m-v2'
STAC_CACHE = os.path.join(CACHE_ROOT, 'lidar-stac')
OUT_FILE = os.path.join(ROOT, 'data', 'elevation-gap-fills.json')

BASE = 'https://nz-elevation.s3-ap-southeast-2.amazonaws.com'
COLLECTIONS = [
    'auckland/auckland-north_2016-2018/dem_1m/2193',
    'auckland/auckland-south_2016-2017/dem_1m/2193',
    'auckland/auckland-part-1_2024/dem_1m/2193',
    'auckland/auckland-part-2_2024/dem_1m/2193',
]
# Newest survey wins where several cover a cell (ids match collection paths).
PRIORITY = ['auckland-part-1_2024', 'auckland-part-2_2024',
            'auckland-south_2016-2017', 'auckland-north_2016-2018']


def coord_key(lat, lng):
    """Same quantisation as quantisedCoord() in scripts/lib/elevation.mjs.

    JS Math.round rounds halves toward +infinity; Python round() is
    banker's rounding — on .5 ties they disagree and the fill would miss the
    cache key the pipeline looks up. floor(x + 0.5) matches Math.round."""
    import math
    q = lambda v: f'{math.floor(v * 1e5 + 0.5) / 1e5:.5f}'
    return f'{q(lat)},{q(lng)}'


def load_primary_cache():
    entries = {}
    for f in glob(os.path.join(CACHE_ROOT, PRIMARY_NS, '*.json')):
        with open(f) as fh:
            data = json.load(fh)
        for k, v in (data.get('entries') or {}).items():
            entries[k.split('/')[-1]] = v.get('elevation')
    return entries


def find_gap_cells():
    """Path vertices whose cached nzdem8m elevation is explicit no-data."""
    cache = load_primary_cache()
    gaps = {}  # coord_key -> {'lat':, 'lng':}
    for f in sorted(glob(os.path.join(ROOT, 'public', 'trails', '*.json'))):
        trail = json.load(open(f))
        for p in trail.get('path') or []:
            key = coord_key(p['lat'], p['lng'])
            if cache.get(key, 'MISSING') is None:
                gaps.setdefault(key, {'lat': p['lat'], 'lng': p['lng']})
    return gaps


def fetch_json(url):
    os.makedirs(STAC_CACHE, exist_ok=True)
    path = os.path.join(STAC_CACHE, url.replace(BASE, '').replace('/', '_'))
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={'User-Agent': 'auckland-trails-guide-gap-fill/1.0'})
        with urllib.request.urlopen(req, timeout=30) as r:
            with open(path, 'wb') as f:
                f.write(r.read())
    with open(path, 'rb') as f:
        return json.load(f)


def build_index():
    tiles = []  # (w, s, e, n, tiff_url, survey)
    for coll in COLLECTIONS:
        c = fetch_json(f'{BASE}/{coll}/collection.json')
        for link in (l['href'] for l in c['links'] if l['rel'] == 'item'):
            it = fetch_json(f'{BASE}/{coll}/{os.path.basename(link)}')
            w, s, e, n = it['bbox']
            tiff = it['assets']['visual']['href']
            if tiff.startswith('./'):
                tiff = f'{BASE}/{coll}/{tiff[2:]}'
            tiles.append((w, s, e, n, tiff, coll.split('/')[1]))
    return tiles


def sample(lng, lat, tiles):
    hits = []
    for w, s, e, n, tiff, survey in tiles:
        if w <= lng <= e and s <= lat <= n:
            try:
                env = rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_FILE',
                                   CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tiff')
                with env, rasterio.open(f'/vsicurl/{tiff}') as ds:
                    xs, ys = rio_transform('EPSG:4326', ds.crs, [lng], [lat])
                    v = list(ds.sample([(xs[0], ys[0])]))[0][0]
                    nd = ds.nodata
                    if v is not None and not (nd is not None and v == nd) and v == v:
                        hits.append((survey, round(float(v), 2)))
            except Exception as err:  # noqa: BLE001 — one bad tile must not kill the run
                print(f'  warn: {survey} tile read failed: {err}', file=sys.stderr)
    hits.sort(key=lambda h: PRIORITY.index(h[0]) if h[0] in PRIORITY else 99)
    return hits


def main():
    gaps = find_gap_cells()
    print(f'{len(gaps)} gap cells (explicit nzdem8m no-data) across committed paths')
    tiles = build_index()
    print(f'indexed {len(tiles)} LiDAR tiles')

    entries = {}
    unmeasured = []
    for key, p in sorted(gaps.items()):
        hits = sample(p['lng'], p['lat'], tiles)
        if hits:
            survey, elev = hits[0]
            entries[key] = {'elev': elev, 'survey': survey}
        else:
            unmeasured.append(key)
    print(f'measured {len(entries)}/{len(gaps)} gap cells')
    if unmeasured:
        print(f'UNMEASURED (profile generation will reject these): {unmeasured}', file=sys.stderr)

    payload = {
        'schemaVersion': 1,
        'generatedOn': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'generator': 'scripts/pilot/lidar-gap-fill.py',
        'source': 'LINZ NZ LiDAR 1m bare-earth DEM (s3://nz-elevation, CC-BY-4.0)',
        'surveys': sorted({e['survey'] for e in entries.values()}),
        'note': ('Measured heights at coordinates where the primary profile source '
                 '(nzdem8m, LINZ 20m contour interpolation) has explicit no-data. '
                 'Heights are sampled from bare-earth LiDAR, so they represent the '
                 'ground surface (mudflat/seabed under boardwalks), not the walking surface.'),
        'entries': entries,
    }
    os.makedirs(os.path.dirname(OUT_FILE), exist_ok=True)
    with open(OUT_FILE, 'w') as f:
        json.dump(payload, f, indent=1)
        f.write('\n')
    print(f'wrote {os.path.relpath(OUT_FILE, ROOT)}')


if __name__ == '__main__':
    main()
