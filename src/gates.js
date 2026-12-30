// A slalom course down whatever path is chosen, and the clock for it. The course is invented: where each gate stands
// comes from the shape of the path and the room between the trees.
import * as THREE from 'three/webgpu';
import { attribute, mix, normalLocal, positionGeometry, select, uniform, varying, vec3 } from 'three/tsl';
import { Shape, painted } from './painted.js';

export const WIDE = 6.5; // metres between the poles of a gate
const APART = [30, 46]; // metres between gates along the path, on the steepest and gentlest snow
const ASIDE = [5.5, 4, 2.5, 1, 0]; // metres off the path a gate may stand, best first
const START = 26; // metres down the path to the starting line
const STOP = 22; // metres from the end of the path to the finish
const SLIDE = 60; // metres the start may move down, or the finish up, to find room
const FEWEST = 3; // gates; with less than this there is no course worth timing
export const PENALTY = 3; // seconds for each gate missed
const NEAR = 40; // metres to the side of a gate within which going past it counts as missing it
const MOST = 90;
const TALL = 1.75;
const RED = [0.5, 0.03, 0.03];
const BLUE = [0.02, 0.1, 0.42];

/**
 * Gates down a line of points `step` metres apart, first the start, last the finish: {x, z, dx, dz (the way
 * through), half (half its width), side}. open(x, z): free of anything solid. vary: another course down the same
 * line: the side its first gate is on, how much further apart they are, and metres further down that it starts.
 */
export function setCourse(line, step, heightAt, open, { side: first = 1, apart = 1, down = 0 } = {}) {
  const long = (line.length - 1) * step;
  if (long < START + STOP + 60) return [];
  const at = (s, aside) => {
    const k = Math.min(line.length - 1, Math.max(0, Math.round(s / step)));
    const r = Math.max(1, Math.round(6 / step));
    const [a, b] = [line[Math.max(0, k - r)], line[Math.min(line.length - 1, k + r)]];
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [dx, dz] = [(b[0] - a[0]) / far, (b[1] - a[1]) / far];
    return { s, x: line[k][0] - dz * aside, z: line[k][1] + dx * aside, dx, dz };
  };
  const clear = ({ x, z, dx, dz }, half) => {
    // Close enough together that no trunk slips between two spots.
    const wide = half + 0.4;
    const n = Math.ceil(wide / 0.4);
    for (let i = -n; i <= n; i++) {
      const across = (i * wide) / n;
      for (let along = -9; along <= 9; along++) if (!open(x - dz * across + dx * along, z + dx * across + dz * along)) return false;
    }
    return true;
  };
  /** The start or finish: as near `from` as there is room, narrower if need be. The path itself is always open. */
  const endAt = (from, way, half) => {
    for (const h of [half, 3, 2]) for (let off = 0; off <= SLIDE; off += 4) if (clear(at(from + off * way, 0), h)) return { ...at(from + off * way, 0), half: h, side: 0 };
    return null;
  };
  const [start, finish] = [endAt(START + down, 1, 4), endAt(long - STOP, -1, 5)];
  if (!start || !finish) return [];
  const gates = [start];
  let side = first;
  for (let s = start.s; gates.length < MOST; ) {
    const [here, next] = [at(s, 0), at(Math.min(long, s + 40), 0)];
    const steep = Math.max(0, heightAt(here.x, here.z) - heightAt(next.x, next.z)) / 40;
    s += (APART[1] + (APART[0] - APART[1]) * Math.min(1, steep / 0.4)) * apart;
    if (s > finish.s - 24) break;
    const aside = ASIDE.find((a) => clear(at(s, a * side), WIDE / 2));
    if (aside === undefined) continue; // no room here; the next one keeps the same side
    gates.push({ ...at(s, aside * side), half: WIDE / 2, side });
    side = -side;
  }
  gates.push(finish);
  return gates.length - 2 < FEWEST ? [] : gates;
}

/** One go at a course. The clock runs from the starting line to the finish. */
export class Race {
  constructor(gates) {
    // splits: the clock at each gate, penalties and all.
    Object.assign(this, { gates, next: 0, time: 0, missed: 0, state: 'ready', brushed: -1, splits: [] });
  }

