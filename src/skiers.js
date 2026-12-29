// Other people skiing the mapped runs. All of them are invented: who they are, where on each run they ski and how
// fast. They keep clear of the ride's own path, the trees, the lodges and the lift towers.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, clamp, float, max, positionGeometry, smoothstep, varying, vec2, vec3, vec4 } from 'three/tsl';
import { painted } from './painted.js';
import { Ride, blur, curveThrough, resample, wrap } from './path.js';
import { boarder, clothes, figure, posed } from './people.js';

export const CROWD = 44; // how many skiers there are
const ON_THE_RUN = 16; // of them, how many ski alongside the rider
export const CLEAR = 3.6; // metres from the ride's path that nobody skis within
const SHORTEST = 160; // metres; a stretch shorter than this isn't worth skiing
const OUT_OF_SIGHT = 350; // metres from the rider at which someone may leave or appear unseen
const GRAVITY = 9.81;
const BODY = 0.8; // metres from a skier's middle to clear of a tree
const GAP = 2.2; // metres kept behind the person ahead
const BESIDE = 1.7; // metres to each side within which someone ahead is in the way
const BRAKE = 4; // metres per second, per second
const AROUND = [[0, 0], ...Array.from({ length: 8 }, (_, k) => [BODY * Math.cos((k * Math.PI) / 4), BODY * Math.sin((k * Math.PI) / 4)])];

/** Answers whether someone could stand at (x, z): clear of every tree, and of solid things given as {x, z, long, wide}. */
export function openGround(forest, solid) {
  const cell = 40;
  const cells = new Map();
  for (const { x, z, long, wide } of solid) {
    const room = Math.hypot(long, wide) / 2 + 1.5;
    for (let i = Math.floor((x - room) / cell); i <= Math.floor((x + room) / cell); i++)
      for (let j = Math.floor((z - room) / cell); j <= Math.floor((z + room) / cell); j++) {
        const k = i * 100003 + j;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push([x, z, room * room]);
      }
  }
  return (x, z) => {
    for (const [a, b] of AROUND) if (forest.topAt(x + a, z + b) >= 0.3) return false;
    const here = cells.get(Math.floor(x / cell) * 100003 + Math.floor(z / cell));
    return !here?.some(([a, b, far]) => (a - x) ** 2 + (b - z) ** 2 < far);
  };
}

/** The speed at which a skier heading along (dx, dz) can still stop behind everyone in the way. */
export function behindOthers(me, others, cruise) {
  let speed = cruise;
  for (const o of others) {
    if (o === me) continue;
    const [x, z] = [o.x - me.x, o.z - me.z];
    if (x * x + z * z > 900) continue;
    const ahead = x * me.dx + z * me.dz;
    if (ahead <= 0 || Math.abs(x * me.dz - z * me.dx) > BESIDE) continue;
    // Two people closing in on each other would both wait for ever, so the first in the list goes on.
    const seesMe = -(x * o.dx + z * o.dz) > 0 && Math.abs(x * o.dz - z * o.dx) <= BESIDE;
    if (seesMe && me.i < o.i) continue;
    const pace = Math.max(0, o.v * (o.dx * me.dx + o.dz * me.dz));
    speed = Math.min(speed, Math.sqrt(pace * pace + 2 * BRAKE * Math.max(0, ahead - GAP)));
  }
  return speed;
}

/** Answers whether any point of a line is within `reach` metres. */
export function nearLine(points, reach) {
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const p of points) {
    const k = key(Math.floor(p[0] / reach), Math.floor(p[1] / reach));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(p);
  }
  return (x, z) => {
    const [i, j] = [Math.floor(x / reach), Math.floor(z / reach)];
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const here = cells.get(key(i + a, j + b));
        if (here) for (const p of here) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < reach * reach) return true;
      }
    return false;
  };
}

/** A line down a run (its points `step` metres apart), `side` metres off its middle, in linked turns `sway` metres each way and `turn` metres long. */
export function skiDown({ points, step }, side, sway, turn, phase) {
  const last = points.length - 1;
  const track = points.map(([x, z], i) => {
    const [a, b] = [points[Math.max(0, i - 2)], points[Math.min(last, i + 2)]];
    const long = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) || 1;
    const off = side + sway * Math.sin(phase + (2 * Math.PI * i * step) / turn);
    return [x - ((b[1] - a[1]) / long) * off, z + ((b[0] - a[0]) / long) * off];
  });
  return resample(track, 1).points;
}

