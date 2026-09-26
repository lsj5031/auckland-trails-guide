#!/usr/bin/env python3
"""
Terrain-pilot benchmark: sample hosted terrain tiles along trail routes and
compare against the committed profile heights (plan B3).

For each route:
  1. Resample the committed path at regular ~15 m intervals.
  2. For each display zoom (12, 14, 16), fetch the intersecting terrain tiles
     once, decode terrarium heights: elevation = (R*256 + G + B/256) - 32768.
  3. Bilinear-sample the decoded grid at each sample coordinate.
  4. Compare against committed profile heights interpolated at the same
     coordinates (profile samples carry lat/lng since Milestone A).
  5. Report signed bias, MAE, median, RMSE, p95, max, valid fraction — overall
     and split by terrain class (coast/cliff, forest, stable open ground).

Usage:
  .scratch/venv/bin/python scripts/pilot/benchmark-terrain.py
"""

import json
import math
import statistics
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TRAILS_DIR = ROOT / "public" / "trails"
OUT = ROOT / "public" / "terrain-pilot-results.json"

ZOOMS = [12, 14, 16]
SAMPLE_SPACING_M = 15
TILE_SIZE = 512

ROUTES = [
    {"id": "rangitoto-summit", "terrainClass": "volcanic", "label": "Rangitoto summit"},
    {"id": "mercer-bay-loop", "terrainClass": "coast-cliff", "label": "Mercer Bay (coastal cliffs)"},
    {"id": "westhaven-promenade", "terrainClass": "flat-waterfront", "label": "Westhaven (flat waterfront)"},
]

MAPTERHORN = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"


def load_trail(tid):
    with open(TRAILS_DIR / f"{tid}.json") as f:
        return json.load(f)


def haversine_m(a, b):
    r = 6371000.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp = math.radians(b[0] - a[0])
    dl = math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def resample_path(path, spacing_m):
    """Resample a [{lat,lng}] path at regular arc-length intervals.
    Tracks the absolute arc-length target so float drift cannot degenerate the
    per-segment remainder into an infinite emit loop."""
    coords = [(p["lat"], p["lng"]) for p in path]
    if len(coords) < 2:
        return coords
    out = [coords[0]]
    eps = spacing_m * 1e-9
    total = 0.0
    nxt = spacing_m
    for i in range(1, len(coords)):
        a, b = coords[i - 1], coords[i]
        seg = haversine_m(a, b)
        if seg == 0:
            continue
        start = total
        total += seg
        while nxt <= total + eps:
            t = min(1.0, (nxt - start) / seg)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            nxt += spacing_m
    if out[-1] != coords[-1]:
        out.append(coords[-1])
    return out


def interp_profile_height(trail, lat, lng):
    """Interpolate the committed profile at (lat,lng) using sample positions."""
    prof = [p for p in trail["elevationProfile"] if p.get("lat") is not None]
    if len(prof) < 2:
        return None
    best = sorted(prof, key=lambda p: (p["lat"] - lat) ** 2 + (p["lng"] - lng) ** 2)[:2]
    d = [math.hypot(p["lat"] - lat, p["lng"] - lng) for p in best]
    if d[0] == 0:
        return best[0]["elevation"]
    if best[0]["elevation"] is None or best[1]["elevation"] is None:
        return best[0]["elevation"] if best[0]["elevation"] is not None else best[1]["elevation"]
    w = d[0] / (d[0] + d[1]) if (d[0] + d[1]) > 0 else 0.5
    return best[0]["elevation"] * (1 - w) + best[1]["elevation"] * w


