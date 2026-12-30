// People standing about, and the things round them: decks, tables, ski racks and signs at the lodges, and lift lines.
// Where the lodges and lifts are is mapped. Everything here is invented.
import * as THREE from 'three/webgpu';
import { attribute, normalLocal, positionGeometry, smoothstep, uniform, varying, vec3 } from 'three/tsl';
import { GAUGE, sightOf } from './lifts.js';
import { Shape, painted } from './painted.js';
import { wrap } from './path.js';
import { clothes, downArm, figure, folds } from './people.js';

const DEEP = 5; // metres a deck reaches out from the door
const [TREAD, RISE] = [0.28, 0.2]; // metres along and down for each step
const BOARDS = [0.24, 0.16, 0.1];
const POST = [0.16, 0.1, 0.065];
const BLUE = [0.015, 0.1, 0.42]; // of the mountain's trail signs
const WHITE = [0.8, 0.81, 0.82];
const SKIS = [[0.45, 0.06, 0.04], [0.04, 0.2, 0.42], [0.5, 0.36, 0.05], [0.7, 0.7, 0.68], [0.04, 0.05, 0.06], [0.06, 0.3, 0.2]];
const SHADED = 300; // metres within which people cast shadows
const LOOK_AGAIN = 10; // metres to move before working out who is in sight anew
const STROLL = { pace: [0.95, 1.3], rest: [2, 9], stride: 0.74 }; // metres per second; seconds standing at each end; metres a step
const LINE = { rows: 5, start: 11.5, apart: 1.9, beside: 0.78 }; // metres: a lift line, from the end of the station back

/** A repeatable stream of numbers from 0 to 1. */
const stream = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A deck outside each lodge's door, where the ground leaves room. trees: a few in the way, found or planted, are marked `built`, so they are left out; more than that, and there is no deck. */
export function layDecks(lodges, heightAt, trees) {
  const decks = [];
  lodges.forEach((lodge, number) => {
    const [c, s] = [Math.cos(lodge.angle), Math.sin(lodge.angle)];
    const wide = Math.min(lodge.wide + 1, 10);
    const middle = lodge.long / 2 + DEEP / 2;
    const at = (along, side) => [lodge.x + along * c - side * s, lodge.z + along * s + side * c];
    let [low, high] = [Infinity, -Infinity];
    for (let a = 0; a <= DEEP + 1; a++)
      for (let b = -wide / 2; b <= wide / 2 + 0.01; b += wide / 6) {
        const h = heightAt(...at(lodge.long / 2 + a, b)) - lodge.y;
        [low, high] = [Math.min(low, h), Math.max(high, h)];
      }
    if (high > 1) return; // the snow would bury it
    const [x, z] = at(middle, 0);
    const inWay = [];
    for (const some of trees.belt?.count ? [trees, trees.belt] : [trees])
      for (let t = 0; t < some.count; t++) {
        const [dx, dz] = [some.x[t] - x, some.z[t] - z];
        if (Math.abs(dx * c + dz * s) < DEEP / 2 + 1.5 && Math.abs(dz * c - dx * s) < wide / 2 + 1.5) inWay.push([some, t]);
      }
    if (inWay.length > 4) return;
    for (const [some, t] of inWay) some.built[t] = 1;
    const floor = lodge.y + Math.max(0.12, high + 0.1);
    // As many steps as it takes to reach the snow.
    let steps = 0;
    while (steps < 24 && floor - (steps + 1) * RISE > heightAt(...at(lodge.long / 2 + DEEP + steps * TREAD, 0)) + 0.05) steps++;
    decks.push({ lodge, steps, number, x, z, angle: lodge.angle, long: DEEP, wide, floor, low: lodge.y + low, at });
  });
  return decks;
}

