// Loads the packed elevation tiers and answers "how high is the ground at (x, z)?" on the CPU.
// Scene coordinates are metres: x east, z south, y up, from the origin in terrain.json.

export async function gunzip(url, onBytes) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
  const counted = response.body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        onBytes?.(chunk.byteLength);
        controller.enqueue(chunk);
      },
    }),
  );
  return new Uint8Array(await new Response(counted.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** Undo pack() in tools/build_terrain.py: each value was stored as its miss from a flat-plane guess. */
export function unpackHeights(bytes, { width, height, base, step, first }) {
  const n = width * height;
  if (bytes.length !== n * 2) throw new Error('Terrain file is the wrong size');
  const out = new Float32Array(n);
  let above = new Int32Array(width);
  let row = new Int32Array(width);
  for (let j = 0, k = 0; j < height; j++) {
    for (let i = 0; i < width; i++, k++) {
      const folded = bytes[k] | (bytes[k + n] << 8);
      const miss = folded & 1 ? -(folded + 1) / 2 : folded / 2;
      let guess = 0;
      if (i && j) guess = row[i - 1] + above[i] - above[i - 1];
      else if (i) guess = row[i - 1];
      else if (j) guess = above[0];
      else guess = first;
      row[i] = guess + miss;
      out[k] = base + row[i] * step;
    }
    [above, row] = [row, above];
  }
  return out;
}

/** Two 8-bit planes (sun visibility, sky openness), stored as left-to-right differences, to RG pairs. */
export function unpackLight(bytes, { lightWidth: w, lightHeight: h }) {
  const n = w * h;
  if (bytes.length !== n * 2) throw new Error('Light file is the wrong size');
  const out = new Uint8Array(n * 2);
  for (let plane = 0; plane < 2; plane++) {
    for (let j = 0, k = 0; j < h; j++) {
      let v = 0;
      for (let i = 0; i < w; i++, k++) out[k * 2 + plane] = v = (v + bytes[k + plane * n]) & 255;
    }
  }
  return out;
}

/** The sun's visibility at another time of day: one 8-bit plane per tier, stored as in unpackLight. */
export function unpackSuns(bytes, tiers) {
  if (bytes.length !== tiers.reduce((n, t) => n + t.lightWidth * t.lightHeight, 0)) throw new Error('Shadow file is the wrong size');
  let from = 0;
  return tiers.map(({ lightWidth: w, lightHeight: h }) => {
    const plane = new Uint8Array(w * h);
    for (let j = 0, k = 0; j < h; j++) for (let i = 0, v = 0; i < w; i++, k++) plane[k] = v = (v + bytes[from + k]) & 255;
    from += w * h;
    return plane;
  });
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Tier {
  constructor(info, heights, light) {
    Object.assign(this, info);
    this.heights = heights;
    this.light = light;
    this.maxX = this.x + (this.width - 1) * this.cell;
    this.maxZ = this.z + (this.height - 1) * this.cell;
  }

  /** Metres from (x, z) in to the nearest edge; negative outside. */
  inset(x, z) {
    return Math.min(x - this.x, this.maxX - x, z - this.z, this.maxZ - z);
  }

  heightAt(x, z) {
    const u = clamp((x - this.x) / this.cell, 0, this.width - 1.001);
    const v = clamp((z - this.z) / this.cell, 0, this.height - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fz = v - j;
    const k = j * this.width + i;
    const h = this.heights;
    return (
      (h[k] * (1 - fx) + h[k + 1] * fx) * (1 - fz) + (h[k + this.width] * (1 - fx) + h[k + this.width + 1] * fx) * fz
    );
  }
}

/** Finer tiers fade into coarser ones over this many metres at their edges. The shader does the same. */
export const FEATHER = { near: 80, mid: 400 };

const smooth = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

export class Terrain {
  constructor(meta, tiers) {
    this.meta = meta;
    [this.near, this.mid, this.far] = tiers;
    this.tiers = tiers;
  }

  heightAt(x, z) {
    const wNear = smooth(this.near.inset(x, z) / FEATHER.near);
    if (wNear === 1) return this.near.heightAt(x, z);
    const wMid = smooth(this.mid.inset(x, z) / FEATHER.mid);
    let y = wMid < 1 ? this.far.heightAt(x, z) : 0;
    if (wMid > 0) y += (this.mid.heightAt(x, z) - y) * wMid;
    if (wNear > 0) y += (this.near.heightAt(x, z) - y) * wNear;
    return y;
  }
}

export async function loadTerrain(base, onProgress) {
  const response = await fetch(`${base}terrain.json`);
  if (!response.ok) throw new Error('Could not load the terrain description');
  const meta = await response.json();
  let got = 0;
  const total = meta.tiers.reduce((sum, t) => sum + t.bytes, 0);
  const count = (n) => onProgress?.(Math.min(1, (got += n) / total));
  const tiers = await Promise.all(
    meta.tiers.map(async (info) => {
      const [h, l] = await Promise.all([
        gunzip(`${base}${info.name}.height.bin`, count),
        gunzip(`${base}${info.name}.light.bin`, count),
      ]);
      return new Tier(info, unpackHeights(h, info), unpackLight(l, info));
    }),
  );
  return new Terrain(meta, tiers);
}
