// The trees: where each one stands, the shadow it casts, and what it hides from view.
// Places, heights and widths come from the lidar (tools/build_trees.py). For shadows and sight lines
// every tree is a plain cone.
import { Cover, plantBelt } from './cover.js';
import { gunzip } from './terrain-data.js';

export const PLACE_STEP = 0.05; // metres; how finely each value is stored, as in tools/build_trees.py
export const TALL_STEP = 0.2;
export const WIDE_STEP = 0.05;
export const BLOCK = 64; // metres; trees are stored and drawn in square blocks of this size
export const SHADE_CELL = 0.5; // metres per shadow texel
export const SHADE_TOP = 60; // metres; the shadow height stored as 255
export const DEAD = 3; // the kinds are 0 fir, 1 pine, 2 spire, 3 dead
export const DEAD_SHADE = 0.3; // a dead tree's shadow is this share of its crown's width
const ROOM = 0.8; // metres kept clear between the camera and a branch
const SIGHT_CELL = 1;
const CLOSED = 30; // percent on the cover map; beyond the lidar, forest this thick blocks the view
const TYPICAL = 11; // metres; the middle height of the lidar's taller trees, near enough

/** Columns of x, z (16 bits each), height and crown radius (8 bits each), measured from the near tier's corner. */
export function unpackTrees(bytes, near) {
  const n = bytes.length / 6;
  if (!Number.isInteger(n)) throw new Error('Tree file is the wrong size');
  const trees = { count: n, x: new Float32Array(n), z: new Float32Array(n), y: new Float32Array(n), tall: new Float32Array(n), wide: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    trees.x[i] = near.x + (bytes[i] | (bytes[i + n] << 8)) * PLACE_STEP;
    trees.z[i] = near.z + (bytes[i + 2 * n] | (bytes[i + 3 * n] << 8)) * PLACE_STEP;
    trees.tall[i] = bytes[i + 4 * n] * TALL_STEP;
    trees.wide[i] = bytes[i + 5 * n] * WIDE_STEP;
  }
  return trees;
}

/**
 * How high above a tree's foot its shade reaches, at a spot `across` metres to the side of it and `behind`
 * metres from it, away from the sun. `climb` is the tangent of the sun's height. Below 0 is full sun.
 * Mirrored in the shader in trees.js.
 */
export function shadeTop(across, behind, tall, wide, climb) {
  const steep = tall / wide;
  const lean = Math.min(0.99, climb / steep);
  const level = Math.sqrt(1 - lean * lean);
  const side = Math.abs(across);
  // Behind the tree the sun grazes the cone's flank; under the crown or in front, the cone itself is the limit.
  return behind * level >= lean * side ? tall - steep * level * side - behind * climb : tall - steep * Math.hypot(across, behind);
}

/** Invented, but led by the measured shape: broad crowns are mostly pines, slim ones mostly spires. */
export function kindOf(tall, wide, chance) {
  if (chance < 0.05) return DEAD;
  const c = (chance - 0.05) / 0.95;
  const broad = Math.min(1, Math.max(0, (wide / tall - 0.12) / 0.22));
  if (c < broad * 0.7) return 1;
  return broad < 0.4 && c > 0.6 ? 2 : 0;
}

const kinds = ({ count, tall, wide }) => Uint8Array.from({ length: count }, (_, i) => kindOf(tall[i], wide[i], (i * 0.7548777) % 1));

const asBoxes = (b) => Array.from({ length: b.count }, (_, k) => ({ x: b.x[k], z: b.z[k], long: b.long[k], wide: b.wide[k], angle: b.angle[k] }));

const roadBoxes = (roads) => roads.flatMap(({ width, line }) => line.slice(1).map(([x, z], k) => {
  const [ax, az] = line[k];
  return { x: (x + ax) / 2, z: (z + az) / 2, long: Math.hypot(x - ax, z - az) + width, wide: width, angle: Math.atan2(z - az, x - ax) };
}));

/** 1 for each tree standing in a box, or within a metre of its sides. */
function insideBoxes(trees, boxes) {
  const inside = new Uint8Array(trees.count);
  if (!boxes.length || !trees.count) return inside;
  const size = 100;
  const key = (i, j) => i * 100003 + j;
  const cells = new Map();
  for (const b of boxes) {
    const reach = Math.hypot(b.long, b.wide) / 2 + 1;
    const shape = { ...b, c: Math.cos(b.angle), s: Math.sin(b.angle) };
    for (let i = Math.floor((b.x - reach) / size); i <= (b.x + reach) / size; i++)
      for (let j = Math.floor((b.z - reach) / size); j <= (b.z + reach) / size; j++) {
        if (!cells.has(key(i, j))) cells.set(key(i, j), []);
        cells.get(key(i, j)).push(shape);
      }
  }
  for (let t = 0; t < trees.count; t++)
    for (const { x, z, long, wide, c, s } of cells.get(key(Math.floor(trees.x[t] / size), Math.floor(trees.z[t] / size))) ?? []) {
      const [dx, dz] = [trees.x[t] - x, trees.z[t] - z];
      if (Math.abs(dx * c + dz * s) < long / 2 + 1 && Math.abs(dz * c - dx * s) < wide / 2 + 1) inside[t] = 1;
    }
  return inside;
}