/** Who is standing where: {x, y, z, yaw, own, tall, skis}. trees: places and widths, to stand clear of. */
export function gather(decks, lifts, heightAt, trees) {
  const people = [];
  const random = stream(4242);
  const add = (x, y, z, yaw, skis) => people.push({ x, y, z, yaw, own: random(), tall: 0.93 + random() * 0.12, skis });
  for (const { lodge, at, wide, floor } of decks) {
    // Twos and threes on the deck, turned toward each other.
    const groups = Math.max(1, Math.round(wide / 4));
    for (let k = 0; k < groups; k++) {
      const [along, side] = [lodge.long / 2 + 3.1 + random() * 0.8, (k + 0.5) * (wide / groups) - wide / 2 + (random() - 0.5) * 0.6];
      const count = 2 + Math.floor(random() * 2);
      for (let i = 0; i < count; i++) {
        const turn = ((i + random() * 0.3) / count) * 2 * Math.PI;
        const [x, z] = at(along + Math.cos(turn) * 0.62, side + Math.sin(turn) * 0.62);
        const [mx, mz] = at(along, side);
        add(x, floor, z, Math.atan2(mx - x, -(mz - z)), false);
      }
    }
  }
  for (const { posts, seats } of lifts) {
    const [a, b] = posts;
    const long = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [dx, dz] = [(b.x - a.x) / long, (b.z - a.z) / long];
    const nearby = [];
    for (let t = 0; t < trees.count; t++) if (Math.abs(trees.x[t] - a.x) < 40 && Math.abs(trees.z[t] - a.z) < 40) nearby.push([trees.x[t], trees.z[t], trees.wide[t] + 0.5]);
    const open = (x, z) => nearby.every(([u, v, room]) => (u - x) ** 2 + (v - z) ** 2 > room * room);
    for (let row = 0; row < LINE.rows; row++)
      for (let k = 0; k < seats; k++) {
        if (random() > 0.85 - row * 0.1) continue;
        const along = -(LINE.start + row * LINE.apart + (random() - 0.5) * 0.3);
        const side = GAUGE + (k - (seats - 1) / 2) * LINE.beside;
        const [x, z] = [a.x + dx * along - dz * side, a.z + dz * along + dx * side];
        if (open(x, z)) add(x, heightAt(x, z), z, Math.atan2(dx, -dz) + (random() - 0.5) * 0.25, true);
      }
  }
  return people;
}

/** People who walk to and fro on the snow past each lodge's steps: {from, to} as well as what gather() gives. */
export function stroll(decks, lodges, heightAt, trees) {
  const people = [];
  const random = stream(909);
  const between = ([a, b]) => a + (b - a) * random();
  for (const { lodge, at, wide, steps } of decks)
    for (const out of [3.4, 4.6]) {
      const along = lodge.long / 2 + DEEP + steps * TREAD + out;
      const [cx, cz] = at(along, 0);
      const near = [];
      for (let t = 0; t < trees.count; t++) if (Math.abs(trees.x[t] - cx) < 20 && Math.abs(trees.z[t] - cz) < 20 && !trees.built?.[t]) near.push([trees.x[t], trees.z[t], trees.wide[t] + 0.4]);
      const open = (side) => {
        const [x, z] = at(along, side);
        const steep = Math.abs(heightAt(...at(along, side + 0.5)) - heightAt(...at(along, side - 0.5)));
        return steep < 0.3 && near.every(([u, v, room]) => (u - x) ** 2 + (v - z) ** 2 > room * room) &&
          lodges.every((o) => Math.hypot(o.x - x, o.z - z) > Math.hypot(o.long, o.wide) / 2 + 1 || o === lodge);
      };
      // As far to each side as there is room for.
      let [left, right] = [0, 0];
      if (!open(0)) continue;
      while (left > -wide / 2 - 4 && open(left - 0.5)) left -= 0.5;
      while (right < wide / 2 + 4 && open(right + 0.5)) right += 0.5;
      if (right - left < 4) continue;
      const [from, to] = [at(along, left), at(along, right)];
      const p = { from, to, long: right - left, pace: between(STROLL.pace), own: random(), tall: 0.93 + random() * 0.12, skis: false, walks: true, way: random() < 0.5 ? 1 : -1, s: 0, rest: 0, step: 0, stride: 0 };
      p.s = random() * p.long;
      p.yaw = facing(p);
      people.push(settle(p, heightAt));
    }
  return people;
}

const facing = ({ from, to, way }) => Math.atan2((to[0] - from[0]) * way, -(to[1] - from[1]) * way);
const settle = (p, heightAt) => {
  const f = p.s / p.long;
  [p.x, p.z] = [0, 1].map((k) => p.from[k] + (p.to[k] - p.from[k]) * f);
  p.y = heightAt(p.x, p.z);
  return p;
};

