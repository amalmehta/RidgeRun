# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "tifffile==2025.10.16", "imagecodecs==2025.11.11", "pyproj==3.7.2"]
# ///
"""Turn USGS lidar into the files the browser loads.

    uv run tools/build_terrain.py

Downloads only the parts it needs (cached in tools/.cache), then writes public/data/.
Every number the scene depends on that isn't measured is set in the block below.
"""
import gzip
import json
import math
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from pyproj import Proj, Transformer
from scipy.ndimage import distance_transform_edt, label, map_coordinates

from cog import read_window

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools/.cache"
OUT = ROOT / "public/data"

S3 = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation"
LIDAR = f"{S3}/1m/Projects/CA_SierraNevada_B22/TIFF/USGS_1M_11_x24y432_CA_SierraNevada_B22.tif"
SEAMLESS = S3 + "/13/TIFF/current/{0}/USGS_13_{0}.tif"  # 1/3 arc-second, about 10 m
OVERPASS = "https://overpass-api.de/api/interpreter"
RIDGE_RUN_WAY = 313466690

CRS = 26911  # NAD83 / UTM zone 11N, the lidar's own grid, in metres
ORIGIN = (247640.0, 4311760.0)  # UTM easting, northing of the scene's (0, 0)
SUN_TIME = datetime(2027, 2, 10, 20, 15, tzinfo=timezone.utc)  # 12:15 PST: a choice
OTHER_TIMES = {  # the same day; the browser fetches these only when someone picks them
    "morning": datetime(2027, 2, 10, 16, 30, tzinfo=timezone.utc),  # 8:30 PST
    "sunset": datetime(2027, 2, 11, 0, 50, tzinfo=timezone.utc),  # 16:50 PST
}
LAKE_BED_SLOPE, LAKE_BED_DROP = 0.05, 12.0  # invented: a lake floor that deepens gently from the shore, then stays flat

# name, cell size in metres, box in UTM (xmin, ymin, xmax, ymax), step the heights are stored in: rounding to it tilts
# the ground by about a fifth of a percent, which can't be seen, and makes the download a fifth smaller
TIERS = [
    ("near", 1.0, (246427.5, 4310720.5, 248900.5, 4312800.5), 0.01),
    ("mid", 8.0, (241640.0, 4305760.0, 253640.0, 4317760.0), 0.08),
    ("far", 40.0, (212640.0, 4279760.0, 296640.0, 4355760.0), 0.4),
]

to_lonlat = Transformer.from_crs(CRS, 4326, always_xy=True)
to_utm = Transformer.from_crs(4326, CRS, always_xy=True)


def cached(name, make):
    path = CACHE / f"{name}.npz"
    if not path.exists():
        print("  fetching", name)
        result = make()
        if result is None:
            raise SystemExit(f"No data for {name}")
        np.savez(path, z=result[0], at=result[1:])
    d = np.load(path)
    return d["z"], *d["at"]


def sample(source, x, y):
    z, left, top, cell = source
    return map_coordinates(z, [(top - y) / cell - 0.5, (x - left) / cell - 0.5], order=1, mode="nearest")


def grid(tier):
    _, cell, (x0, y0, x1, y1), _ = tier
    return np.meshgrid(np.arange(x0, x1 + cell / 2, cell), np.arange(y1, y0 - cell / 2, -cell))


def seamless_mosaic(level):
    """The 1/3 arc-second tiles around Tahoe, joined into one lon/lat grid."""
    box = (-120.42, 38.60, -119.30, 39.40)
    parts = [cached(f"seamless{level}-{n}", lambda n=n: read_window(SEAMLESS.format(n), box, level))
             for n in ("n39w121", "n39w120", "n40w121", "n40w120")]
    cell = parts[0][3]
    left, top = min(p[1] for p in parts), max(p[2] for p in parts)
    w = max(round((p[1] - left) / cell) + p[0].shape[1] for p in parts)
    h = max(round((top - p[2]) / cell) + p[0].shape[0] for p in parts)
    z = np.full((h, w), np.nan, "f4")
    for p in parts:
        j, i = round((top - p[2]) / cell), round((p[1] - left) / cell)
        part = z[j : j + p[0].shape[0], i : i + p[0].shape[1]]
        part[:] = np.where(np.isnan(p[0]), part, p[0])
    if np.isnan(z).any():
        raise SystemExit("Hole in the far terrain")
    return z, left, top, cell


