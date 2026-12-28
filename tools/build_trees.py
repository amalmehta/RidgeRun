# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "scikit-image==0.25.2", "tifffile==2025.10.16", "imagecodecs==2025.11.11", "pyproj==3.7.2", "laspy[lazrs]==2.6.1"]
# ///
"""Find every tree around the run in the lidar points, and write public/data/trees.bin.

    uv run tools/build_trees.py

Run tools/build_terrain.py first: this uses its cached ground heights and its lift lines.
A tree is a local peak in the canopy. Its height is measured, and so is the ground its crown covers.
"""
import gzip
import json

import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, maximum_filter, rank_filter, uniform_filter
from scipy.spatial import cKDTree
from skimage.draw import line as draw_line
from skimage.segmentation import watershed

from build_terrain import CACHE, CRS, ORIGIN, OUT, TIERS
from lidar_points import canopy

CELL = 0.5  # metres per canopy cell
SHORTEST = 2.5  # metres; shorter plants would be under the snow or read as noise
EDGE = 1.0  # metres; the same as in src/cover.js
SPIKE = 4.0  # metres
LIFT_CLEARANCE = 6.0  # metres each side of a lift line: cables, chairs and towers, in a corridor kept clear of trees
BLOCK = 64  # metres; the same as in src/forest.js, along with the three steps below
PLACE_STEP, TALL_STEP, WIDE_STEP = 0.05, 0.2, 0.05


def find_trees(top, points, split, roof, lifts):
    """Columns of x east and y south of the box corner, height, crown radius, all in metres."""
    # Leafy things split most laser pulses into several returns; roofs, towers and rock hardly any.
    window = 7
    seen = uniform_filter(points.astype("f4"), window)
    leafy = uniform_filter(split.astype("f4"), window) / np.maximum(seen, 1e-3)
    built = (maximum_filter(roof, 7) > 0) | ((leafy < 0.15) & (top > SHORTEST))
    near_lift = np.zeros(top.shape, bool)
    h, w = top.shape
    for path in lifts:
        cells = [(round(y / CELL), round(x / CELL)) for x, y in path]
        for a, b in zip(cells, cells[1:]):
            j, i = draw_line(*a, *b)
            ok = (i >= 0) & (i < w) & (j >= 0) & (j < h)
            near_lift[j[ok], i[ok]] = True
    near_lift = distance_transform_edt(~near_lift) * CELL < LIFT_CLEARANCE
    # A third of the cells caught no pulse. Give them the average of the neighbours that did.
    hit = points > 0
    around = uniform_filter(np.where(hit, top, 0), 3) / np.maximum(uniform_filter(hit.astype("f4"), 3), 1e-3)
    # A lone cell far above all its neighbours is a bird or a stray echo, not a treetop.
    top = np.minimum(top, rank_filter(top, -3, size=3) + SPIKE)
    clean = np.where(built | near_lift, 0, np.where(hit, top, around))

    smooth = gaussian_filter(clean, 1.0)
    tall = maximum_filter(clean, 3)
    j, i = np.nonzero((smooth == maximum_filter(smooth, 3)) & (clean > 0) & (tall >= SHORTEST))
    # Taller trees have wider crowns, so a peak must stand clear of anything taller over a wider patch.
    spot, rank = np.stack([i, j], 1) * CELL, smooth[j, i]
    reach = 0.6 + 0.06 * rank
    pairs = cKDTree(spot).query_pairs(float(reach.max()), output_type="ndarray")
    apart = np.hypot(*(spot[pairs[:, 0]] - spot[pairs[:, 1]]).T)
    lower = np.where(rank[pairs[:, 0]] < rank[pairs[:, 1]], pairs[:, 0], pairs[:, 1])
    keep = np.ones(len(i), bool)
    keep[lower[apart <= reach[lower]]] = False
    # Crowns cut off at the edge of the area each leave a false peak there. src/cover.js plants this strip instead.
    keep &= (np.minimum(i, w - 1 - i) >= EDGE / CELL) & (np.minimum(j, h - 1 - j) >= EDGE / CELL)
    i, j = i[keep], j[keep]
    label = np.zeros(top.shape, "i4")
    label[j, i] = np.arange(1, len(i) + 1)
    crowns = watershed(-smooth, label, mask=clean > np.maximum(1.0, 0.15 * tall))
    area = np.bincount(crowns.ravel(), minlength=len(i) + 1)[1:] * CELL * CELL
    height = tall[j, i]
    wide = np.clip(np.sqrt(area / np.pi) * 1.1, 0.10 * height, 0.30 * height)  # keeps odd crowns tree-shaped
    print(f"  {len(i)} trees; {100 * near_lift.mean():.1f}% of the area is lift line, "
          f"{100 * (built & (top > SHORTEST)).sum() / (top > SHORTEST).sum():.1f}% of tall cells set aside as built or rock")
    return (i + 0.5) * CELL, (j + 0.5) * CELL, height, wide


def main():
    box = TIERS[0][2]
    kept = CACHE / "canopy.npz"
    if not kept.exists():
        d = np.load(CACHE / "lidar.npz")
        grids = canopy(box, CELL, (d["z"], *d["at"]), CRS, CACHE / "points")
        np.savez_compressed(kept, **dict(zip(("top", "points", "split", "roof"), grids)))
    d = np.load(kept)
    left, up = box[0] - ORIGIN[0], ORIGIN[1] - box[3]
    lifts = [[(x - left, z - up) for x, z in lift["line"]] for lift in json.loads((OUT / "trails.json").read_text())["lifts"]]
    x, y, tall, wide = find_trees(d["top"], d["points"], d["split"], d["roof"], lifts)

    order = np.lexsort((x, y, x // BLOCK, y // BLOCK))
    x, y, tall, wide = (a[order] for a in (x, y, tall, wide))
    columns = []
    for v, step, limit in ((x, PLACE_STEP, 65535), (y, PLACE_STEP, 65535), (tall, TALL_STEP, 255), (wide, WIDE_STEP, 255)):
        q = np.round(v / step)
        if q.max() > limit:
            raise SystemExit("A tree is off the scale")
        q = q.astype("u2")
        columns += [(q & 255).astype("u1"), (q >> 8).astype("u1")] if limit > 255 else [q.astype("u1")]
    blob = gzip.compress(b"".join(c.tobytes() for c in columns), 9, mtime=0)
    (OUT / "trees.bin").write_bytes(blob)
    q = np.percentile(tall, [10, 50, 90, 100])
    print(f"  heights: 10% under {q[0]:.1f} m, middle {q[1]:.1f}, 10% over {q[2]:.1f}, tallest {q[3]:.1f}")
    print(f"  crown radius: middle {np.median(wide):.2f} m; file {len(blob) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