/** The longest stretch of a line on which every point is open. */
export function openStretch(track, open) {
  let [from, to, start] = [0, 0, 0];
  for (let i = 0; i <= track.length; i++)
    if (i === track.length || !open(...track[i])) {
      if (i - start > to - from) [from, to] = [start, i];
      start = i + 1;
    }
  return track.slice(from, to);
}

/** Where someone is all the way along a stretch: heading and lean at each metre. */
function ready(line, speed) {
  const last = line.length - 1;
  const heading = [];
  line.forEach((_, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(last, i + 1)]];
    const h = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    heading.push(i ? heading[i - 1] + wrap(h - heading[i - 1]) : h);
  });
  const smooth = blur(heading, 1.5);
  const lean = blur(smooth.map((_, i) => {
    const bend = (smooth[Math.min(last, i + 1)] - smooth[Math.max(0, i - 1)]) / 2;
    return Math.max(-0.5, Math.min(0.5, Math.atan((bend * speed * speed) / GRAVITY) * 0.8));
  }), 1.5);
  return { line, heading: smooth, lean };
}

/** Ways of skiing, and the share of people who ski each. crouch and wedge as in people.js; the rest in metres and metres per second. */
const MANNERS = [
  { share: 0.24, crouch: 0.12, wedge: 0.17, twist: 0.1, speed: [5, 7.5], sway: [2, 3.2], turn: [30, 44] }, // learning
  { share: 0.38, crouch: 0.3, wedge: 0.02, twist: 0.55, speed: [8, 12], sway: [1.1, 2.4], turn: [24, 44] }, // easy-going
  { share: 0.14, crouch: 0.75, wedge: 0, twist: 0.8, speed: [12.5, 15.5], sway: [0.8, 1.5], turn: [22, 32] }, // quick and low
  { share: 0.24, crouch: 0.4, wedge: 0, twist: 0, speed: [8, 13], sway: [1.6, 2.6], turn: [28, 46], board: true },
];

export class Skiers {
  /** near: the area they may ski in. open(x, z): whether a spot is free of trees, lodges and towers. */
  constructor(runs, ridgeRun, near, heightAt, open) {
    const even = (line) => resample(curveThrough(line), 2);
    Object.assign(this, { ridgeRun: even(ridgeRun), near, heightAt, open });
    this.runs = runs.filter((r) => ['easy', 'intermediate'].includes(r.level)).map((r) => even(r.line));
    this.people = [];
  }

  /**
   * Send everyone out, clear of a path given as a list of points. line: the run to put company on; Ridge Run when left
   * out. eye: where the rider is, to keep everyone not in the way and add others only out of sight.
   */
  setOut(path, { line: run = null, eye = null } = {}) {
    const alongside = run ? resample(curveThrough(run), 2) : this.ridgeRun;
    let seed = 20260210;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const taken = nearLine(path, CLEAR);
    const free = (x, z) => this.near.inset(x, z) > 12 && !taken(x, z) && this.open(x, z);
    this.people = eye ? this.people.filter((p) => !p.line.some(([x, z]) => taken(x, z))) : [];
    this.people.forEach((p, i) => (p.i = i));
    for (let tries = 0; tries < CROWD * 12 && this.people.length < CROWD; tries++) {
      const here = this.people.length < ON_THE_RUN && tries < ON_THE_RUN * 8;
      const line = here ? alongside : this.runs[Math.floor(random() * this.runs.length)];
      let pick = random();
      const manner = MANNERS.find((m) => (pick -= m.share) < 0) ?? MANNERS[1];
      const between = ([a, b]) => a + (b - a) * random();
      const sway = between(manner.sway);
      const side = (random() < 0.5 ? -1 : 1) * (here ? 6.6 + random() * 3.4 : random() * 8);
      const speed = between(manner.speed);
      const stretch = openStretch(skiDown(line, side, sway, between(manner.turn), random() * 6.28), free);
      // Each stops somewhere of their own.
      const crowded = ([x, z]) => this.people.some((p) => Math.hypot(p.line.at(-1)[0] - x, p.line.at(-1)[1] - z) < 4);
      stretch.length = Math.max(0, stretch.length - Math.floor(random() * 40));
      while (stretch.length > SHORTEST && crowded(stretch.at(-1))) stretch.length -= 3;
      if (stretch.length < SHORTEST) continue;
      const ride = new Ride(stretch.length - 1);
      const alone = ([x, z]) => this.people.every((p) => Math.hypot(p.x - x, p.z - z) > 6);
      const hidden = ([x, z]) => !eye || Math.hypot(x - eye.x, z - eye.z) > OUT_OF_SIGHT;
      let spot;
      for (let k = 0; k < 12; k++) {
        ride.s = random() * ride.length * 0.95;
        spot = stretch[Math.floor(ride.s)];
        if (alone(spot) && hidden(spot)) break;
      }
      if (!hidden(spot)) continue;
      const next = stretch[Math.floor(ride.s) + 1];
      const [dx, dz] = [next[0] - spot[0], next[1] - spot[1]];
      ride.v = speed;
      this.people.push({ i: this.people.length, x: spot[0], z: spot[1], dx, dz, v: speed, ...ready(stretch, speed), speed, ride, manner, board: Boolean(manner.board), own: random(), tall: 0.93 + random() * 0.12 });
    }
  }