def tile_for(lat, lng, z):
    n = 2 ** z
    x = int((lng + 180.0) / 360.0 * n)
    lat_r = math.radians(lat)
    y = int((1.0 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * n)
    return x, y


def tile_bounds(x, y, z):
    n = 2 ** z
    lng0 = x / n * 360.0 - 180.0
    lng1 = (x + 1) / n * 360.0 - 180.0
    # Proper inverse Web-Mercator: phi = 2*atan(exp(pi*(1 - 2y/n))) - pi/2.
    lat1 = math.degrees(2 * math.atan(math.exp(math.pi * (1 - 2 * y / n))) - math.pi / 2)
    lat0 = math.degrees(2 * math.atan(math.exp(math.pi * (1 - 2 * (y + 1) / n))) - math.pi / 2)
    return lat0, lat1, lng0, lng1  # min_lat, max_lat, min_lng, max_lng


import io
from PIL import Image


class TileGrid:
    """Decoded height access for one tile (512×512), bilinear sampler.
    Keeps only the raw RGB byte buffer (~786 KB) and decodes terrarium heights
    on demand, so sampling many tiles stays memory-flat."""

    def __init__(self, z, x, y, webp_bytes):
        img = Image.open(io.BytesIO(webp_bytes)).convert("RGB")
        self.rgb = img.tobytes()  # rows top→bottom, 3 bytes/px
        self.z, self.x, self.y = z, x, y
        self.lat0, self.lat1, self.lng0, self.lng1 = tile_bounds(x, y, z)

    def _h(self, row, col):
        off = (row * TILE_SIZE + col) * 3
        r, g, b = self.rgb[off], self.rgb[off + 1], self.rgb[off + 2]
        return r * 256 + g + b / 256.0 - 32768.0

    def sample(self, lat, lng):
        """Bilinear height at (lat, lng); None outside tile."""
        if not (self.lat0 <= lat <= self.lat1 and self.lng0 <= lng <= self.lng1):
            return None
        n = TILE_SIZE
        fx = (lng - self.lng0) / (self.lng1 - self.lng0) * (n - 1)
        # row 0 is the northern edge (max lat)
        fy = (self.lat1 - lat) / (self.lat1 - self.lat0) * (n - 1)
        x0, y0 = int(fx), int(fy)
        x1, y1 = min(x0 + 1, n - 1), min(y0 + 1, n - 1)
        tx, ty = fx - x0, fy - y0
        h00, h10 = self._h(y0, x0), self._h(y0, x1)
        h01, h11 = self._h(y1, x0), self._h(y1, x1)
        return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty


def fetch_grid(z, x, y, cache):
    key = (z, x, y)
    if key in cache:
        return cache[key]
    url = MAPTERHORN.format(z=z, x=x, y=y)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "auckland-trails-guide terrain pilot"})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
        grid = TileGrid(z, x, y, data)
    except Exception as e:
        print(f"    tile {z}/{x}/{y}: {e}")
        grid = None
    cache[key] = grid
    return grid


def sample_route(route, z, cache):
    trail = load_trail(route["id"])
    samples = resample_path(trail["path"], SAMPLE_SPACING_M)
    grids = []
    x0, y0 = tile_for(max(s[0] for s in samples), min(s[1] for s in samples), z)
    x1, y1 = tile_for(min(s[0] for s in samples), max(s[1] for s in samples), z)
    for x in range(min(x0, x1), max(x0, x1) + 1):
        for y in range(min(y0, y1), max(y0, y1) + 1):
            g = fetch_grid(z, x, y, cache)
            if g:
                grids.append(g)
    rows = []
    for (lat, lng) in samples:
        vals = [g.sample(lat, lng) for g in grids]
        vals = [v for v in vals if v is not None]
        ref = interp_profile_height(trail, lat, lng)
        if not vals:
            rows.append({"lat": lat, "lng": lng, "terrain": None, "profile": ref})
            continue
        terrain = statistics.median(vals)
        rows.append({"lat": lat, "lng": lng, "terrain": terrain, "profile": ref})
    return rows


def metrics(rows):
    diffs = [r["terrain"] - r["profile"] for r in rows
             if r["terrain"] is not None and r["profile"] is not None]
    valid = [r for r in rows if r["terrain"] is not None]
    if not diffs:
        return {"n": len(rows), "compared": 0, "validFraction": round(len(valid) / len(rows), 3) if rows else 0}
    ad = sorted(abs(d) for d in diffs)
    mae = sum(ad) / len(ad)
    rmse = math.sqrt(sum(d * d for d in diffs) / len(diffs))
    p95 = ad[min(len(ad) - 1, math.ceil(0.95 * len(ad)) - 1)]
    return {
        "n": len(rows),
        "compared": len(diffs),
        "validFraction": round(len(valid) / len(rows), 3) if rows else 0,
        "biasM": round(statistics.fmean(diffs), 2),
        "maeM": round(mae, 2),
        "medianAbsM": round(ad[len(ad) // 2], 2),
        "rmseM": round(rmse, 2),
        "p95M": round(p95, 2),
        "maxM": round(ad[-1], 2),
    }


def main():
    cache = {}
    results = []
    for route in ROUTES:
        trail = load_trail(route["id"])
        print(f"{route['id']} ({route['terrainClass']}):")
        per_zoom = {}
        for z in ZOOMS:
            rows = sample_route(route, z, cache)
            m = metrics(rows)
            m["zoom"] = z
            per_zoom[z] = m
            print(f"  z{z}: compared={m['compared']} valid={m['validFraction']} "
                  f"bias={m.get('biasM')} MAE={m.get('maeM')} p95={m.get('p95M')} max={m.get('maxM')}")
        results.append({
            "id": route["id"],
            "label": route["label"],
            "terrainClass": route["terrainClass"],
            "source": "mapterhorn terrarium tiles (tiles.mapterhorn.com)",
            "perZoom": per_zoom,
        })

    payload = {
        "generatedOn": "see git history (deterministic re-run not guaranteed; hosted tiles)",
        "note": "profile heights are the committed nzdem8m contour interpolation — this measures "
                "delivery fidelity between hosted DEMs and the committed profile, not absolute accuracy",
        "routes": results,
    }
    with open(OUT, "w") as f:
        json.dump(payload, f, indent=2)
        f.write("\n")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    sys.exit(main())
