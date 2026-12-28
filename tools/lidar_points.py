"""Reads the USGS lidar point cloud over the detailed area and boils it down to grids.

The points are public "Entwine" tiles: an octree of small LAZ files, coarse to fine. Going down to
MAX_DEPTH gives about 7 points per square metre, enough to tell single trees apart.
"""
import io
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

import laspy
import numpy as np
from pyproj import Transformer
from scipy.ndimage import map_coordinates

SOURCE = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SierraNevada_8_2022/"
MAX_DEPTH = 11
NOISE = (7, 18)  # the survey's own labels for stray low and high points
BUILDING = 6
CEILING = 60.0  # metres above ground; anything higher is a bird or an error


def fetch(url, tries=4):
    for k in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return r.read()
        except OSError:
            if k == tries - 1:
                raise


def tiles_over(box, crs):
    """Names of every tile touching the box (xmin, ymin, xmax, ymax), down to MAX_DEPTH."""
    meta = json.loads(fetch(SOURCE + "ept.json"))
    x0, y0, z0, x1, *_ = meta["bounds"]
    size = x1 - x0
    to_web = Transformer.from_crs(crs, 3857, always_xy=True)
    x, y = to_web.transform([box[0], box[2], box[0], box[2]], [box[1], box[1], box[3], box[3]])

    def touches(name):
        d, i, j, _ = map(int, name.split("-"))
        s = size / 2**d
        return (d <= MAX_DEPTH and x0 + i * s < max(x) and x0 + (i + 1) * s > min(x)
                and y0 + j * s < max(y) and y0 + (j + 1) * s > min(y))

    found, todo = [], ["0-0-0-0"]
    with ThreadPoolExecutor(8) as pool:
        while todo:
            deeper = []
            for page in pool.map(lambda n: json.loads(fetch(f"{SOURCE}ept-hierarchy/{n}.json")), todo):
                for name, count in page.items():
                    if touches(name):
                        (deeper if count == -1 else found).append(name)
            todo = deeper
    return found


def read_tile(name, folder, to_utm):
    """x, y, z, class and number of returns for one tile, in our metres."""
    path = folder / f"{name}.laz"
    if not path.exists():
        part = path.with_suffix(".part")
        part.write_bytes(fetch(f"{SOURCE}ept-data/{name}.laz"))
        part.rename(path)
    las = laspy.read(io.BytesIO(path.read_bytes()))
    x, y = np.asarray(las.x), np.asarray(las.y)
    if int(name.split("-")[0]) >= 9 and len(x) > 1000:
        # Over a few hundred metres the change of map grid is a plain stretch and turn, so fit one: far quicker.
        cx, cy, half = x.mean(), y.mean(), max(np.ptp(x), np.ptp(y)) / 2 + 1
        u, v = np.meshgrid([-1.0, 0, 1], [-1.0, 0, 1])
        terms = lambda a, b: np.stack([np.ones_like(a), a, b, a * b, a * a, b * b])
        ex, ey = to_utm.transform(cx + u.ravel() * half, cy + v.ravel() * half)
        fit = np.linalg.lstsq(terms(u.ravel(), v.ravel()).T, np.stack([ex, ey], 1), rcond=None)[0]
        x, y = fit.T @ terms((x - cx) / half, (y - cy) / half)
    else:
        x, y = to_utm.transform(x, y)
    return x, y, np.asarray(las.z), np.asarray(las.classification), np.asarray(las.number_of_returns)


def canopy(box, cell, ground, crs, folder, log=print):
    """Grids over the box, first row north: height of the highest return above the ground, points per
    cell, points from split pulses per cell (leafy things split a pulse, roofs don't), and roof points.

    ground: (heights, left, top, cell) with left and top at the outer corner of the first cell.
    """
    folder.mkdir(parents=True, exist_ok=True)
    to_utm = Transformer.from_crs(3857, crs, always_xy=True)
    x0, y0, x1, y1 = box
    w, h = round((x1 - x0) / cell), round((y1 - y0) / cell)
    top = np.zeros(w * h, "f4")
    counts = {k: np.zeros(w * h, "u2") for k in ("points", "split", "roof")}
    z0, left, up, step = ground
    slope_n, slope_e = np.gradient(z0, step)
    pull, push, misses = np.zeros((3, 3)), np.zeros(3), []

    names = tiles_over(box, crs)
    log(f"  {len(names)} tiles of points")
    with ThreadPoolExecutor(6) as pool:
        jobs = {pool.submit(read_tile, n, folder, to_utm) for n in names}
        for k, job in enumerate(as_completed(set(jobs))):
            x, y, z, kind, returns = job.result()
            jobs.discard(job)
            keep = (x > x0) & (x < x1) & (y > y0) & (y < y1) & ~np.isin(kind, NOISE)
            x, y, z, kind, returns = (a[keep] for a in (x, y, z, kind, returns))
            if not len(x):
                continue
            at = [(up - y) / step - 0.5, (x - left) / step - 0.5]
            above = z - map_coordinates(z0, at, order=1, mode="nearest")
            bare = np.flatnonzero((kind == 2) & (np.abs(above) < 3))[::20]
            if len(bare):
                # If the points sat a little to one side, the misses would follow the slope of the ground.
                spot = [a[bare] for a in at]
                tilt = np.stack([np.ones(len(bare)), map_coordinates(slope_e, spot, order=1, mode="nearest"),
                                 -map_coordinates(slope_n, spot, order=1, mode="nearest")])
                pull += tilt @ tilt.T
                push += tilt @ above[bare]
                misses.append(above[bare])
            ok = above < CEILING
            i = ((x[ok] - x0) / cell).astype("i4") + w * ((y1 - y[ok]) / cell).astype("i4")
            np.maximum.at(top, i, above[ok].astype("f4"))
            for name, which in (("points", slice(None)), ("split", returns[ok] > 1), ("roof", kind[ok] == BUILDING)):
                np.add.at(counts[name], i[which], np.uint16(1))  # touches only this tile's cells
            if k % 100 == 99:
                log(f"  {k + 1} of {len(names)}")
    lift, east, north = np.linalg.solve(pull, push)
    misses = np.concatenate(misses)
    log(f"  bare-ground points against our ground: typical miss {np.sqrt((misses ** 2).mean()):.3f} m, "
        f"offset {lift:+.3f} m up, {-east:+.2f} m east, {-north:+.2f} m north")
    return top.reshape(h, w), *(counts[k].reshape(h, w) for k in ("points", "split", "roof"))
