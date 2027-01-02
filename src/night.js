// Night: moonlight, stars, lit windows, the lamps on the snow and the lights of South Lake Tahoe. The buildings and roads
// are mapped, so the town's lights stand where real ones could; which are lit, their colours, the moon and the stars are invented.
import * as THREE from 'three/webgpu';
import { ACROSS, FARTHEST, HIGHEST, LOWEST, SPREAD, STEEPS } from './blocked.js';
import {
  Fn, If, Loop, atan, attribute, cameraPosition, clamp, cross, dFdx, dFdy, dot, float, floor, fract, max, min, normalize, positionGeometry, screenSize, select, sin, smoothstep, texture, uniform,
  uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl';

export const DIMMER = 0.55; // how much darker the picture is left than the camera would make it. Set by eye.
const MORE = 0.25; // share of a lamp's light left behind a second lot of branches, whatever they are
const MOON = 0.02; // the moon's light as a share of the sun's: far more than real, as the camera makes up for it anyway
const [ON_SNOW, IN_SKY] = [[0.74, 0.9, 1.22], [0.42, 0.56, 0.82]]; // how moonlight looks to the eye next to sunlight
export const LAMPS = 8; // the most that light the snow at once; the last is the one on your helmet
const WORN = 3; // racers' lamps lit at once, the nearest, which leaves room for the lodges'
const RACERS = 150; // how strong a racer's own lamp is
const HEADLAMP = 230; // how strong that is, next to a lodge's lamp at 62. Set by eye.
const GLOWS = 10; // patches of town whose light is added up
const PATCH = 1100; // metres across each
const [SPREADS, GLOW] = [900, 0.7]; // metres within which a patch's light mostly falls, and how bright it is on snow. Set by eye.
const FADES = [180, 260]; // metres from the eye at which a lamp's pool of light fades away
const [WARM, WHITE] = [[1, 0.66, 0.34], [1, 0.93, 0.8]];
const TOWN = [[1, 0.6, 0.27], [1, 0.8, 0.55], [0.82, 0.92, 1]]; // sodium, warm and cold lamps
const HOTEL = [[1, 0.25, 0.2], [0.45, 0.4, 1], [1, 0.75, 0.4], [1, 0.85, 0.65]];
const APART = 42; // metres between street lamps
const TALL = 15; // metres; taller buildings have many lit windows

/** The clear sky by moonlight, from the one at midday, with the moon where the sun would be. */
export function moonlit({ sun, pixels, balance }) {
  return { balance, sun: sun.map((v, k) => v * MOON * ON_SNOW[k]), pixels: pixels.map((v, i) => (i % 4 < 3 ? v * MOON * IN_SKY[i % 4] : v)) };
}

/** Everything about the night that the scene's materials share. */
export class Night {
  constructor() {
    this.on = uniform(0); // 1 at night
    this.dark = uniform(0); // how well stars show
    this.pictures = 0;
    this.carried = new Map(); // for each lamp that moves, how far its light gets, and when that was worked out
    this.lamp = uniform(0); // what makes a light come out as bright on the screen as it is written, whatever the camera does
    this.bulbs = uniform(1); // the same for lights that are also on by day
    const list = () => Array.from({ length: LAMPS }, () => new THREE.Vector4());
    this.at = uniformArray(list(), 'vec4'); // x, y, z, how strong
    this.way = uniformArray(list(), 'vec4'); // which way it points, and 1 for a beam or 0 for light all round
    this.around = uniform(new THREE.Vector4()); // the square of land that any of them reaches: least x and z, most x and z
    /** Light from one lamp, as `at` and `way` have it, on a surface at `p` facing `n`. */
    this.lampOn = Fn(([at, way, p, n]) => {
      const to = at.xyz.sub(p).toVar();
      const far = to.length().toVar();
      const ray = to.div(max(far, 0.01)).toVar();
      const beam = max(way.w.oneMinus(), smoothstep(0.62, 0.93, dot(ray, way.xyz).negate()));
      const reaches = smoothstep(70, 8, far).div(far.mul(far).add(way.w.mul(60)).add(5));
      return vec3(...WARM).mul(way.w.oneMinus()).add(vec3(...WHITE).mul(way.w)).mul(max(dot(n, ray), 0).mul(0.85).add(0.15)).mul(at.w).mul(beam).mul(reaches).mul(this.lamp);
    });
    // How far each lamp's light gets, from blocked.js: a band of the map for each.
    this.reach = new THREE.DataTexture(new Uint8Array(ACROSS * STEEPS * LAMPS * 4).fill(255), ACROSS, STEEPS * LAMPS, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.reach.magFilter = this.reach.minFilter = THREE.LinearFilter;
    this.reach.wrapS = THREE.RepeatWrapping;
    /** 1 where the light of lamp i gets to `p`, less behind branches, 0 behind a trunk or a wall. slack: metres past the front of what stops it that are still lit. */
    this.reaches = Fn(([i, at, way, p, slack]) => {
      const off = p.sub(at.xyz).toVar();
      const far = max(off.xz.length(), 0.05).toVar();
      const turn = fract(atan(off.x, off.z.negate()).sub(atan(way.x, way.z.negate())).div(2 * Math.PI).add(0.5)).sub(0.5);
      const beam = clamp(turn.mul((2 * Math.PI) / SPREAD).add(0.5), 0.5 / ACROSS, 1 - 0.5 / ACROSS);
      const up = clamp(off.y.div(far).sub(LOWEST).div(HIGHEST - LOWEST), 0.5 / STEEPS, 1 - 0.5 / STEEPS);
      const gets = texture(this.reach, vec2(select(way.w.greaterThan(0.5), beam, turn.add(0.5)), float(i).add(up).div(LAMPS))).level(0).toVar();
      const past = (share, soft) => max(smoothstep(soft, 0, far.sub(share.mul(FARTHEST)).sub(slack)), smoothstep(0.96, 1, share));
      return past(gets.b, 0.35).mul(max(past(gets.r, 1), gets.g)).mul(max(past(gets.a, 1), MORE));
    });
    const lampsOn = Fn(([p, n, slack]) => {
      const sum = vec3(0).toVar();
      // Most of what is in view lies beyond every lamp, so that is ruled out first.
      const { around } = this;
      If(this.on.greaterThan(0).and(p.x.greaterThan(around.x)).and(p.z.greaterThan(around.y)).and(p.x.lessThan(around.z)).and(p.z.lessThan(around.w)), () => {
        Loop(LAMPS, ({ i }) => {
          const at = this.at.element(i).toVar();
          const to = at.xyz.sub(p).toVar();
          If(at.w.greaterThan(0).and(dot(to, to).lessThan(FARTHEST * FARTHEST)), () => {
            const way = this.way.element(i).toVar();
            const its = this.lampOn(at, way, p, n).toVar();
            // What is too faint to see needn't be looked up.
            If(its.y.greaterThan(this.lamp.mul(0.0015)), () => {
              sum.addAssign(its.mul(this.reaches(i, at, way, p, slack)));
            });
          });
        });
      });
      return sum;
    });
    /** Light from all the lamps there, ready to be multiplied by the surface's colour. slack: as above. */
    this.lampsOn = (p, n, slack = 0.4) => lampsOn(p, n, float(slack));
    this.town = uniformArray(Array.from({ length: GLOWS }, () => new THREE.Vector4()), 'vec4'); // x, z, how bright
    /** The town's light, spread through the air above it, on level ground or water at `xz`. */
    this.townOn = Fn(([xz]) => {
      const sum = float(0).toVar();
      Loop(GLOWS, ({ i }) => {
        const patch = this.town.element(i).toVar();
        const off = xz.sub(patch.xy).div(SPREADS).toVar();
        sum.addAssign(patch.z.div(dot(off, off).add(1).pow(1.25)));
      });
      return vec3(...TOWN[0]).add(vec3(...TOWN[1])).mul(0.5).mul(sum).mul(this.lamp).mul(GLOW);
    });
    /** Stars in a direction. */
    this.stars = Fn(([d]) => {
      // Space is cut into cells, some with a star in; those the sky passes close to show brightest.
      const p = d.mul(95).toVar();
      const wide = dFdx(p).length().add(dFdy(p).length()).mul(0.6).toVar();
      const cell = floor(p).toVar();
      const luck = (a, b, c) => fract(sin(dot(cell, vec3(a, b, c))).mul(43758.5453));
      const middle = vec3(luck(12.99, 78.23, 37.72), luck(39.35, 11.14, 83.16), luck(73.16, 52.24, 9.15)).sub(0.5).mul(0.6).add(0.5);
      const off = fract(p).sub(middle).length();
      const there = smoothstep(0.8, 1, luck(26.65, 36.12, 61.7));
      const size = max(wide, 0.07).toVar();
      const colour = vec3(0.8, 0.9, 1.15).mix(vec3(1.1, 0.95, 0.75), luck(5.3, 91.7, 17.9));
      return colour.mul(smoothstep(size, size.mul(0.2), off)).mul(there.pow(2)).mul(float(0.07).div(size).min(1).sqrt()).mul(smoothstep(0.02, 0.3, d.y)).mul(2.6);
    });
  }

  /** lit: how far the lamps are on, 0 to 1. exposure: what the camera is set to now. usual: what it is on a clear midday. dark: how well stars show. */
  set(lit, exposure, usual, dark = lit) {
    this.on.value = lit > 0 ? 1 : 0;
    this.lamp.value = lit / exposure;
    this.dark.value = dark;
    this.bulbs.value = 1 + lit * (usual / exposure - 1);
  }

  /** Two lamps on each lodge, one over each long wall. lodges: from findLodges(). */
  hang(lodges) {
    this.hung = lodges.flatMap(({ x, y, z, angle, wide, eave }) => [-1, 1].map((way) => {
      const out = way * (wide / 2 + 1.6);
      return { x: x - Math.sin(angle) * out, y: y + Math.min(eave, 5), z: z + Math.cos(angle) * out };
    }));
  }

  /** Where the town is brightest. lights: from townLights(). */
  gather(lights) {
    const patches = new Map();
    for (let i = 0; i < lights.length; i += 7) {
      const [x, z, bright] = [lights[i], lights[i + 2], lights[i + 6]];
      const key = `${Math.floor(x / PATCH)} ${Math.floor(z / PATCH)}`;
      const p = patches.get(key) ?? [0, 0, 0];
      patches.set(key, [p[0] + x * bright, p[1] + z * bright, p[2] + bright]);
    }
    const most = [...patches.values()].sort((a, b) => b[2] - a[2]).slice(0, GLOWS);
    most.forEach(([x, z, all], k) => this.town.array[k].set(x / all, z / all, all / most[0][2], 0));
  }

  /** Trees and walls that stop the light. blocked: from blocked.js. Call again when other trees are left out. */
  among(blocked) {
    this.blocked = blocked;
    for (const l of this.hung ?? []) l.map = null; // these don't move, so theirs is kept
  }

  /** Light the lamps nearest the eye. groomer, optional: {x, y, z, heading} of one at work. head, optional: {x, y, z, way, tip}, the lamp on your helmet. racers: from Rivals.bodies(), who wear one each. */
  step(eye, groomer, head = null, racers = []) {
    this.pictures++;
    this.lit = []; // those lighting anything, for the shadows they cast
    if (!this.on.value) return;
    const lamps = [];
    if (groomer) {
      const [dx, dz] = [Math.sin(groomer.heading), -Math.cos(groomer.heading)];
      for (const way of [1, -1]) lamps.push({ of: way > 0 ? 'front' : 'back', x: groomer.x + dx * way * 1.6, y: groomer.y + 3.2, z: groomer.z + dz * way * 1.6, strong: way > 0 ? 170 : 90, way: [dx * way * 0.94, -0.34, dz * way * 0.94] });
    }
    const close = racers.map((r) => ({ ...r, away: Math.hypot(r.x - eye.x, r.z - eye.z) })).sort((a, b) => a.away - b.away).slice(0, WORN);
    for (const { who, x, z, faces, body } of close) {
      const [dx, dz] = [Math.sin(faces), -Math.cos(faces)];
      lamps.push({ of: who, x: x + dx * 0.25, y: body.place[1] + 1.55, z: z + dz * 0.25, strong: RACERS, way: [dx * 0.96, -0.28, dz * 0.96] });
    }
    for (const hung of this.hung ?? []) lamps.push({ ...hung, hung, strong: 62 });
    for (const l of lamps) l.away = Math.hypot(l.x - eye.x, l.z - eye.z);
    lamps.sort((a, b) => a.away - b.away);
    lamps.length = Math.min(lamps.length, LAMPS - 1);
    if (head) {
      const level = Math.cos(head.tip);
      lamps[LAMPS - 1] = { ...head, strong: HEADLAMP, away: 0, way: [Math.sin(head.way) * level, Math.sin(head.tip), -Math.cos(head.way) * level], head: true };
    }
    for (let k = 0; k < LAMPS; k++) {
      const l = lamps[k];
      const near = l ? Math.min(1, Math.max(0, (FADES[1] - l.away) / (FADES[1] - FADES[0]))) : 0;
      if (l) this.at.array[k].set(l.x, l.y, l.z, l.strong * near);
      else this.at.array[k].w = 0;
      if (l) this.way.array[k].set(...(l.way ?? [0, 0, -1]), l.way ? 1 : 0);
      if (!l || !near) continue;
      this.lit.push({ ...l, k });
      if (!this.blocked) continue;
      const { data } = this.reach.image;
      const size = ACROSS * STEEPS * 4;
      const start = k * size;
      if (l.head) this.blocked.cast(data, start, l);
      else if (!l.hung) {
        // Those others carry are worked out afresh for every second picture.
        if (!this.carried.has(l.of)) this.carried.set(l.of, { map: new Uint8Array(size), at: -9 });
        const its = this.carried.get(l.of);
        if (this.pictures - its.at > 1) this.blocked.cast(its.map, 0, l), (its.at = this.pictures);
        data.set(its.map, start);
      }
      else {
        if (!l.hung.map) this.blocked.cast((l.hung.map = new Uint8Array(size)), 0, l);
        data.set(l.hung.map, start);
      }
    }
    const [xs, zs] = ['x', 'z'].map((of) => this.lit.map((l) => l[of]));
    if (this.lit.length) this.around.value.set(Math.min(...xs) - FARTHEST, Math.min(...zs) - FARTHEST, Math.max(...xs) + FARTHEST, Math.max(...zs) + FARTHEST);
    else this.around.value.set(0, 0, 0, 0);
    if (this.lit.length) this.reach.needsUpdate = true;
  }
}

/** Where the town's lights are: [x, y, z, red, green, blue, how bright], one after another. drawn: numbers of the buildings left out. */
export function townLights({ buildings: b, roads }, drawn, heightAt) {
  const out = [];
  let seed = 4711;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = (x, y, z, [r, g, bl], bright) => out.push(x, y, z, r, g, bl, bright);
  for (let i = 0; i < b.count; i++) {
    if (drawn.has(i)) continue;
    const ground = heightAt(b.x[i], b.z[i]);
    if (b.tall[i] < TALL) {
      if (random() < 0.62) add(b.x[i], ground + b.tall[i] * 0.7 + 2, b.z[i], TOWN[random() < 0.75 ? 1 : 0], 0.25 + random() * 0.5);
      continue;
    }
    const [c, s] = [Math.cos(b.angle[i]), Math.sin(b.angle[i])];
    const many = Math.min(60, Math.round((b.long[i] + b.wide[i]) * b.tall[i] / 60));
    const sign = HOTEL[Math.floor(random() * HOTEL.length)];
    for (let k = 0; k < many; k++) {
      const long = random() < 0.5;
      const [u, v] = long ? [(random() - 0.5) * b.long[i], (random() < 0.5 ? -0.55 : 0.55) * b.wide[i]] : [(random() < 0.5 ? -0.55 : 0.55) * b.long[i], (random() - 0.5) * b.wide[i]];
      add(b.x[i] + u * c - v * s, ground + b.tall[i] * (0.1 + 0.9 * random()), b.z[i] + u * s + v * c, k % 6 ? TOWN[1] : sign, k % 6 ? 0.4 + random() * 0.4 : 1.4);
    }
  }
  for (const { width, line } of roads) {
    let left = APART * random();
    for (let k = 1; k < line.length; k++) {
      const [[ax, az], [bx, bz]] = [line[k - 1], line[k]];
      const long = Math.hypot(bx - ax, bz - az);
      for (; left < long; left += APART * (width > 9 ? 1 : 2.4)) {
        const [x, z] = [ax + ((bx - ax) * left) / long, az + ((bz - az) * left) / long];
        add(x, heightAt(x, z) + 8, z, TOWN[width > 9 ? 0 : random() < 0.6 ? 0 : 2], width > 9 ? 1.1 : 0.55);
      }
      left -= long;
    }
  }
  return Float32Array.from(out);
}

// Where lights overlap they add up toward white and never past it: these are screen colours by then, no longer amounts of light.
const ADDED = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

/** All those lights in one draw: each a dot no smaller than the screen can show. */
export function buildLights(lights, { survives, curve, night, clearness }) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  g.instanceCount = lights.length / 7;
  const list = new THREE.InstancedInterleavedBuffer(lights, 7);
  g.setAttribute('stands', new THREE.InterleavedBufferAttribute(list, 3, 0));
  g.setAttribute('shines', new THREE.InterleavedBufferAttribute(list, 4, 3));
  const shines = attribute('shines', 'vec4');
  const stands = attribute('stands', 'vec3');
  const flat = stands.xz.sub(cameraPosition.xz);
  const at = vec3(stands.x, stands.y.sub(dot(flat, flat).mul(curve)), stands.z);
  const away = at.sub(cameraPosition);
  const far = away.length();
  const right = normalize(cross(away, vec3(0, 1, 0)));
  const up = normalize(cross(right, away));
  const size = max(float(0.9), far.div(screenSize.y).mul(1.25));
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...ADDED });
  m.positionNode = at.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(size));
  const spot = varying(positionGeometry.xy, 'vTownLamp');
  // Further off it is fainter, though never as faint as it would really be.
  const colour = varying(shines.rgb.mul(shines.w).mul(min(float(5200).div(far), 1.6)).mul(survives(at)).mul(night.lamp).mul(clearness.mul(0.5).add(0.5)), 'vTownLampColour');
  m.colorNode = Fn(() => vec4(colour.mul(smoothstep(1, 0.15, spot.length())).mul(1.5), 1))();
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}
