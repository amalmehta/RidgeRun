# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "tifffile==2025.10.16", "imagecodecs==2025.11.11", "pyproj==3.7.2"]
# ///
"""Tree cover out to the horizon, for the forest beyond the lidar. Writes public/data/cover.bin.

    uv run tools/build_cover.py

The source is the US Forest Service's map of tree canopy cover: the share of each 30 m square under trees,
estimated from satellite pictures. It is put on the far tier's grid and rounded to steps of 5%.
"""
import gzip
import io
import urllib.request

import numpy as np
import tifffile
from pyproj import Transformer
from scipy.ndimage import map_coordinates

from build_terrain import CACHE, CRS, OUT, TIERS, grid

LAYER = "mrlc_download__nlcd_tcc_conus_2021_v2021-4"
SERVICE = "https://www.mrlc.gov/geoserver/mrlc_download/wcs"
STEP = 5  # percent


def fetch():
    """(cover in percent, left, top, cell) on the source's own Albers grid."""
    path = CACHE / "cover.tif"
    if not path.exists():
        gx, gy = grid(TIERS[2])
        edge = np.r_[gx[0], gx[-1], gx[:, 0], gx[:, -1]], np.r_[gy[0], gy[-1], gy[:, 0], gy[:, -1]]
        x, y = Transformer.from_crs(CRS, 5070, always_xy=True).transform(*edge)
        url = (f"{SERVICE}?service=WCS&version=2.0.1&request=GetCoverage&coverageId={LAYER}&format=image/geotiff"
               f"&subset=X({x.min() - 200:.0f},{x.max() + 200:.0f})&subset=Y({y.min() - 200:.0f},{y.max() + 200:.0f})")
        with urllib.request.urlopen(url, timeout=90) as r:
            path.write_bytes(r.read())
    with tifffile.TiffFile(io.BytesIO(path.read_bytes())) as t:
        page = t.pages[0]
        across, _, _, left, _, down, _, top = page.tags["ModelTransformationTag"].value[:8]
        if across != -down:
            raise SystemExit("The tree-cover map came back turned or stretched")
        return page.asarray(), left, top, across


def main():
    raw, left, top, cell = fetch()
    print(f"  source {raw.shape}, cell {cell} m, values {raw.min()} to {raw.max()}")
    raw = np.where(raw > 100, 0, raw).astype("f4")  # 254 and 255 mean "not mapped"
    x, y = Transformer.from_crs(CRS, 5070, always_xy=True).transform(*grid(TIERS[2]))
    cover = map_coordinates(raw, [(top - y) / cell - 0.5, (x - left) / cell - 0.5], order=1, mode="nearest")
    q = np.clip(np.round(cover / STEP), 0, 100 / STEP).astype("u1")
    blob = gzip.compress(q.tobytes(), 9, mtime=0)
    (OUT / "cover.bin").write_bytes(blob)
    print(f"  {q.shape[1]} x {q.shape[0]}, {100 * (q > 0).mean():.0f}% has trees, mean {cover.mean():.0f}%, {len(blob) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