/** One walker, dt seconds on: along, a pause at the end, round, and back. */
export function walk(p, dt, heightAt) {
  const off = wrap(facing(p) - p.yaw);
  p.yaw += off * Math.min(1, dt * 4);
  p.rest -= dt;
  const going = p.rest <= 0 && Math.abs(off) < 0.5;
  if (going) {
    p.s += p.way * p.pace * dt;
    p.step += (p.pace * dt * Math.PI) / STROLL.stride;
    if (p.s < 0 || p.s > p.long) {
      p.s = Math.min(p.long, Math.max(0, p.s));
      p.rest = STROLL.rest[0] + ((p.own * 977 + p.step) % 1) * (STROLL.rest[1] - STROLL.rest[0]);
      p.way = -p.way;
    }
  }
  p.stride += ((going ? 0.62 * Math.sin(p.step) : 0) - p.stride) * Math.min(1, dt * 12);
  settle(p, heightAt);
}

/** The middle of a deck's ski rack, along from the lodge's middle and to the side. */
const rackOf = ({ lodge, wide }) => [lodge.long / 2 + DEEP + 1.6, wide * 0.275 + 1.2];

/** Decks, rails, tables, racks and signs, joined into one shape. */
export function furnish(decks, lodges, heightAt) {
  const shape = new Shape();
  const random = stream(77);
  for (const lodge of lodges) {
    const turn = new THREE.Matrix4().makeRotationY(-lodge.angle);
    const [c, s] = [Math.cos(lodge.angle), Math.sin(lodge.angle)];
    const put = (along, up, side) => [lodge.x + along * c - side * s, lodge.y + up, lodge.z + along * s + side * c];
    const box = (along, up, side, size, colour, own = turn) => shape.box(put(along, up, side), size, colour, own);
    const front = lodge.long / 2;
    // A sign over the door: a white peak on trail-sign blue, and no name, as none of these is known.
    const up = Math.min(lodge.eave - 0.2, 3.5);
    box(front + 0.1, up, 0, [0.08, 1.05, 1.6], WHITE).box(put(front + 0.12, up, 0), [0.08, 0.93, 1.48], BLUE, turn);
    for (const [at, high, tilt, long] of [[-0.41, 0, 0.75, 0.6], [-0.02, 0, -0.75, 0.6], [0.28, -0.08, 0.75, 0.36], [0.51, -0.08, -0.75, 0.36]])
      box(front + 0.15, up + high, at, [0.06, 0.08, long], WHITE, turn.clone().multiply(new THREE.Matrix4().makeRotationX(-tilt)));

    const deck = decks.find((d) => d.lodge === lodge);
    if (!deck) continue;
    const [floor, low, half] = [deck.floor - lodge.y, deck.low - lodge.y - 0.6, deck.wide / 2];
    const out = front + DEEP;
    for (let k = 0; k < 10; k++) box(front + (k + 0.5) * (DEEP / 10), floor - 0.04, 0, [DEEP / 10 - 0.025, 0.08, deck.wide], BOARDS.map((v) => v * (0.85 + random() * 0.3)));
    box(out - 0.06, floor - 0.22, 0, [0.1, 0.3, deck.wide], POST);
    for (const side of [-half + 0.06, half - 0.06]) box(front + DEEP / 2, floor - 0.22, side, [DEEP, 0.3, 0.1], POST);
    for (const along of [front + 0.5, out - 0.12]) for (const side of [-half + 0.15, 0, half - 0.15]) box(along, (floor + low) / 2 - 0.1, side, [0.18, Math.max(0.1, floor - low), 0.18], POST);
    // A rail with a gap in the middle of the far side, and steps down from it.
    const gap = 0.9;
    const rail = (from, to, side0, side1) => {
      const [p, q] = [put(from, floor + 1, side0), put(to, floor + 1, side1)];
      shape.bar(p, q, 0.045, BOARDS, 5).bar(put(from, floor + 0.55, side0), put(to, floor + 0.55, side1), 0.03, POST, 5);
      const posts = Math.max(1, Math.round(Math.hypot(to - from, side1 - side0) / 1.6));
      for (let k = 0; k <= posts; k++) {
        const t = k / posts;
        box(from + (to - from) * t, floor + 0.5, side0 + (side1 - side0) * t, [0.09, 1.05, 0.09], POST);
      }
    };
    rail(front + 0.1, out - 0.1, -half + 0.1, -half + 0.1);
    rail(front + 0.1, out - 0.1, half - 0.1, half - 0.1);
    rail(out - 0.1, out - 0.1, -half + 0.1, -gap);
    rail(out - 0.1, out - 0.1, gap, half - 0.1);
    const { steps } = deck;
    if (steps > 1) for (const side of [-0.8, 0.8]) shape.bar(put(out, floor - 0.14, side), put(out + steps * TREAD, floor - 0.14 - steps * RISE, side), 0.09, POST, 4);
    for (let k = 0; k < steps; k++) box(out + 0.15 + k * TREAD, floor - (k + 1) * RISE, 0, [0.32, 0.07, 1.7], BOARDS);
    // A table with a bench each side, near the wall.
    for (const side of half > 3.6 ? [-half / 2, half / 2] : [half / 2]) {
      box(front + 1.5, floor + 0.74, side, [0.8, 0.06, 1.9], BOARDS);
      for (const way of [-0.75, 0.75]) box(front + 1.5 + way, floor + 0.44, side, [0.28, 0.05, 1.9], BOARDS);
      for (const end of [-0.7, 0.7]) box(front + 1.5, floor + 0.36, side + end, [1.5, 0.08, 0.08], POST).box(put(front + 1.5, floor + 0.36, side + end), [0.1, 0.72, 0.1], POST, turn);
    }
    // Skis leaning on a rack in the snow beside the steps.
    const [rackAlong, rackSide] = rackOf(deck);
    const snow = (side) => heightAt(...deck.at(rackAlong, side)) - lodge.y;
    const [r0, r1] = [rackSide - 1.5, rackSide + 1.5];
    shape.bar(put(rackAlong, snow(r0) + 1.05, r0), put(rackAlong, snow(r1) + 1.05, r1), 0.045, POST, 6);
    for (const side of [r0, r1]) shape.bar(put(rackAlong, snow(side) - 0.4, side), put(rackAlong, snow(side) + 1.1, side), 0.05, POST, 6);
    for (let k = 0; k < 9; k++) {
      if (random() < 0.2) continue;
      const side = r0 + 0.25 + k * 0.32;
      const colour = SKIS[Math.floor(random() * SKIS.length)];
      for (const pair of [0, 0.09]) shape.bar(put(rackAlong + 0.5, snow(side) - 0.05, side + pair), put(rackAlong - 0.18, snow(side) + 1.62, side + pair), 0.038, colour, 4, 0.03);
    }
  }
  return shape;
}

