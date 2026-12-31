// What stands in a lamp's light at night. For every way a lamp shines, how far its light gets before a tree or a wall stops it.
// Trees and walls stand upright, so that is quick to work out here, picture by picture, without drawing the mountain again from each lamp.
import { BLOCK, DEAD } from './forest.js';

export const ACROSS = 512; // directions round a lamp, or across a beam
export const STEEPS = 24; // and from low to high
export const [LOWEST, HIGHEST] = [-1, 1.7]; // how steeply up the first and the last of those point: metres up for each metre along
export const FARTHEST = 70; // metres; no lamp lights anything beyond
export const SPREAD = 2.2; // radians across a beam that are looked at
const THICK = 0.85; // share of a crown's width that gets in the way of light
const DENSE = 2.6; // how quickly light fades going through one: this much, as a power of e, through the middle
const FLECKS = 0.9; // how unevenly, as it finds gaps between the branches
const BEHIND = 9; // metres behind the first branches from which more of them are kept apart, so that far trees don't darken the snow in front of them
const BARE = { 0: 0.06, 1: 0.35, 2: 0.04 }; // share of the height with only a trunk, by kind of tree
const AT_HAND = 1.2; // metres; the branches of a tree this close part round a skier

/** How far a tree reaches to the side at a height over its foot: [its trunk, which stops light, and its branches, which let some by]. */
export function stops(tall, wide, kind, high) {
  if (high < -0.5 || high > tall) return [0, 0];
  const trunk = (0.12 + tall * 0.008) * (1 - Math.max(0, high) / tall);
  return [trunk, kind === DEAD || high < tall * BARE[kind] ? 0 : wide * THICK * (1 - high / tall)];
}

/** The share of light that gets through a crown, `off` its middle by a share of its reach. luck: 0 to 1, for the gaps. */
export const sifts = (off, luck) => Math.exp(-DENSE * Math.sqrt(Math.max(0, 1 - off * off)) * (1 + FLECKS * (luck * 2 - 1)));

const GAPS = Float32Array.from({ length: 4096 }, (_, i) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
});

export class Blocked {
  /** forest: with its belt. lodges: from findLodges(). */
  constructor(forest, lodges) {
    this.woods = [[forest, forest.blocks], [forest.belt, forest.beltBlocks]].filter(([, blocks]) => blocks?.length);
    this.walls = lodges.map((l) => ({ ...l, c: Math.cos(l.angle), s: Math.sin(l.angle), size: Math.hypot(l.long, l.wide) / 2 }));
  }

  /** The trees whose shadows a lamp could throw, nearest first: [far, turn, woods, number]. */
  near({ x, z }, middle, half) {
    const found = [];
    for (const [w, blocks] of this.woods)
      for (const b of blocks) {
        if (b.x - x > FARTHEST || x - b.x - BLOCK > FARTHEST || b.z - z > FARTHEST || z - b.z - BLOCK > FARTHEST) continue;
        for (let i = b.start; i < b.end; i++) {
          const [dx, dz] = [w.x[i] - x, w.z[i] - z];
          const square = dx * dx + dz * dz;
          if (square > FARTHEST * FARTHEST || square < AT_HAND * AT_HAND || w.hidden[i] || w.built?.[i]) continue;
          let turn = Math.atan2(dx, -dz) - middle;
          turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
          if (Math.abs(turn) < half) found.push([Math.sqrt(square), turn, w, i]);
        }
      }
    return found.sort((a, b) => a[0] - b[0]);
  }

  /**
   * Fill `out` from `start`: four numbers, 0 to 255, for each of ACROSS ways by STEEPS. How far off the first branches
   * are; how much light is left behind them; how far off something solid is; and how far off the next branches are, a
   * good way behind the first. For the distances 255 is FARTHEST metres along the ground.
   * lamp: {x, y, z, way, optional: [east, up, south] for a beam}.
   */
  cast(out, start, { x, y, z, way }) {
    out.fill(255, start, start + ACROSS * STEEPS * 4);
    const middle = way ? Math.atan2(way[0], -way[2]) : 0;
    const spread = way ? SPREAD : 2 * Math.PI;
    const steep = (row) => LOWEST + ((row + 0.5) / STEEPS) * (HIGHEST - LOWEST);
    const rowAt = (slope) => ((slope - LOWEST) / (HIGHEST - LOWEST)) * STEEPS - 0.5;
    const share = 255 / FARTHEST;
    for (const [far, turn, w, i] of this.near({ x, z }, middle, way ? spread / 2 + 0.6 : 4)) {
      const at = (turn / spread + 0.5) * ACROSS;
      const [tall, wide, kind, foot] = [w.tall[i], w.wide[i], w.kind[i], w.y[i]];
      const last = Math.min(STEEPS - 1, Math.floor(rowAt((foot + tall - y) / far)));
      for (let row = Math.max(0, Math.ceil(rowAt((foot - 0.5 - y) / far))); row <= last; row++) {
        const [trunk, crown] = stops(tall, wide, kind, y + steep(row) * far - foot);
        const line = start + row * ACROSS * 4;
        // The branches first, as the front of them is nearer.
        for (const reach of [crown, trunk]) {
          if (!reach || reach > far * 0.9) continue;
          const half = (Math.asin(reach / far) / spread) * ACROSS;
          const from = Math.round(at - half);
          const front = reach === trunk ? far * share : Math.max(0, far - reach * 0.5) * share;
          for (let k = from; k < Math.max(at + half, from + 1); k++) {
            const across = way ? k : (k + ACROSS) % ACROSS;
            if (across < 0 || across >= ACROSS) continue;
            const o = line + across * 4;
            if (front >= out[o + 2]) continue; // behind something solid
            if (reach === trunk) out[o + 2] = front;
            else if (front - out[o] > BEHIND * share) out[o + 3] = Math.min(out[o + 3], front);
            else {
              // The gaps are about 20 cm wide, and stay with the tree as the lamp goes by.
              const lets = sifts((k + 0.5 - at) / half, GAPS[(i * 37 + Math.round(((k - at) / half) * reach * 5) * 13 + row * 101) & 4095]);
              out[o] = Math.min(out[o], front);
              out[o + 1] *= lets;
            }
          }
        }
      }
    }
    const put = (row, across, far) => {
      const k = start + (row * ACROSS + across) * 4 + 2;
      if (far * share < out[k]) out[k] = far * share;
    };
    for (const l of this.walls) {
      const [dx, dz] = [x - l.x, z - l.z];
      if (Math.hypot(dx, dz) > FARTHEST + l.size) continue;
      const [u, v] = [dx * l.c + dz * l.s, dz * l.c - dx * l.s]; // the lamp, in the lodge's own axes
      for (let k = 0; k < ACROSS; k++) {
        const turn = middle + ((k + 0.5) / ACROSS - 0.5) * spread;
        const [ex, ez] = [Math.sin(turn), -Math.cos(turn)];
        const [eu, ev] = [ex * l.c + ez * l.s || 1e-6, ez * l.c - ex * l.s || 1e-6];
        const [a, b] = [(-Math.sign(eu) * l.long) / 2 - u, (-Math.sign(ev) * l.wide) / 2 - v];
        const from = Math.max(a / eu, b / ev);
        const to = Math.min((a + Math.sign(eu) * l.long) / eu, (b + Math.sign(ev) * l.wide) / ev);
        if (from <= 0.05 || from >= to || from > FARTHEST) continue;
        for (let row = 0; row < STEEPS; row++) {
          const high = y + steep(row) * from - l.y;
          if (high < (l.eave + l.ridge) / 2 && high > -l.deep) put(row, k, from);
        }
      }
    }
  }
}