  /** With the penalties. */
  get total() {
    return this.time + this.missed * PENALTY;
  }

  /**
   * The skier went from (x0, z0) to (x, z) in dt seconds. Returns 'started', 'passed', 'missed', 'finished' or null.
   * Going past beside a gate misses it, and so does going through a later one first.
   */
  step(dt, x0, z0, x, z) {
    this.brushed = -1;
    if (this.state === 'finished') return null;
    if (this.state === 'racing') this.time += dt;
    let says = null;
    const last = this.gates.length - 1;
    for (let k = this.next; k <= last; k++) {
      const g = this.gates[k];
      const [before, after] = [(x0 - g.x) * g.dx + (z0 - g.z) * g.dz, (x - g.x) * g.dx + (z - g.z) * g.dz];
      if (before >= 0 || after < 0) continue; // its line wasn't crossed
      const f = before / (before - after); // where between the two places it was
      const across = (z0 + (z - z0) * f - g.z) * g.dx - (x0 + (x - x0) * f - g.x) * g.dz;
      const inside = Math.abs(across) <= g.half;
      const counts = inside || (Math.abs(across) < NEAR && (k === this.next || k === last));
      if (!counts || (k > 0 && this.state === 'ready')) continue;
      if (k > 0 && k < last && Math.abs(Math.abs(across) - g.half) < 0.45) this.brushed = k * 2 + (across > 0 ? 1 : 0);
      this.missed += k - this.next + (inside || k === 0 ? 0 : 1);
      const then = k ? this.total - dt * (1 - f) : 0;
      while (this.splits.length <= k) this.splits.push(then);
      says = k === 0 ? 'started' : k > this.next || !inside ? 'missed' : 'passed';
      this.next = k + 1;
      if (k === 0) {
        this.state = 'racing';
        this.time = dt * (1 - f);
      }
      if (k === last) {
        this.time -= dt * (1 - f);
        this.state = says = 'finished';
      }
    }
    return says;
  }
}

/** 83.46 seconds as 1:23.4: cut off, not rounded, as on any stopwatch. */
export const clock = (seconds) => {
  const tenths = Math.floor(seconds * 10 + 1e-6);
  return `${Math.floor(tenths / 600)}:${String(Math.floor((tenths % 600) / 10)).padStart(2, '0')}.${tenths % 10}`;
};

export class Gates {
  constructor(heightAt) {
    this.heightAt = heightAt;
    this.lean = new Float32Array(MOST * 2 + 4); // how far each pole is bent over, 0 to 1
  }

