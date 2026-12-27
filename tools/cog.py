"""Read a window out of a large GeoTIFF over HTTP without downloading the whole file.

USGS elevation tiles are cloud-optimised: the image is cut into 512-pixel squares and
smaller copies ("overviews") are stored alongside. A range request can fetch one square.
"""
import io
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import tifffile

BLOCK = 1 << 20


class HttpFile(io.RawIOBase):
    """A seekable, read-only file backed by HTTP range requests, cached in 1 MiB blocks."""

    def __init__(self, url):
        self.url, self.pos, self.blocks = url, 0, {}
        request = urllib.request.Request(url, method="HEAD")
        with urllib.request.urlopen(request, timeout=30) as r:
            self.size = int(r.headers["Content-Length"])

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset + (0 if whence == 0 else self.pos if whence == 1 else self.size)
        return self.pos

    def _block(self, i):
        if i not in self.blocks:
            end = min(self.size, (i + 1) * BLOCK) - 1
            request = urllib.request.Request(self.url, headers={"Range": f"bytes={i * BLOCK}-{end}"})
            for attempt in range(4):
                try:
                    with urllib.request.urlopen(request, timeout=30) as r:
                        self.blocks[i] = r.read()
                    break
                except OSError:
                    if attempt == 3:
                        raise
        return self.blocks[i]

    def prefetch(self, ranges):
        wanted = {b for start, n in ranges for b in range(start // BLOCK, (start + n - 1) // BLOCK + 1)}
        with ThreadPoolExecutor(12) as pool:
            list(pool.map(self._block, wanted - set(self.blocks)))

    def read(self, n=-1):
        n = self.size - self.pos if n < 0 else min(n, self.size - self.pos)
        out = bytearray()
        while n > 0:
            i, offset = divmod(self.pos, BLOCK)
            piece = self._block(i)[offset : offset + n]
            out += piece
            self.pos += len(piece)
            n -= len(piece)
        return bytes(out)

    def readinto(self, buffer):
        data = self.read(len(buffer))
        buffer[: len(data)] = data
        return len(data)


def read_window(url, box, level=0):
    """Return (heights, left, top, cell) for box = (xmin, ymin, xmax, ymax) in the file's own CRS.

    left/top are the outer corner of the first pixel. Missing data is NaN.
    """
    f = HttpFile(url)
    tif = tifffile.TiffFile(f)
    base, page = tif.pages[0], tif.pages[level]
    scale = base.tags["ModelPixelScaleTag"].value[0]
    tie = base.tags["ModelTiepointTag"].value
    left, top = tie[3], tie[4]
    cell = scale * base.shape[1] / page.shape[1]
    height, width = page.shape
    t = page.tilewidth
    i0 = max(0, int((box[0] - left) // cell))
    i1 = min(width, int((box[2] - left) // cell) + 1)
    j0 = max(0, int((top - box[3]) // cell))
    j1 = min(height, int((top - box[1]) // cell) + 1)
    if i0 >= i1 or j0 >= j1:
        return None
    across = -(-width // t)
    tiles = [(j, i) for j in range(j0 // t, (j1 - 1) // t + 1) for i in range(i0 // t, (i1 - 1) // t + 1)]
    used = [j * across + i for j, i in tiles if page.databytecounts[j * across + i]]
    f.prefetch([(page.dataoffsets[n], page.databytecounts[n]) for n in used])
    tj, ti = tiles[0]
    out = np.full(((tiles[-1][0] - tj + 1) * t, (tiles[-1][1] - ti + 1) * t), np.nan, "f4")
    for j, i in tiles:
        n = j * across + i
        if not page.databytecounts[n]:
            continue
        f.seek(page.dataoffsets[n])
        data = np.squeeze(page.decode(f.read(page.databytecounts[n]), n)[0])
        a, b = (j - tj) * t, (i - ti) * t
        out[a : a + data.shape[0], b : b + data.shape[1]] = data
    out = out[j0 - tj * t : j1 - tj * t, i0 - ti * t : i1 - ti * t]
    out[out < -1000] = np.nan
    return out, left + i0 * cell, top - j0 * cell, cell
