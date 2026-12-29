# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "tifffile==2025.10.16", "imagecodecs==2025.11.11", "pyproj==3.7.2"]
# ///
"""Put the chairlifts near the run into one small file.

    uv run tools/build_lifts.py

OpenStreetMap gives each lift's line, its towers and how many people a chair holds. The lidar points, boiled
down by build_trees.py, give the towers' heights. Run that first.
"""
import json
import math
import urllib.parse
import urllib.request

import numpy as np

from build_terrain import CACHE, ORIGIN, OUT, OVERPASS, TIERS, to_utm

CELL = 0.5  # metres per cell of the canopy map
LIKELY = (8.0, 26.0)  # metres; a tower measured outside this was missed by the laser, or is really a tree


def ask():
    path = CACHE / "lifts.json"
    if not path.exists():
        print("  fetching lifts")
        query = ('[out:json][timeout:50];way["aerialway"="chair_lift"](38.895,-119.935,38.935,-119.88)->.w;'
                 'node(w.w)->.n;.n out body;.w out body;')
        request = urllib.request.Request(OVERPASS, urllib.parse.urlencode({"data": query}).encode(),
                                         {"User-Agent": "terrain-prototype/1.0"})
        with urllib.request.urlopen(request, timeout=60) as r:
            path.write_bytes(r.read())
    return json.loads(path.read_text())["elements"]


def main():
    things = ask()
    nodes = {n["id"]: n for n in things if n["type"] == "node"}
    x0, y0, x1, y1 = TIERS[0][2]
    top = np.load(CACHE / "canopy.npz")["top"]

    def measured(e, n):
        """Height of the highest echo within 1.5 m of a tower, or None if that isn't a likely tower."""
        i, j = round((e - x0) / CELL), round((y1 - n) / CELL)
        if not (3 <= i < top.shape[1] - 3 and 3 <= j < top.shape[0] - 3):
            return None
        height = float(top[j - 3 : j + 4, i - 3 : i + 4].max())
        return round(height, 1) if LIKELY[0] < height < LIKELY[1] else None

    lifts = []
    for way in (w for w in things if w["type"] == "way"):
        spots = [nodes[k] for k in way["nodes"]]
        places = [to_utm.transform(s["lon"], s["lat"]) for s in spots]
        if not any(x0 < e < x1 and y0 < n < y1 for e, n in places):
            continue
        towers = [(e, n, measured(e, n)) for s, (e, n) in zip(spots[1:-1], places[1:-1])
                  if s.get("tags", {}).get("aerialway") == "pylon"]
        found = [t for *_, t in towers if t]
        usual = round(float(np.median(found)), 1) if found else 14.0
        here = lambda e, n: [round(e - ORIGIN[0], 1), round(ORIGIN[1] - n, 1)]
        lifts.append({"name": way["tags"].get("name", ""), "seats": int(way["tags"].get("aerialway:occupancy", 4)),
                      "ends": [here(*places[0]), here(*places[-1])],
                      "towers": [[*here(e, n), t or usual] for e, n, t in towers]})
        print(f"  {lifts[-1]['name']}: {len(towers)} towers, {len(found)} measured, {min(found or [0])} to {max(found or [0])} m; "
              f"{math.dist(places[0], places[-1]):.0f} m long, {lifts[-1]['seats']} seats")
    (OUT / "lifts.json").write_text(json.dumps(lifts, separators=(",", ":")))


if __name__ == "__main__":
    main()
