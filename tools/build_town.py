# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "tifffile==2025.10.16", "imagecodecs==2025.11.11", "pyproj==3.7.2", "laspy[lazrs]==2.6.1"]
# ///
"""South Lake Tahoe and Stateline: every mapped building and road. Writes public/data/town.bin.

    uv run tools/build_town.py

The outlines are OpenStreetMap's. A building becomes the smallest upright box around its outline. In the
middle of Stateline, where the hotel towers stand, heights are measured from the USGS lidar, and a tower is
kept apart from the low building around it. Elsewhere few buildings carry a height, so most are given a
usual one for their kind and size.
"""
import gzip
import json
import re
import struct
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from pyproj import Transformer
from scipy.ndimage import label
from scipy.spatial import ConvexHull

import lidar_points
from build_terrain import CACHE, CRS, ORIGIN, OUT, OVERPASS

BOX = "38.835,-120.065,39.015,-119.895"  # south, west, north, east
STEP = 0.5  # metres; how finely each value is stored, as in src/town.js
SMALLEST = 40  # square metres; sheds are too small to see from the run
STOREY = 3.3
CENTRE = (-3100, -5300, -2200, -3850)  # scene metres: the part of Stateline measured by lidar
CELL = 3.0  # metres, for the height grids there
TOWER = 9.0  # metres above the rest of the building
ROADS = {"trunk": 16, "primary": 14, "secondary": 11, "tertiary": 9, "residential": 7, "unclassified": 7}  # metres wide


def fetch():
    path = CACHE / "town.json"
    if not path.exists():
        kinds = "|".join(ROADS)
        query = (f'[out:json][timeout:90];(way["building"]({BOX});relation["building"]({BOX});'
                 f'way["highway"~"^({kinds})$"]({BOX}););out geom;')
        request = urllib.request.Request(OVERPASS, urllib.parse.urlencode({"data": query}).encode(),
                                         {"User-Agent": "terrain-prototype/1.0"})
        with urllib.request.urlopen(request, timeout=100) as r:
            path.write_bytes(r.read())
    return json.loads(path.read_text())["elements"]


def box(p):
    """(centre x, centre z, length, width, angle) of the smallest rectangle around the points."""
    hull = p[ConvexHull(p).vertices]
    edge = np.roll(hull, -1, 0) - hull
    best = None
    for a in np.arctan2(edge[:, 1], edge[:, 0]):
        c, s = np.cos(a), np.sin(a)
        q = hull @ np.array([[c, -s], [s, c]])
        lo, hi = q.min(0), q.max(0)
        size = hi - lo
        if best is None or size.prod() < best[0]:
            mid = (lo + hi) / 2
            best = size.prod(), mid[0] * c - mid[1] * s, mid[0] * s + mid[1] * c, *size, a
    _, x, z, long, wide, a = best
    if wide > long:
        long, wide, a = wide, long, a + np.pi / 2
    return x, z, long, wide, a % np.pi


def measured_heights():
    """Grids over CENTRE, first row north: highest roof and lowest ground, NaN where no point says."""
    path = CACHE / "town-heights.npz"
    x0, z0, x1, z1 = CENTRE
    w, h = round((x1 - x0) / CELL), round((z1 - z0) / CELL)
    if not path.exists():
        lidar_points.MAX_DEPTH = 10
        folder = CACHE / "town-points"
        folder.mkdir(exist_ok=True)
        to_utm = Transformer.from_crs(3857, CRS, always_xy=True)
        names = lidar_points.tiles_over((ORIGIN[0] + x0, ORIGIN[1] - z1, ORIGIN[0] + x1, ORIGIN[1] - z0), CRS)
        print(f"  {len(names)} tiles of points")
        roof, ground = np.full(w * h, -np.inf), np.full(w * h, np.inf)
        with ThreadPoolExecutor(6) as pool:
            for e, n, y, kind, returns in pool.map(lambda name: lidar_points.read_tile(name, folder, to_utm), names):
                i, j = np.floor((e - ORIGIN[0] - x0) / CELL).astype(int), np.floor((ORIGIN[1] - n - z0) / CELL).astype(int)
                ok = (i >= 0) & (i < w) & (j >= 0) & (j < h)
                k = j * w + i
                # The survey doesn't label roofs here, but a roof sends each pulse back whole, where a tree splits it.
                on, low = ok & (kind == 1) & (returns == 1), ok & (kind == 2)
                np.maximum.at(roof, k[on], y[on])
                np.minimum.at(ground, k[low], y[low])
        np.savez(path, roof=roof.reshape(h, w), ground=ground.reshape(h, w))
    grids = np.load(path)
    return tuple(np.where(np.isfinite(g), g, np.nan) for g in (grids["roof"], grids["ground"]))


