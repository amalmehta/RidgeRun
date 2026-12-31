// What stands in a lamp's light at night. For every way a lamp shines, how far its light gets before a tree or a wall stops it.
// Trees and walls stand upright, so that is quick to work out here, picture by picture, without drawing the mountain again from each lamp.
import { BLOCK, DEAD } from './forest.js';

export const ACROSS = 512; // directions round a lamp, or across a beam
export const STEEPS = 24; // and from low to high
export const [LOWEST, HIGHEST] = [-1, 1.7]; // how steeply up the first and the last of those point: metres up for each metre along
export const FARTHEST = 70; // metres; no lamp lights anything beyond
export const SPREAD = 2.2; // radians across a beam that are looked at
const THICK = 0.55; // share of a crown's width that is too dense for light to get through
const BARE = { 0: 0.06, 1: 0.35, 2: 0.04 }; // share of the height with only a trunk, by kind of tree
const AT_HAND = 1.2; // metres; the branches of a tree this close part round a skier

/** How far a tree reaches to the side at a height over its foot, as far as light goes. */
export function stops(tall, wide, kind, high) {
  if (high < -0.5 || high > tall) return 0;
  const trunk = (0.12 + tall * 0.008) * (1 - Math.max(0, high) / tall);
  if (kind === DEAD || high < tall * BARE[kind]) return trunk;
  return Math.max(trunk, wide * THICK * (1 - high / tall));
}

export class Blocked {
  /** forest: with its belt. lodges: from findLodges(). */
  constructor(forest, lodges) {
    this.woods = [[forest, forest.blocks], [forest.belt, forest.beltBlocks]].filter(([, blocks]) => blocks?.length);
    this.walls = lodges.map((l) => ({ ...l, c: Math.cos(l.angle), s: Math.sin(l.angle), size: Math.hypot(l.long, l.wide) / 2 }));
  }

  /**
   * Fill `out` from `start`: ACROSS numbers for each of STEEPS, 0 to 255 for 0 to FARTHEST metres along the ground.
   * lamp: {x, y, z, way, optional: [east, up, south] for a beam}.
   */
  cast(out, start, { x, y, z, way }) {
    out.fill(255, start, start + ACROSS * STEEPS);
    const middle = way ? Math.atan2(way[0], -way[2]) : 0;
    const spread = way ? SPREAD : 2 * Math.PI;
    const steep = (row) => LOWEST + ((row + 0.5) / STEEPS) * (HIGHEST - LOWEST);
    const put = (row, across, far) => {
      const k = start + row * ACROSS + across;
      const v = Math.min(255, (far / FARTHEST) * 255);
      if (v < out[k]) out[k] = v;
    };
    for (const [w, blocks] of this.woods)
      for (const b of blocks) {
        if (b.x - x > FARTHEST || x - b.x - BLOCK > FARTHEST || b.z - z > FARTHEST || z - b.z - BLOCK > FARTHEST) continue;
        for (let i = b.start; i < b.end; i++) {
          if (w.hidden[i] || w.built?.[i]) continue;
          const [dx, dz] = [w.x[i] - x, w.z[i] - z];
          const far = Math.hypot(dx, dz);
          if (far > FARTHEST || far < AT_HAND) continue;
          let turn = Math.atan2(dx, -dz) - middle;
          turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
          if (way && Math.abs(turn) > spread / 2 + 0.6) continue;
          const at = (turn / spread + 0.5) * ACROSS;
          for (let row = 0; row < STEEPS; row++) {
            const reach = stops(w.tall[i], w.wide[i], w.kind[i], y + steep(row) * far - w.y[i]);
            if (!reach || reach > far * 0.9) continue;
            const half = (Math.asin(reach / far) / spread) * ACROSS;
            for (let k = Math.round(at - half); k < Math.max(at + half, Math.round(at - half) + 1); k++) {
              if (!way) put(row, (k + ACROSS) % ACROSS, far);
              else if (k >= 0 && k < ACROSS) put(row, k, far);
            }
          }
        }
      }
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
