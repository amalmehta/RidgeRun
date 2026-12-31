# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "tifffile==2025.10.16", "imagecodecs==2025.11.11", "pyproj==3.7.2"]
# ///
"""Name what can be seen from the run: peaks and towns, into one small file.

    uv run tools/build_places.py

The names, places and heights are OpenStreetMap's, most of which came from the U.S. Geological Survey's own list.
Which of them are in view is worked out on the page, from the measured ground.
"""
import json
import urllib.parse
import urllib.request

from build_terrain import CACHE, ORIGIN, OUT, OVERPASS, TIERS, to_utm

AREA = "38.55,-120.35,39.35,-119.50"  # south, west, north, east: Lake Tahoe and the mountains round it


def ask():
    path = CACHE / "places.json"
    if not path.exists():
        print("  fetching places")
        query = (f'[out:json][timeout:25];(node["natural"="peak"]["name"]({AREA});'
                 f'node["place"~"^(city|town|village)$"]["name"]({AREA}););out tags center;')
        request = urllib.request.Request(OVERPASS, urllib.parse.urlencode({"data": query}).encode(),
                                         {"User-Agent": "terrain-prototype/1.0"})
        with urllib.request.urlopen(request, timeout=60) as r:
            path.write_bytes(r.read())
    return json.loads(path.read_text())["elements"]


def main():
    x0, y0, x1, y1 = TIERS[-1][2]  # what the page has ground for
    places = []
    for t in ask():
        tags = t["tags"]
        x, y = to_utm.transform(t["lon"], t["lat"])
        if not (x0 + 200 < x < x1 - 200 and y0 + 200 < y < y1 - 200):
            continue
        try:
            height = round(float(tags["ele"]))
        except (KeyError, ValueError):
            height = None
        peak = tags.get("natural") == "peak"
        if peak and height is None:
            continue
        places.append([tags["name"], "peak" if peak else "town", round(x - ORIGIN[0]), round(ORIGIN[1] - y), height if peak else None])
    places.sort(key=lambda p: (p[1], -(p[4] or 0), p[0]))
    (OUT / "places.json").write_text("[\n" + ",\n".join(json.dumps(p, ensure_ascii=False) for p in places) + "\n]\n")
    print(f"  {sum(p[1] == 'peak' for p in places)} peaks and {sum(p[1] == 'town' for p in places)} towns")


if __name__ == "__main__":
    main()