  build(light) {
    const group = new THREE.Group();
    const [white, tinted] = [[0.75, 0.75, 0.76], [1, 1, 1, 1]];
    // A pole with half a flag on its inner side, +x.
    const pole = new Shape();
    pole.bar([0, -0.3, 0], [0, TALL, 0], 0.02, tinted, 6).box([0.36, 1.2, 0], [0.7, 0.55, 0.015], tinted).box([0.36, 1.2, 0], [0.72, 0.1, 0.02], white);
    const g = pole.geometry();
    const put = (label) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array((MOST * 2 + 4) * 4), 4);
      g.setAttribute(label, a);
      return a;
    };
    this.place = put('place'); // x, y, z, and the way +x points
    this.look = put('look'); // 0 red, 1 blue; bend; which way through
    const [at, look] = [attribute('place', 'vec4'), attribute('look', 'vec4')];
    const turned = (v) => vec3(v.x.mul(at.w.cos()).sub(v.z.mul(at.w.sin())), v.y, v.x.mul(at.w.sin()).add(v.z.mul(at.w.cos())));
    const bent = (v) => {
      const a = look.y.mul(look.z);
      return vec3(v.x, v.y.mul(a.cos()).sub(v.z.mul(a.sin())), v.y.mul(a.sin()).add(v.z.mul(a.cos())));
    };
    const paint = varying(attribute('paint', 'vec4'), 'vGatePaint');
    const colour = mix(paint.rgb, varying(select(look.x.lessThan(0.5), vec3(...RED), vec3(...BLUE)), 'vGateColour'), paint.w);
    this.poles = new THREE.Mesh(g, painted('Gate', { place: turned(bent(positionGeometry)).add(at.xyz), facing: turned(bent(normalLocal)), colour, settles: 0 }, light));

    // The start and the finish: a banner between two posts, blue at the top and chequered at the bottom.
    const HALF = 4;
    const arch = (chequered) => {
      const half = HALF;
      const s = new Shape();
      for (const x of [-half, half]) s.bar([x, -0.5, 0], [x, 3.5, 0], 0.07, [0.2, 0.2, 0.22], 8);
      const cells = Math.round((half * 2) / 0.4);
      const size = (half * 2) / cells;
      for (let i = 0; i < cells; i++) for (let j = 0; j < 2; j++) {
        const dark = (i + j) % 2;
        s.box([-half + (i + 0.5) * size, 2.9 + j * 0.4, 0], [size, 0.4, 0.03], chequered ? (dark ? [0.02, 0.02, 0.025] : white) : j ? BLUE : white);
      }
      return s;
    };
    this.arches = [false, true].map((chequered, k) => {
      const shape = arch(chequered).geometry(THREE.BufferGeometry);
      const stands = uniform(new THREE.Vector4());
      const wide = uniform(1); // stretches it to the gate's own width
      const spin = (v) => vec3(v.x.mul(stands.w.cos()).sub(v.z.mul(stands.w.sin())), v.y, v.x.mul(stands.w.sin()).add(v.z.mul(stands.w.cos())));
      const mesh = new THREE.Mesh(shape, painted(`Arch${k}`, { place: spin(positionGeometry.mul(vec3(wide, 1, 1))).add(stands.xyz), facing: spin(normalLocal), colour: varying(attribute('paint', 'vec4'), `vArch${k}Paint`).rgb, settles: 0 }, light));
      Object.assign(mesh, { stands, wide, half: HALF });
      return mesh;
    });
    group.add(this.poles, ...this.arches);
    for (const mesh of group.children) mesh.frustumCulled = false;
    this.group = group;
    return group;
  }

  /** Stand the poles in the snow. An empty course takes them all away. */
  show(gates) {
    this.gates = gates;
    this.lean.fill(0);
    this.poles.geometry.instanceCount = 0;
    this.group.visible = gates.length > 1;
    if (!this.group.visible) return;
    const between = gates.slice(1, -1);
    between.forEach((g, i) => [-1, 1].forEach((way, k) => {
      const [x, z] = [g.x - g.dz * g.half * way, g.z + g.dx * g.half * way];
      this.place.array.set([x, this.heightAt(x, z), z, Math.atan2(-g.dx * way, g.dz * way)], (i * 2 + k) * 4);
      this.look.array.set([i % 2, 0, way, 0], (i * 2 + k) * 4);
    }));
    this.poles.geometry.instanceCount = between.length * 2;
    this.place.needsUpdate = this.look.needsUpdate = true;
    [gates[0], gates.at(-1)].forEach((g, k) => {
      this.arches[k].stands.value.set(g.x, this.heightAt(g.x, g.z), g.z, Math.atan2(g.dx, -g.dz));
      this.arches[k].wide.value = g.half / this.arches[k].half;
    });
  }

  /** brushed: from Race, a pole that has just been hit, or -1. Counted from the start, which has none. */
  step(dt, brushed = -1) {
    if (!this.group.visible) return;
    if (brushed >= 2 && brushed < this.gates.length * 2 - 2) this.lean[brushed - 2] = 1;
    let moved = false;
    this.lean.forEach((v, i) => {
      if (!v) return;
      this.lean[i] = v < 0.01 ? 0 : v * Math.exp(-dt * 2.6);
      this.look.array[i * 4 + 1] = this.lean[i] * 1.25 * Math.cos((1 - v) * 9);
      moved = true;
    });
    if (moved) this.look.needsUpdate = true;
  }
}
