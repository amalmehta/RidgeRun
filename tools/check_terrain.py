# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "pyproj==3.7.2"]
# ///
"""Check the shipped terrain against USGS's own point-query service, which this project doesn't build from.

    uv run tools/check_terrain.py

Decodes public/data/near.height.bin on its own (not with the app's code) and compares heights along
Ridge Run. Fails if the RMS difference reaches 0.25 m.
"""
import gzip
import json
import math
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from pyproj import Transformer

DATA = Path(__file__).resolve().parent.parent / "public/data"
SERVICE = "https://epqs.nationalmap.gov/v1/json"

meta = json.loads((DATA / "terrain.json").read_text())
tier = meta["tiers"][0]
w, h = tier["width"], tier["height"]
planes = np.frombuffer(gzip.decompress((DATA / "near.height.bin").read_bytes()), "u1").reshape(2, -1)
folded = (planes[0].astype("i8") | planes[1].astype("i8") << 8).reshape(h, w)
miss = np.where(folded & 1, -(folded + 1) // 2, folded // 2)
miss[0, 0] = tier["first"]
z = tier["base"] + tier["step"] * miss.cumsum(0).cumsum(1)

line = np.array(json.loads((DATA / "trails.json").read_text())["ridgeRun"])
along = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
at = np.linspace(0, along[-1], 24)
xs, zs = np.interp(at, along, line[:, 0]), np.interp(at, along, line[:, 1])


def ours(x, south):
    u, v = (x - tier["x"]) / tier["cell"], (south - tier["z"]) / tier["cell"]
    i, j = int(u), int(v)
    fx, fz = u - i, v - j
    return (z[j, i] * (1 - fx) + z[j, i + 1] * fx) * (1 - fz) + (z[j + 1, i] * (1 - fx) + z[j + 1, i + 1] * fx) * fz


# 4269 is NAD83, the datum the lidar is stored in. Asking in WGS84 (4326) lands about 1.5 m away here.
def theirs(lon, lat):
    query = urllib.parse.urlencode({"x": lon, "y": lat, "wkid": 4269, "units": "Meters"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(f"{SERVICE}?{query}", timeout=20) as r:
                answer = json.loads(r.read())
                return float(answer["value"]), answer.get("resolution")
        except (OSError, ValueError, KeyError):
            if attempt == 3:
                raise


to_lonlat = Transformer.from_crs(meta["origin"]["crs"], 4269, always_xy=True)
lon, lat = to_lonlat.transform(meta["origin"]["easting"] + xs, meta["origin"]["northing"] - zs)
with ThreadPoolExecutor(6) as pool:
    answers = list(pool.map(theirs, lon, lat))
errors = np.array([ours(x, s) - a[0] for x, s, a in zip(xs, zs, answers)])
rms = math.sqrt((errors**2).mean())
print(f"{len(errors)} points along Ridge Run, service resolution {sorted({a[1] for a in answers})} m")
print(f"difference: RMS {rms:.3f} m, mean {errors.mean():+.3f} m, worst {np.abs(errors).max():.3f} m")

# A one-sided error could mean our grid is shifted. Find the sideways shift that fits best.
shifts = [(math.sqrt(np.mean([(ours(x + dx, s + dz) - a[0]) ** 2 for x, s, a in zip(xs, zs, answers)])), dx, dz)
          for dx in np.arange(-1.5, 1.6, 0.25) for dz in np.arange(-1.5, 1.6, 0.25)]
best, dx, dz = min(shifts)
print(f"best fit: RMS {best:.3f} m if sampled {dx:+.2f} m east, {dz:+.2f} m south")
sys.exit(rms >= 0.25)
