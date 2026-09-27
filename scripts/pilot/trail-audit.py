#!/usr/bin/env python3
"""Visual + numerical data-quality audit of committed trails.

For every public/trails/*.json it measures the committed elevation profile
against the hosted DEM (Mapterhorn terrarium) at the same lat/lng points, and
checks the *context* around it: trailhead placement, route extent vs terrain,
start/end asymmetry and the numbers asserted in the description.

Usage:
  trail-audit.py            # ranked table for all trails
  trail-audit.py --charts DIR [--top N]   # also render profile-vs-DEM charts
"""
import argparse
import functools
import json
import math
import os
import re
import sys
import urllib.request
from glob import glob

from PIL import Image, ImageDraw, ImageFont

CACHE = '/tmp/demcache'
os.makedirs(CACHE, exist_ok=True)
Z = 14


@functools.lru_cache(maxsize=4096)
def tile(z, x, y):
    path = os.path.join(CACHE, f'{z}_{x}_{y}.webp')
    if not os.path.exists(path):
        url = f'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'
        req = urllib_request(url)
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                data = r.read()
        except Exception:
            return None
        if len(data) < 100:
            return None
        with open(path, 'wb') as f:
            f.write(data)
    try:
        return Image.open(path).convert('RGB')
    except Exception:
        return None


def urllib_request(url):
    return urllib.request.Request(
        url, headers={'User-Agent': 'auckland-trails-guide-data-audit/1.0'})


def sample(lng, lat, z=Z):
    """Terrarium decode: elev = R*256 + G + B/256 - 32768."""
    n = 2 ** z
    xf = (lng + 180.0) / 360.0 * n
    yf = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    x, y = int(xf), int(yf)
    if not (0 <= x < n and 0 <= y < n):
        return None
    im = tile(z, x, y)
    if im is None:
        return None
    w, h = im.size
    px = min(w - 1, int((xf - x) * w))
    py = min(h - 1, int((yf - y) * h))
    r, g, b = im.getpixel((px, py))
    return r * 256 + g + b / 256.0 - 32768


def haversine(a, b):
    lat1, lng1, lat2, lng2 = map(math.radians, (a['lat'], a['lng'], b['lat'], b['lng']))
    dlat, dlng = lat2 - lat1, lng2 - lng1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlng / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))


def audit(path):
    d = json.load(open(path))
    pts = d.get('elevationProfile') or []
    if not pts:
        return None
    rows = []
    for p in pts:
        dem = sample(p['lng'], p['lat'])
        if dem is None:
            continue
        rows.append((p['distance'], p['elevation'], dem, p['elevation'] - dem))
    diffs = [r[3] for r in rows]
    absd = [abs(x) for x in diffs]
    start, end = pts[0], pts[-1]

    parking = d.get('parking') or {}
    pc = parking.get('coordinate')
    park_dem = sample(pc['lng'], pc['lat']) if pc else None
    park_to_start = haversine(pc, start) if pc else None
    park_to_end = haversine(pc, end) if pc else None

    # Route extent vs the terrain it sits on: the DEM high point in the
    # neighbourhood of the route tells us whether it actually climbs the cone
    # its description claims.
    lats = [p['lat'] for p in pts]
    lngs = [p['lng'] for p in pts]
    pad = 0.012  # ~1.3 km around the route bbox
    lo_la, hi_la = min(lats) - pad, max(lats) + pad
    lo_ln, hi_ln = min(lngs) - pad, max(lngs) + pad
    high = None
    la = lo_la
    while la <= hi_la:
        ln = lo_ln
        while ln <= hi_ln:
            v = sample(ln, la)
            if v is not None and (high is None or v > high[0]):
                high = (v, ln, la)
            ln += 0.0015
        la += 0.0015

    return {
        'id': d['id'],
        'name': d['name'],
        'km': d.get('distanceKm'),
        'n': len(rows),
        'mae': sum(absd) / len(absd) if absd else None,
        'worst': max(absd) if absd else None,
        'worst_at': rows[absd.index(max(absd))][0] if absd else None,
        'committed_max': max(p['elevation'] for p in pts),
        'dem_max_along': max(r[2] for r in rows) if rows else None,
        'e0': start['elevation'],
        'e_end': end['elevation'],
        'park_dem': park_dem,
        'park_to_start_m': park_to_start,
        'park_to_end_m': park_to_end,
        'near_high': high[0] if high else None,
        'route_to_high_m': haversine(start, {'lng': high[1], 'lat': high[2]}) if high else None,
        'route_short_by_m': (high[0] - max(r[2] for r in rows)) if (high and rows) else None,
        'desc': d.get('description', ''),
        'rows': rows,
        'parking_name': parking.get('name'),
    }


def claimed_heights(text):
    return [int(m) for m in re.findall(r'(\d{2,3})\s*m\b', text)]