def heights():
    x0, y0, x1, y1 = TIERS[1][2]
    lon, lat = to_lonlat.transform(np.array([x0, x1, x0, x1]), np.array([y0, y0, y1, y1]))
    box = (lon.min() - 0.01, lat.min() - 0.01, lon.max() + 0.01, lat.max() + 0.01)
    fine = cached("seamless0-n39w120", lambda: read_window(SEAMLESS.format("n39w120"), box, 0))
    mid = sample(fine, *to_lonlat.transform(*grid(TIERS[1]))).astype("f4")

    far = sample(seamless_mosaic(2), *to_lonlat.transform(*grid(TIERS[2]))).astype("f4")

    bx = TIERS[0][2]
    lidar = cached("lidar", lambda: read_window(LIDAR, (bx[0] - 2, bx[1] - 2, bx[2] + 2, bx[3] + 2), 0))
    gx, gy = grid(TIERS[0])
    i = np.round(gx - lidar[1] - 0.5).astype(int)
    j = np.round(lidar[2] - gy - 0.5).astype(int)
    near = lidar[0][j, i]
    holes = np.isnan(near)
    if holes.any():
        near[holes] = sample(fine, *to_lonlat.transform(gx[holes], gy[holes]))
    print(f"  lidar covers {100 * (1 - holes.mean()):.2f}% of the near box; the rest is 10 m data")
    return [near, mid, far]


def find_lake(z, tier):
    """The water surface is the one huge dead-flat patch in the elevation data."""
    values, counts = np.unique(np.round(z, 1), return_counts=True)
    level = float(values[counts.argmax()])
    parts, _ = label(np.abs(z - level) < 0.06)
    return level, parts == np.bincount(parts[parts > 0]).argmax()