export class Life {
  /** solids: what others have to keep clear of, as {x, z, long, wide}. */
  constructor(lodges, lifts, heightAt, trees) {
    this.lodges = lodges;
    this.heightAt = heightAt;
    this.decks = layDecks(lodges, heightAt, trees);
    this.people = [...gather(this.decks, lifts, heightAt, trees), ...stroll(this.decks, lodges, heightAt, trees)];
    this.stairs = this.decks.filter((d) => d.steps > 2).map(({ lodge, at, angle, steps }) => {
      const [x, z] = at(lodge.long / 2 + DEEP + (steps * TREAD) / 2, 0);
      return { x, z, angle, long: steps * TREAD, wide: 1.8 };
    });
    this.racks = this.decks.map((deck) => {
      const [x, z] = deck.at(...rackOf(deck));
      return { x, z, angle: deck.angle, long: 0.8, wide: 3.1 };
    });
    this.solids = [
      ...this.decks.map(({ x, z, angle, long, wide }) => ({ x, z, angle, long: long + 0.5, wide: wide + 0.5 })),
      ...this.stairs,
      ...this.racks,
      ...this.people.filter((p) => p.skis).map(({ x, z }) => ({ x, z, angle: 0, long: 0.6, wide: 0.6 })),
      ...this.people.filter((p) => p.walks).map(({ from, to, long }) => ({ x: (from[0] + to[0]) / 2, z: (from[1] + to[1]) / 2, angle: Math.atan2(to[1] - from[1], to[0] - from[0]), long: long + 1, wide: 1 })),
    ];
    this.now = uniform(0);
  }