/** Trees are listed block by block, so each block is one run of the list. */
function findBlocks({ count, x, y, z, tall }, near) {
  const blocks = [];
  let current;
  for (let i = 0; i < count; i++) {
    const bx = Math.floor((x[i] - near.x) / BLOCK);
    const bz = Math.floor((z[i] - near.z) / BLOCK);
    if (!current || current.bx !== bx || current.bz !== bz)
      blocks.push((current = { bx, bz, start: i, end: i, x: near.x + bx * BLOCK, z: near.z + bz * BLOCK, low: Infinity, high: -Infinity }));
    current.end = i + 1;
    current.low = Math.min(current.low, y[i]);
    current.high = Math.max(current.high, y[i] + tall[i]);
  }
  return blocks;
}

export class Forest {
  /** trees: from the lidar. cover, optional: the tree-cover map, used beyond them, clear of the lifts. town, optional: no tree stands in a building, and none is planted on a road. */
  constructor(trees, terrain, cover, lifts, town) {
    Object.assign(this, trees);
    this.near = terrain.near;
    this.cover = cover;
    this.sun = terrain.meta.sun;
    this.hidden = new Uint8Array(this.count);
    this.kind = kinds(this);
    for (let i = 0; i < this.count; i++) this.y[i] = terrain.heightAt(this.x[i], this.z[i]);
    this.blocks = findBlocks(this, this.near);
    this.belt = cover ? plantBelt(trees, cover, this.near, lifts) : { count: 0 };
    this.belt.kind = kinds(this.belt);
    this.belt.hidden = new Uint8Array(this.belt.count);
    if (cover) {
      this.belt.y = Float32Array.from(this.belt.x, (x, i) => terrain.heightAt(x, this.belt.z[i]));
      this.beltBlocks = findBlocks(this.belt, this.near);
    } else this.beltBlocks = [];
    const buildings = town ? asBoxes(town.buildings) : [];
    this.built = insideBoxes(this, buildings);
    this.belt.built = insideBoxes(this.belt, town ? [...buildings, ...roadBoxes(town.roads)] : []);
    this.shadeWidth = Math.ceil((this.near.width - 1) / SHADE_CELL);
    this.shadeHeight = Math.ceil((this.near.height - 1) / SHADE_CELL);
    this.sightWidth = Math.ceil(this.near.width / SIGHT_CELL);
    this.sightHeight = Math.ceil(this.near.height / SIGHT_CELL);
  }

  /** Leave out the trees a path runs through. Returns how many. */
  clear(line) {
    const cells = new Map();
    const size = 8;
    const key = (x, z) => Math.floor(x / size) * 100003 + Math.floor(z / size);
    for (const p of line) {
      const k = key(...p);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(p);
    }
    let gone = 0;
    for (const t of [this, this.belt]) {
      t.hidden.set(t.built);
      for (let i = 0; i < t.count; i++) {
        if (t.built[i]) continue;
        const room = t.wide[i] + ROOM;
        search: for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            for (const [x, z] of cells.get(key(t.x[i] + a * size, t.z[i] + b * size)) ?? [])
              if ((x - t.x[i]) ** 2 + (z - t.z[i]) ** 2 < room * room) {
                t.hidden[i] = 1;
                gone++;
                break search;
              }
      }
    }
    return gone;
  }

  /** A coarse map of the highest branch above the ground, for sight lines. */
  mapSight() {
    const { near, sightWidth: w, sightHeight: h } = this;
    this.sight = new Uint8Array(w * h);
    for (let t = 0; t < this.count; t++) {
      if (this.hidden[t]) continue;
      const tx = (this.x[t] - near.x) / SIGHT_CELL;
      const tz = (this.z[t] - near.z) / SIGHT_CELL;
      const r = Math.max(0.5, this.wide[t] / SIGHT_CELL);
      for (let j = Math.max(0, Math.round(tz - r)); j < Math.min(h, Math.round(tz + r)); j++)
        for (let i = Math.max(0, Math.round(tx - r)); i < Math.min(w, Math.round(tx + r)); i++) {
          const away = Math.hypot(i + 0.5 - tx, j + 0.5 - tz) / r;
          const top = this.tall[t] * (1 - away);
          if (top > 0) this.sight[j * w + i] = Math.max(this.sight[j * w + i], Math.min(255, top * 4));
        }
    }
  }

  /** Height of the branches above the ground at a point; 0 in the open. */
  topAt(x, z) {
    const i = Math.floor((x - this.near.x) / SIGHT_CELL);
    const j = Math.floor((z - this.near.z) / SIGHT_CELL);
    if (i >= 0 && j >= 0 && i < this.sightWidth && j < this.sightHeight) return this.sight[j * this.sightWidth + i] / 4;
    return this.cover && this.cover.at(x, z) >= CLOSED ? TYPICAL : 0;
  }
}

/** Both tree files, still packed: they can arrive before the terrain they are measured from. */
export const loadGrowth = (base) => Promise.all([gunzip(`${base}trees.bin`), gunzip(`${base}cover.bin`)]);

export function growForest([trees, cover], terrain, lifts, town) {
  return new Forest(unpackTrees(trees, terrain.near), terrain, new Cover(cover, terrain.far), lifts, town);
}