def sun_position(when, lon, lat):
    """NOAA's solar position formulas. Returns (altitude, azimuth clockwise from true north) in radians."""
    day = (when - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / 86400
    t = day / 36525
    L = math.radians((280.46646 + 36000.76983 * t) % 360)
    M = math.radians(357.52911 + 35999.05029 * t)
    C = math.radians((1.914602 - 0.004817 * t) * math.sin(M) + 0.019993 * math.sin(2 * M))
    tilt = math.radians(23.439291 - 0.0130042 * t)
    sun_lon = L + C
    declination = math.asin(math.sin(tilt) * math.sin(sun_lon))
    right_ascension = math.atan2(math.cos(tilt) * math.sin(sun_lon), math.cos(sun_lon))
    sidereal = math.radians((280.46061837 + 360.98564736629 * day + lon) % 360)
    hour = sidereal - right_ascension
    phi = math.radians(lat)
    altitude = math.asin(math.sin(phi) * math.sin(declination) + math.cos(phi) * math.cos(declination) * math.cos(hour))
    azimuth = math.atan2(-math.sin(hour), math.tan(declination) * math.cos(phi) - math.sin(phi) * math.cos(hour))
    return altitude, azimuth % (2 * math.pi)


def horizon(z, cell, azimuth, reach):
    """Steepest slope (tangent) from each cell up to anything within `reach` metres along `azimuth`."""
    dx, dy = math.sin(azimuth), -math.cos(azimuth)  # array rows run north to south
    best = np.full(z.shape, -10.0, "f4")
    h, w = z.shape
    step, seen = 1.0, set()
    while step * cell <= reach:
        i, j = round(step * dx), round(step * dy)
        if (i, j) not in seen and (i or j) and abs(i) < w and abs(j) < h:
            seen.add((i, j))
            here = slice(max(0, -j), h - max(0, j)), slice(max(0, -i), w - max(0, i))
            there = slice(max(0, j), h + min(0, j)), slice(max(0, i), w + min(0, i))
            rise = (z[there] - z[here]) / (math.hypot(i, j) * cell)
            np.maximum(best[here], rise, out=best[here])
        step = max(step + 1, step * 1.15)
    return best


def bake_light(zs, suns):
    """Per tier: how much of the sun's disc is visible for each sun, and how open the sky is above the snow."""
    near2 = zs[0][::2, ::2]
    work = [(near2, 2.0, 300), (zs[1], 8.0, 3000), (zs[2][::2, ::2], 80.0, 15000)]
    axes = []
    for (z, cell, _), tier in zip(work, TIERS):
        x0, _, _, y1 = tier[2]
        axes.append((x0 + np.arange(z.shape[1]) * cell, y1 - np.arange(z.shape[0]) * cell))

    def from_coarser(values, level):
        """Bring a coarser tier's result onto this tier's grid."""
        (x, y), (cx, cy) = axes[level], axes[level + 1]
        cell = work[level + 1][1]
        gx, gy = np.meshgrid((x - cx[0]) / cell, (cy[0] - y) / cell)
        return map_coordinates(values, [gy, gx], order=1, mode="nearest").astype("f4")

    directions = 16

    def one(d):
        is_sun = d >= directions
        altitude, angle = suns[d - directions] if is_sun else (None, 2 * math.pi * d / directions)
        coarser, out = None, {}
        for level in (2, 1, 0):
            z, cell, reach = work[level]
            h = horizon(z, cell, angle, reach)
            if coarser is not None:
                h = np.maximum(h, from_coarser(coarser, level))
            coarser = h
            if is_sun:
                r = math.radians(0.27)  # the sun's apparent radius
                s = np.clip((altitude - np.arctan(h) + r) / (2 * r), 0, 1)
                out[level] = s * s * (3 - 2 * s)
            else:
                gy, gx = np.gradient(z, cell)
                slope = gx * math.sin(angle) - gy * math.cos(angle)
                over = np.maximum(np.arctan(h) - np.arctan(slope), 0)
                out[level] = np.cos(over) ** 2 / directions
        return out

    skies = [np.zeros(w[0].shape, "f4") for w in work]
    with ThreadPoolExecutor(4) as pool:
        baked = []
        for d, out in enumerate(pool.map(one, range(directions + len(suns)))):
            print(f"  direction {d + 1} of {directions + len(suns)}")
            if d >= directions:
                baked.append(out)
            else:
                for level in range(3):
                    skies[level] += out[level]
    return [[b[level] for level in range(3)] for b in baked], skies


def pack(ints):
    """Store each value as its difference from a flat-plane guess, low bytes then high bytes, gzipped."""
    q = ints.astype("i4")
    r = q.copy()
    r[1:, 1:] = q[1:, 1:] - q[1:, :-1] - q[:-1, 1:] + q[:-1, :-1]
    r[0, 1:] = q[0, 1:] - q[0, :-1]
    r[1:, 0] = q[1:, 0] - q[:-1, 0]
    first, r[0, 0] = int(q[0, 0]), 0
    folded = np.where(r < 0, -2 * r - 1, 2 * r)  # 0, -1, 1, -2, 2 ... so small misses have an empty high byte
    if folded.max() > 65535:
        raise SystemExit("Height step too large for 16 bits")
    b = folded.astype("<u2").view("u1")
    return first, gzip.compress(b.reshape(-1, 2).T.tobytes(), 7, mtime=0)


def pack_light(*shares):
    planes = []
    for step, v in zip((1, 2), shares):  # the sun's share, then the sky's, which is smooth enough for half the steps
        q = np.minimum(step * np.round(np.clip(v, 0, 1) * 255 / step), 255).astype("i2")
        planes.append(np.diff(q, axis=1, prepend=0).astype("u1").tobytes())
    return gzip.compress(b"".join(planes), 7, mtime=0)


def trails():
    path = CACHE / "osm.json"
    if not path.exists():
        print("  fetching trails")
        query = ('[out:json][timeout:50];(way["piste:type"="downhill"](38.895,-119.935,38.935,-119.88);'
                 'way["aerialway"](38.895,-119.935,38.935,-119.88););out tags geom;')
        request = urllib.request.Request(OVERPASS, urllib.parse.urlencode({"data": query}).encode(),
                                         {"User-Agent": "terrain-prototype/1.0"})
        with urllib.request.urlopen(request, timeout=60) as r:
            path.write_bytes(r.read())
    data = json.loads(path.read_text())
    x0, y0, x1, y1 = TIERS[0][2]
    runs, lifts, ridge = [], [], None
    for way in data["elements"]:
        tags, geometry = way["tags"], way["geometry"]
        x, y = to_utm.transform([p["lon"] for p in geometry], [p["lat"] for p in geometry])
        x, y = np.array(x), np.array(y)
        line = [[round(a - ORIGIN[0], 1), round(ORIGIN[1] - b, 1)] for a, b in zip(x, y)]
        if way["id"] == RIDGE_RUN_WAY:
            ridge = line
        if not ((x > x0) & (x < x1) & (y > y0) & (y < y1)).any():
            continue
        if tags.get("aerialway") in ("chair_lift", "gondola", "cable_car", "t-bar", "platter", "magic_carpet"):
            lifts.append({"name": tags.get("name", ""), "line": line})
        elif "piste:type" in tags and len(line) > 1 and line[0] != line[-1]:
            runs.append({"name": tags.get("name", ""), "level": tags.get("piste:difficulty", ""), "line": line})
    if ridge is None:
        raise SystemExit("Ridge Run is missing from the OpenStreetMap answer")
    return {"ridgeRun": ridge, "runs": runs, "lifts": lifts}


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    print("Heights")
    zs = heights()
    lake_level, lake = find_lake(zs[2], TIERS[2])
    gx, gy = grid(TIERS[2])
    bounds = [float(gx[lake].min()), float(gy[lake].min()), float(gx[lake].max()), float(gy[lake].max())]
    area = lake.sum() * 40 * 40 / 1e6
    print(f"  lake level {lake_level} m, area {area:.0f} km2")
    for tier, water in ((2, lake), (1, np.abs(zs[1] - lake_level) < 0.06)):
        from_shore = distance_transform_edt(water) * TIERS[tier][1]
        zs[tier] -= np.minimum(from_shore * LAKE_BED_SLOPE, LAKE_BED_DROP).astype("f4")

    lon, lat = to_lonlat.transform(*ORIGIN)
    # Grid north is not quite true north this far from the zone's centre line.
    convergence = math.radians(Proj(CRS).get_factors(lon, lat).meridian_convergence)
    suns = []
    for when in (SUN_TIME, *OTHER_TIMES.values()):
        altitude, azimuth = sun_position(when, lon, lat)
        suns.append((altitude, azimuth - convergence))
        print(f"  {when:%H:%M} UTC: sun {math.degrees(altitude):.1f} deg high, azimuth {math.degrees(azimuth):.1f}")

    print("Light")
    (midday, *others), skies = bake_light(zs, suns)

    print("Writing")
    meta = {
        "origin": {"crs": f"EPSG:{CRS}", "easting": ORIGIN[0], "northing": ORIGIN[1], "lon": lon, "lat": lat},
        "sun": {"time": SUN_TIME.isoformat(), "altitude": suns[0][0], "azimuth": suns[0][1]},
        "times": {name: {"time": when.isoformat(), "altitude": sun[0], "azimuth": sun[1]}
                  for (name, when), sun in zip(OTHER_TIMES.items(), suns[1:])},
        "lake": {"level": lake_level, "minX": bounds[0] - ORIGIN[0], "maxX": bounds[2] - ORIGIN[0],
                 "minZ": ORIGIN[1] - bounds[3], "maxZ": ORIGIN[1] - bounds[1], "areaKm2": round(area, 1)},
        "tiers": [],
    }
    total = 0
    for (name, cell, box, step), z, (sun, sky) in zip(TIERS, zs, zip(midday, skies)):
        base = math.floor(float(z.min()))
        first, blob = pack(np.round((z - base) / step))
        shade = pack_light(sun, sky)
        (OUT / f"{name}.height.bin").write_bytes(blob)
        (OUT / f"{name}.light.bin").write_bytes(shade)
        total += len(blob) + len(shade)
        meta["tiers"].append({
            "name": name, "cell": cell, "width": z.shape[1], "height": z.shape[0],
            "x": box[0] - ORIGIN[0], "z": ORIGIN[1] - box[3], "base": base, "step": step, "first": first,
            "lightWidth": sun.shape[1], "lightHeight": sun.shape[0], "lightCell": cell * (1 if name == "mid" else 2),
            "bytes": len(blob) + len(shade),
        })
        print(f"  {name}: {z.shape[1]} x {z.shape[0]}, {z.min():.0f} to {z.max():.0f} m, "
              f"{len(blob) / 1e6:.2f} + {len(shade) / 1e6:.2f} MB, {100 * (sun < 0.5).mean():.1f}% in shadow")
    for name, tiers in zip(OTHER_TIMES, others):
        planes = b"".join(gzip.decompress(pack_light(sun)) for sun in tiers)
        blob = gzip.compress(planes, 7, mtime=0)  # one stream: browsers can't unpack several joined together
        (OUT / f"{name}.sun.bin").write_bytes(blob)
        print(f"  {name}: {len(blob) / 1e6:.2f} MB, {100 * (tiers[0] < 0.5).mean():.1f}% of the near tier in shadow")
    (OUT / "terrain.json").write_text(json.dumps(meta, indent=1))
    (OUT / "trails.json").write_text(json.dumps(trails(), separators=(",", ":")))
    print(f"  total {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