  build(light) {
    const group = new THREE.Group();
    const things = new THREE.Mesh(
      furnish(this.decks, this.lodges, this.heightAt).geometry(THREE.BufferGeometry),
      painted('Deck', { place: positionGeometry, facing: normalLocal, colour: varying(attribute('paint', 'vec4'), 'vDeckPaint').rgb }, light),
    );
    group.add(things);
    let shared; // walkers are drawn just as the other guests are
    this.sets = ['Waiting', 'Guest', 'Walker'].map((name) => {
      const [skis, walks] = [name === 'Waiting', name === 'Walker'];
      const list = this.people.filter((p) => p.skis === skis && Boolean(p.walks) === walks);
      const g = figure(skis).geometry();
      const put = (label, of) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, list.length) * 4), 4);
        if (walks) a.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute(label, a);
        return (shown) => {
          shown.forEach((p, i) => a.array.set(of(p), i * 4));
          a.needsUpdate = true;
        };
      };
      const fill = [put('place', (p) => [p.x, p.y, p.z, p.yaw]), put('stance', (p) => [p.own, p.tall, p.stride ?? 0, skis || walks ? 0 : 1])];
      const [at, stance] = [attribute('place', 'vec4'), attribute('stance', 'vec4')];
      // Nobody stands quite still: a slow turn from side to side, each in their own time.
      const sway = this.now.mul(stance.x.mul(0.5).add(0.35)).add(stance.x.mul(40)).sin();
      const yaw = at.w.add(sway.mul(0.14));
      const turned = (v) => vec3(v.x.mul(yaw.cos()).sub(v.z.mul(yaw.sin())), v.y, v.x.mul(yaw.sin()).add(v.z.mul(yaw.cos())));
      const v = positionGeometry;
      const leaning = vec3(v.y.mul(sway).mul(0.02), 0, 0);
      // Legs swing from the hip and arms from the shoulder, the other way; those in talk move the raised hand.
      const side = v.x.mul(14).clamp(-1, 1);
      const down = downArm();
      const arm = smoothstep(0, 0.2, down);
      const swing = v.y.sub(0.88).min(0).mul(-0.55).mul(arm.oneMinus()).sub(v.y.sub(1.36).min(0).mul(-0.5).mul(arm)).mul(side).mul(stance.z);
      const talk = this.now.mul(stance.x.mul(1.2).add(1.6)).add(stance.x.mul(90)).sin().mul(this.now.mul(0.4).add(stance.x.mul(50)).sin().max(0));
      const hand = smoothstep(0.4, 1, down).mul(smoothstep(0, 0.05, v.x)).mul(stance.w).mul(talk);
      const moved = v.add(leaning).add(vec3(0, hand.mul(0.13), swing.add(hand.mul(-0.05))));
      shared = walks ? shared : painted(name, {
        place: turned(moved.mul(stance.y)).add(at.xyz),
        facing: turned(normalLocal),
        colour: clothes(name, stance.x),
        crease: folds(name),
        settles: 0.5,
      }, light);
      const mesh = new THREE.Mesh(g, shared);
      group.add(mesh);
      return { list, fill, g, mesh, walks, shown: [] };
    });
    for (const mesh of group.children) mesh.frustumCulled = false;
    return group;
  }

  /** Only those for whom fits(x, z) stay, so a traced path never runs through someone. */
  show(fits) {
    const all = (p) => Array.from({ length: Math.ceil(p.long) + 1 }, (_, k) => [0, 1].map((c) => p.from[c] + ((p.to[c] - p.from[c]) * k) / Math.ceil(p.long)));
    for (const p of this.people) p.gone = p.walks ? !all(p).every(([x, z]) => fits(x, z)) : !fits(p.x, p.z);
    this.looked = null;
  }

  /** eye: only people near enough to it to be seen on a picture `tall` pixels high are drawn. shadows, optional: where to put theirs. */
  step(dt, eye, tall, shadows = null) {
    this.now.value += dt;
    for (const p of this.people) if (p.walks && !p.gone) walk(p, dt, this.heightAt);
    if (!this.sets) return; // nobody to see yet
    this.look(eye, tall);
    for (const { walks, shown, fill } of this.sets) {
      if (walks) for (const put of fill) put(shown);
      if (shadows) for (const p of shown) if (Math.hypot(p.x - eye.x, p.z - eye.z) < SHADED) shadows.put([p.x, p.y, p.z, p.yaw], [0, 0, p.own, p.tall], p.skis ? [0.1, 0, 0, 0] : [0, 0, 0, p.stride ?? 0], { level: !p.skis && !p.walks, bare: !p.skis });
    }
  }

  /** Work out who is near enough to be seen, now and then. */
  look(eye, tall) {
    const { looked } = this;
    if (looked && Math.hypot(eye.x - looked.x, eye.z - looked.z) < LOOK_AGAIN && Math.abs(tall / looked.tall - 1) < 0.1) return;
    this.looked = { x: eye.x, z: eye.z, tall };
    for (const set of this.sets) {
      const { list, fill, g, mesh } = set;
      const shown = (set.shown = list.filter((p) => !p.gone && Math.hypot(p.x - eye.x, p.z - eye.z) < sightOf(tall, p.own) + LOOK_AGAIN));
      for (const put of fill) put(shown);
      g.instanceCount = shown.length;
      mesh.visible = shown.length > 0;
    }
  }
}