def chart(a, out):
    w, h = 940, 430
    im = Image.new('RGB', (w, h), 'white')
    dr = ImageDraw.Draw(im)
    try:
        f = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 15)
        fs = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf', 17)
    except Exception:
        f = fs = ImageFont.load_default()
    L, R, T, B = 62, 18, 46, 46
    rows = a['rows']
    xmax = max(r[0] for r in rows)
    ymax = max(max(r[1] for r in rows), max(r[2] for r in rows))
    ymin = min(min(r[1] for r in rows), min(r[2] for r in rows), 0)
    ymax = math.ceil(ymax / 20) * 20 or 20
    def X(v): return L + (w - L - R) * (v / xmax)
    def Y(v): return h - B - (h - T - B) * ((v - ymin) / (ymax - ymin))
    # grid
    step = 20 if ymax <= 200 else 40
    for y in range(int(ymin), int(ymax) + 1, step):
        dr.line([(L, Y(y)), (w - R, Y(y))], fill='#e5e7eb')
        dr.text((L - 8, Y(y) - 8), f'{y}', fill='#6b7280', font=f, anchor='ra')
    for x in range(0, int(xmax) + 1, max(1, round(xmax / 6))):
        dr.text((X(x), h - B + 6), f'{x}k', fill='#6b7280', font=f, anchor='ma')
    # DEM (dashed, terracotta) then committed (solid, ink)
    def poly(key, fill, dash=False):
        prev = None
        for r in rows:
            x0, y0 = X(r[0]), Y(key(r))
            if prev and dash:
                seg = math.hypot(x0 - prev[0], y0 - prev[1])
                n = max(1, int(seg // 7))
                for i in range(n):
                    if i % 2 == 0:
                        t0, t1 = i / n, (i + 0.6) / n
                        dr.line([(prev[0] + (x0 - prev[0]) * t0, prev[1] + (y0 - prev[1]) * t0),
                                 (prev[0] + (x0 - prev[0]) * t1, prev[1] + (y0 - prev[1]) * t1)],
                                fill=fill, width=3)
            elif prev:
                dr.line([prev, (x0, y0)], fill=fill, width=3)
            prev = (x0, y0)
    poly(lambda r: r[2], '#c2410c', dash=True)
    poly(lambda r: r[1], '#111827')
    # endpoints
    dr.ellipse([X(rows[0][0]) - 6, Y(rows[0][1]) - 6, X(rows[0][0]) + 6, Y(rows[0][1]) + 6],
               fill='#111827')
    dr.ellipse([X(rows[-1][0]) - 6, Y(rows[-1][1]) - 6, X(rows[-1][0]) + 6, Y(rows[-1][1]) + 6],
               fill='#111827')
    dr.text((L - 8, T - 26), f"{a['id']}   MAE {a['mae']:.1f} m  worst {a['worst']:.1f} m "
            f"at {a['worst_at']:.1f} km   committed {a['e0']:.0f}→{a['e_end']:.0f} m",
            fill='#111827', font=fs, anchor='la')
    dr.text((L, T - 6), 'start', fill='#111827', font=f, anchor='la')
    dr.text((w - R, T - 6), 'end', fill='#111827', font=f, anchor='ra')
    dr.text((w - R, h - B - 20), '— committed    --- hosted DEM',
            fill='#6b7280', font=f, anchor='ra')
    im.save(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--charts')
    ap.add_argument('--top', type=int, default=12)
    args = ap.parse_args()

    out = []
    for path in sorted(glob('public/trails/*.json')):
        a = audit(path)
        if a:
            out.append(a)

    out.sort(key=lambda a: a['mae'], reverse=True)
    print(f"{'trail':40} {'MAE':>5} {'worst':>6} {'@km':>5} "
          f"{'prof':>9} {'DEMnear':>8} {'gap':>5} {'parkDEM':>7} {'p→start':>8}")
    print('-' * 118)
    for a in out:
        prof = f"{a['committed_max']:.0f}"
        near = f"{a['near_high']:.0f}" if a['near_high'] is not None else '-'
        gap = f"{a['route_short_by_m']:.0f}" if a['route_short_by_m'] is not None else '-'
        pd = f"{a['park_dem']:.0f}" if a['park_dem'] is not None else '-'
        ps = f"{a['park_to_start_m']:.0f}" if a['park_to_start_m'] is not None else '-'
        print(f"{a['id']:40} {a['mae']:5.1f} {a['worst']:6.1f} {a['worst_at']:5.1f} "
              f"{prof:>9} {near:>8} {gap:>5} {pd:>7} {ps:>8}")

    print('\n=== flags ===')
    for a in out:
        f = []
        if a['mae'] > 5:
            f.append(f"profile-vs-DEM MAE {a['mae']:.1f} m")
        if a['worst'] > 15:
            f.append(f"worst point {a['worst']:.0f} m off at {a['worst_at']:.1f} km")
        if a['park_dem'] is not None and a['park_dem'] > 40:
            f.append(f"trailhead/parking sits at {a['park_dem']:.0f} m ({a['parking_name']})")
        if a['park_to_start_m'] is not None and a['park_to_start_m'] > 400:
            f.append(f"parking is {a['park_to_start_m']/1000:.1f} km from route start")
        if a['route_short_by_m'] is not None and a['route_short_by_m'] > 40:
            f.append(f"route tops out {a['route_short_by_m']:.0f} m below the cone beside it")
        claims = [c for c in claimed_heights(a['desc']) if c >= 40]
        if claims and max(claims) > a['committed_max'] + 40:
            f.append(f"description claims {max(claims)} m, profile max {a['committed_max']:.0f} m")
        if abs(a['e0'] - a['e_end']) > 60 and a['e0'] > a['e_end']:
            f.append(f"path runs high→low ({a['e0']:.0f}→{a['e_end']:.0f} m)")
        if f:
            print(f"* {a['id']}")
            for x in f:
                print(f'    - {x}')

    if args.charts:
        os.makedirs(args.charts, exist_ok=True)
        for a in out[:args.top]:
            chart(a, os.path.join(args.charts, f"{a['id']}.png"))
        print(f'\n{args.top} charts -> {args.charts}')


if __name__ == '__main__':
    sys.exit(main())
