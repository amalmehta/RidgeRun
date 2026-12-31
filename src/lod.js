// Chooses which squares of ground to draw, and how finely.
// The method is Filip Strugar's CDLOD (2009): split the world into a quadtree, use small squares
// near the camera and large ones far away, and let each square's vertices slide onto the coarser
// grid as it nears the distance where the next size takes over, so there are no cracks or pops.

export const GRID = 64; // cells along one side of every square, whatever its size
export const LEAF = 64; // metres along the smallest square, so its cells are 1 m, like the lidar
export const FEWER = 32; // both of those on a phone: the same 1 m cells, but giving way to larger ones at half the distance
const REACH = 3; // a square of side s is used out to REACH * s from the camera
export const MORPH_START = 0.75; // fraction of that reach where the slide begins

export const reachOf = (size) => size * REACH;

// A square is split when any part of it is within reach, so its far corners can lie beyond their own
// reach and into the zone where the next size up is already sliding. Vertices there slide twice:
// onto the grid of the size above (complete by then), and along with that grid onto the one above it.
/** 0 = the square's own fine grid, 1 = fully on the next coarser grid. Mirrored in the shader. */
export function morphAt(distance, size) {
  const end = reachOf(size);
  return Math.min(1, Math.max(0, (distance - end * MORPH_START) / (end * (1 - MORPH_START))));
}

/**
 * Where vertex k ends up along one axis. `distanceAt(k)` is the camera's distance from grid position k.
 * The second slide measures from where the first one landed, as the neighbouring square will.
 */
export function slide(k, distanceAt, size) {
  const once = k - (k % 2) * morphAt(distanceAt(k), size);
  if (distanceAt(k) < reachOf(size)) return once;
  const coarse = Math.round(once) / 2;
  return (coarse - (coarse % 2) * morphAt(distanceAt(once), size * 2)) * 2;
}

function distanceToSquare(px, pz, x, z, size) {
  return Math.hypot(Math.max(x - px, 0, px - x - size), Math.max(z - pz, 0, pz - z - size));
}

export class Quadtree {
  /** bounds: {minX, maxX, minZ, maxZ}; heightAt(x, z) is used only to know what is off screen. leaf: metres along the smallest square. */
  constructor(bounds, heightAt, leaf = LEAF) {
    this.bounds = bounds;
    this.leaf = leaf;
    this.heightAt = heightAt;
    this.ranges = new Map();
    let size = leaf;
    while (size < bounds.maxX - bounds.minX || size < bounds.maxZ - bounds.minZ) size *= 2;
    this.root = { x: bounds.minX, z: bounds.minZ, size };
  }

  /** Lowest and highest ground in a square, from 9 x 9 samples plus a margin for what they miss. */
  range(x, z, size) {
    const key = `${x},${z},${size}`;
    let r = this.ranges.get(key);
    if (!r) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let j = 0; j <= 8; j++)
        for (let i = 0; i <= 8; i++) {
          const y = this.heightAt(x + (i * size) / 8, z + (j * size) / 8);
          if (y < lo) lo = y;
          if (y > hi) hi = y;
        }
      const margin = Math.min(size / 8, 600);
      if (this.ranges.size > 20000) this.ranges.clear();
      this.ranges.set(key, (r = [lo - margin, hi + margin]));
    }
    return r;
  }

  /**
   * Fill `out` with [x, z, size, reach] for every square to draw; returns how many.
   * `visible(x, z, size, lo, hi)` may reject squares outside the camera's view.
   */
  select(px, pz, out, visible = () => true) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const capacity = out.length / 4;
    let n = 0;
    const visit = (x, z, size) => {
      if (x >= maxX || z >= maxZ || x + size <= minX || z + size <= minZ) return;
      const [lo, hi] = this.range(x, z, size);
      if (!visible(x, z, size, lo, hi)) return;
      const half = size / 2;
      if (size > this.leaf && distanceToSquare(px, pz, x, z, size) < reachOf(half)) {
        visit(x, z, half);
        visit(x + half, z, half);
        visit(x, z + half, half);
        visit(x + half, z + half, half);
      } else if (n < capacity) {
        out.set([x, z, size, reachOf(size)], n++ * 4);
      }
    };
    visit(this.root.x, this.root.z, this.root.size);
    return n;
  }
}