  build(light) {
    const { toSun, around, throughAir, lightAt, groundHeight, trees, snow, curve, clearness } = light;
    const group = new THREE.Group();
    const [g, planks] = [figure().geometry(), boarder().geometry()];
    this.place = new THREE.InstancedBufferAttribute(new Float32Array((CROWD + 1) * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const at = attribute('place', 'vec4'); // x, y, z, heading
    const stance = attribute('stance', 'vec4'); // slope ahead, lean, own number, height
    const turned = (v) => {
      const roll = vec3(v.x.mul(stance.y.cos()).add(v.y.mul(stance.y.sin())), v.y.mul(stance.y.cos()).sub(v.x.mul(stance.y.sin())), v.z);
      const tip = vec3(roll.x, roll.y.mul(stance.x.cos()).sub(roll.z.mul(stance.x.sin())), roll.y.mul(stance.x.sin()).add(roll.z.mul(stance.x.cos())));
      return vec3(tip.x.mul(at.w.cos()).sub(tip.z.mul(at.w.sin())), tip.y, tip.x.mul(at.w.sin()).add(tip.z.mul(at.w.cos())));
    };
    const shape = posed(attribute('style', 'vec4'));
    [this.figures, this.boarders] = [[g, 'Skier'], [planks, 'Boarder']].map(([body, name]) => {
      for (const label of ['place', 'stance', 'style']) body.setAttribute(label, new THREE.InstancedBufferAttribute(new Float32Array(CROWD * 4), 4).setUsage(THREE.DynamicDrawUsage));
      return new THREE.Mesh(body, painted(name, { place: turned(shape.place.mul(stance.w)).add(at.xyz).add(vec3(0, stance.y.abs().mul(0.15).add(0.045), 0)), facing: turned(shape.facing), colour: clothes(name, stance.z), settles: 0.25 }, light));
    });

    // Each one's shadow: a soft strip laid along the snow, away from the sun.
    const strip = new THREE.InstancedBufferGeometry();
    const cuts = 8;
    const [spots, index] = [[], []];
    for (let k = 0; k <= cuts; k++) {
      spots.push(-1, 0, k / cuts, 1, 0, k / cuts);
      if (k) index.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2);
    }
    strip.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
    strip.setIndex(index);
    strip.setAttribute('place', this.place);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    const level = trees.sunward;
    const long = clamp(float(1.6).div(trees.climb), 0.6, 14);
    const down = positionGeometry.z.mul(long.add(0.5)).sub(0.25);
    const xz = at.xz.add(vec2(level.y, level.x.negate()).mul(positionGeometry.x.mul(0.36))).sub(level.mul(down));
    const flat = xz.sub(cameraPosition.xz);
    const far = flat.length();
    m.positionNode = vec3(xz.x, groundHeight(xz).add(0.04).add(far.mul(0.002)).sub(flat.dot(flat).mul(curve)), xz.y);
    const point = varying(m.positionNode, 'vSkierShade');
    const across = varying(vec2(positionGeometry.x, down), 'vSkierStrip');
    const reach = varying(long, 'vSkierLong');
    const share = varying(lightAt(at.xz), 'vSkierLight');
    const strength = varying(smoothstep(320, 220, far).mul(clearness), 'vSkierShown');
    m.colorNode = Fn(() => {
      const soft = smoothstep(1, 0.35, across.x.abs()).mul(smoothstep(-0.25, 0.1, across.y)).mul(smoothstep(reach.add(0.25), reach.mul(0.7), across.y));
      const lit = trees.onSnow(point.xz).x.mul(share.x); // no second shadow where a tree's already falls
      const ambient = vec3(...snow).mul(max(around(vec3(0, 1, 0)), 0)).mul(share.y).div(Math.PI);
      return vec4(throughAir(ambient, point), soft.mul(lit).mul(0.8).mul(strength).mul(smoothstep(0, 0.05, toSun.y)));
    })();
    this.shadows = new THREE.Mesh(strip, m);
    this.shadows.renderOrder = 1;
    for (const mesh of [this.figures, this.boarders, this.shadows]) {
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    return group;
  }

  /**
   * Move everyone on by dt seconds. eye: where the rider is, so that nobody comes or goes in plain view. rider, when
   * on skis: {x, z, heading, speed}, for the others to stop behind.
   */
  step(dt, eye, rider) {
    const { people, heightAt } = this;
    const all = rider ? [...people, { i: -1, x: rider.x, z: rider.z, dx: Math.sin(rider.heading), dz: -Math.cos(rider.heading), v: rider.speed }] : people;
    const away = ([x, z]) => Math.hypot(x - eye.x, z - eye.z);
    let [skis, boards] = [0, 0];
    people.forEach((p, i) => {
      const { line, heading, lean, ride } = p;
      if (ride.done && away(line.at(-1)) > OUT_OF_SIGHT && away(line[0]) > OUT_OF_SIGHT &&
        people.every((o) => o === p || Math.hypot(o.x - line[0][0], o.z - line[0][1]) > 6)) p.ride = new Ride(ride.length);
      p.ride.step(dt, behindOthers(p, all, p.speed));
      const k = Math.min(line.length - 2, Math.floor(p.ride.s));
      const f = p.ride.s - k;
      const on = (list) => list[k] + (list[k + 1] - list[k]) * f;
      const x = line[k][0] + (line[k + 1][0] - line[k][0]) * f;
      const z = line[k][1] + (line[k + 1][1] - line[k][1]) * f;
      const h = on(heading);
      Object.assign(p, { x, z, dx: Math.sin(h), dz: -Math.cos(h), v: p.ride.v, faces: h, edge: on(lean) * 1.6 });
      const [dx, dz] = [p.dx * 0.8, p.dz * 0.8];
      const [front, back] = [heightAt(x + dx, z + dz), heightAt(x - dx, z - dz)];
      this.place.array.set([x, (front + back) / 2, z, h], i * 4);
      const moving = Math.min(1, p.ride.v / p.speed);
      const [bank, { crouch, wedge, twist }] = [on(lean) * moving, p.manner];
      // How far the skis point off the way down the run, which the shoulders make up for.
      p.off = (p.off ?? 0) + (bank * 1.6 - (p.off ?? 0)) * Math.min(1, dt * 3);
      const { off } = p;
      const body = {
        place: this.place.array.subarray(i * 4, i * 4 + 4),
        stance: [Math.atan2(front - back, 1.6), bank, p.own, p.tall],
        // Lower through the turn, taller between turns, and upright when standing at the bottom.
        style: [crouch * (0.35 + 0.65 * moving) + Math.abs(bank) * 0.7 * moving, wedge * (p.board ? 0 : 1), twist * off, p.board ? 0 : moving * Math.max(-1, Math.min(1, off * 2.2))],
      };
      const [mesh, at] = p.board ? [this.boarders, boards++] : [this.figures, skis++];
      for (const [label, values] of Object.entries(body)) mesh.geometry.attributes[label].array.set(values, at * 4);
    });
    for (const [mesh, count] of [[this.figures, skis], [this.boarders, boards]]) {
      mesh.geometry.instanceCount = count;
      for (const label of ['place', 'stance', 'style']) mesh.geometry.attributes[label].needsUpdate = true;
    }
    this.place.needsUpdate = true;
    // The rider casts a shadow too, though there is no figure to see.
    if (rider) this.place.array.set([rider.x, heightAt(rider.x, rider.z), rider.z, rider.heading], people.length * 4);
    this.shadows.geometry.instanceCount = people.length + (rider ? 1 : 0);
  }
}