def measure(p, roof, ground):
    """[(outline points, height)]: the building, then any towers on it. Empty if the lidar doesn't say."""
    x0, z0, *_ = CENTRE
    q = (p - (x0, z0)) / CELL
    if q.min() < 3 or (q.max(0) > np.array(roof.shape[::-1]) - 3).any():
        return []
    lo, hi = np.floor(q.min(0)).astype(int), np.ceil(q.max(0)).astype(int)
    i, j = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
    x, z = i + 0.5, j + 0.5
    inside = np.zeros(i.shape, bool)
    for (ax, az), (bx, bz) in zip(q[:-1], q[1:]):
        crosses = (az > z) != (bz > z)
        inside ^= crosses & (x < ax + (z - az) * (bx - ax) / np.where(bz == az, 1, bz - az))
    around = ground[max(lo[1] - 3, 0):hi[1] + 3, max(lo[0] - 3, 0):hi[0] + 3]
    top = np.where(inside, roof[j, i], np.nan)
    if np.isfinite(top).sum() < 4 or not np.isfinite(around).any():
        return []
    top -= np.nanmedian(around)
    usual = np.nanpercentile(top, 40)
    parts, count = label(np.nan_to_num(top) > usual + TOWER)
    out = [(p, max(3.0, float(usual)))]
    for k in range(1, count + 1):
        cells = np.argwhere(parts == k)
        if len(cells) * CELL**2 >= 200:
            corners = np.concatenate([cells + d for d in ((0, 0), (0, 1), (1, 0), (1, 1))])[:, ::-1]
            out.append(((corners + lo) * CELL + (x0, z0), float(np.nanpercentile(top[parts == k], 75))))
    return out


def number(text):
    found = re.match(r"\s*([\d.]+)\s*(ft|')?", text or "")
    return float(found[1]) * (0.3048 if found[2] else 1) if found else None


def height(tags, area):
    """(metres to the roof's top, whether the map says so)."""
    if h := number(tags.get("height")):
        return h, True
    if n := number(tags.get("building:levels")):
        return n * STOREY + 1.5, True
    if tags["building"] in ("house", "detached", "residential", "cabin", "yes") and area < 350:
        return 7.0, False
    return (6.0 if area < 1500 else 9.0), False


def main():
    to_grid = Transformer.from_crs(4326, CRS, always_xy=True)

    def flat(geometry):
        e, n = to_grid.transform([g["lon"] for g in geometry], [g["lat"] for g in geometry])
        return np.c_[np.array(e) - ORIGIN[0], ORIGIN[1] - np.array(n)]

    roof, ground = measured_heights()
    houses, roads, known, measured = [], [], 0, 0
    for way in fetch():
        tags = way.get("tags", {})
        rings = [way.get("geometry")] if way["type"] == "way" else [m.get("geometry") for m in way["members"] if m["role"] == "outer"]
        for ring in rings:
            if not ring or None in ring:
                continue
            p = flat(ring)
            if "highway" in tags:
                roads.append((ROADS[tags["highway"]], p))
            elif len(np.unique(p, axis=0)) >= 3:
                area = 0.5 * abs(np.sum(p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]))
                if area < SMALLEST:
                    continue
                parts = measure(p, roof, ground)
                measured += bool(parts)
                if not parts:
                    h, said = height(tags, area)
                    known += said
                    parts = [(p, h)]
                for k, (outline, h) in enumerate(parts):
                    x, z, long, wide, a = box(outline)
                    # Shrunk to the outline's own area, so an L-shaped building isn't drawn as a full block.
                    fit = np.sqrt(area / (long * wide)) if k == 0 else 0.92
                    houses.append((x, z, long * fit, wide * fit, a, h))
    b = np.array(houses)
    tallest = b[np.argsort(-b[:, 5])[:12]]
    b = b[np.lexsort((b[:, 0], b[:, 1] // 100))]
    left, top = np.floor(b[:, :2].min(0)) - 1
    left, top = min(left, min(p[:, 0].min() for _, p in roads)), min(top, min(p[:, 1].min() for _, p in roads))
    left, top = float(np.floor(left)), float(np.floor(top))
    place = lambda v, start: np.round((v - start) / STEP).astype("<u2").tobytes()
    byte = lambda v: np.clip(np.round(v), 0, 255).astype("u1").tobytes()
    points = np.concatenate([p for _, p in roads])
    blob = b"".join([
        struct.pack("<iiIII", int(left), int(top), len(b), len(roads), len(points)),
        place(b[:, 0], left), place(b[:, 1], top), place(points[:, 0], left), place(points[:, 1], top),
        np.array([len(p) for _, p in roads], "<u2").tobytes(),
        byte(b[:, 2]), byte(b[:, 3]), byte(b[:, 4] / np.pi * 255), byte(b[:, 5] * 2), byte(np.array([w for w, _ in roads])),
    ])
    packed = gzip.compress(blob, 9, mtime=0)
    (OUT / "town.bin").write_bytes(packed)
    print(f"  {len(b)} buildings ({measured} measured, {known} with a mapped height), {len(roads)} roads, {len(points)} points, {len(packed) / 1e6:.2f} MB")
    print("  tallest (x, z, long, wide, angle, height):", *np.round(tallest).astype(int).tolist(), sep="\n    ")
    print("  spans x", b[:, 0].min().round(), b[:, 0].max().round(), "z", b[:, 1].min().round(), b[:, 1].max().round())


if __name__ == "__main__":
    main()
