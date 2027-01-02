// The cloudy sky, painted on a dome. Looking properly into clouds, along every sight line and from each spot on toward the sun, is far too slow for every picture.
// But they hardly change from one second to the next, so a strip is painted each picture, and the sky only looks the result up.
// There are two domes: one shows while the other is painted, and then they trade places.
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, dot, float, fract, max, min, mix, positionGeometry, screenCoordinate, smoothstep, texture, texture3D, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';

const JUMPED = Math.cos(0.035); // how far round the sun can go before all of it is painted at once
const FAR = 400; // metres the eye can go before the next dome is hurried along, and
const TOO_FAR = 3000; // before all of it is painted at once
const HURRY = 12; // pictures it takes to paint then
const SLOWEST = 4; // seconds a dome takes to paint at most, when pictures come slowly
const TRADES = 1.6; // seconds in which one dome gives way to the other
const TOWARD_SUN = [35, 95, 210, 430]; // metres on toward the sun at which cloud is felt for, from each spot
const BILLOW = 64; // dots along each side of the block of billows
const BILLOWS = [[5, 0.6], [11, 0.27], [23, 0.13]]; // how many lie along it, and how much each size counts
const WIDE = 1150; // metres of sky the block covers before it repeats
const RAGGED = 0.34; // how deep billows eat into a cloud, on the scale of the clouds' map
const FINER = 4.3; // how much smaller they are the second time
const CURLS = 0.42; // and how much they count then
const THICK = 0.021; // the share of light lost per metre in the middle of a cloud
const GRAIN = 1.2; // dots to each side over which the shading is averaged
const LONGEST = 5200; // metres of a sight line that are looked through, low over the horizon

/** A block of round billows that joins up at opposite sides, 0 to 255. Stops for breath: each next() does a little more, and the last returns it. */
export function* billows(size, random) {
  const sum = new Float32Array(size ** 3);
  for (const [cells, much] of BILLOWS) {
    const one = new Float32Array(size ** 3);
    const wide = size / cells;
    for (let c = 0; c < cells; c++) {
      for (let b = 0; b < cells; b++) {
        for (let a = 0; a < cells; a++) {
          const [x, y, z] = [a, b, c].map((at) => (at + random()) * wide);
          for (let k = Math.ceil(z - wide); k < z + wide; k++)
            for (let j = Math.ceil(y - wide); j < y + wide; j++) {
              const off = ((k - z) ** 2 + (j - y) ** 2) / wide ** 2;
              if (off >= 1) continue;
              const row = (((k + size) % size) * size + ((j + size) % size)) * size;
              for (let i = Math.ceil(x - wide); i < x + wide; i++) {
                const high = 1 - off - ((i - x) / wide) ** 2;
                const at = row + ((i + size) % size);
                if (high > one[at]) one[at] = high;
              }
            }
        }
        if (b % Math.ceil(cells / 5) === 0) yield;
      }
    }
    for (let i = 0; i < one.length; i++) sum[i] += one[i] * much;
  }
  return Uint8Array.from(sum, (v) => v * 255);
}

export class Dome {
  /** wide: dots across it. looks: along each sight line. parts: pictures it takes to paint. */
  constructor({ wide, looks, parts }) {
    Object.assign(this, { wide, looks, parts, front: 0, part: null });
    const block = (this.block = new THREE.Data3DTexture(new Uint8Array(1), 1, 1, 1));
    Object.assign(block, { format: THREE.RedFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
    this.targets = [0, 1].map(() => new THREE.RenderTarget(wide, wide, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
    // Where the eye was, and how far the clouds had come, when each was painted.
    this.eyes = [0, 1].map(() => uniform(new THREE.Vector3()));
    this.shifts = [0, 1].map(() => uniform(new THREE.Vector2()));
    this.second = uniform(0);
    this.painting = { eye: uniform(new THREE.Vector3()), shift: uniform(new THREE.Vector2()), least: uniform(1), toSun: uniform(new THREE.Vector3(0, 1, 0)), from: uniform(0), to: uniform(1) };
  }

  /** map: the clouds' map. high, deep, domes, tile: as in clouds.js. */
  build({ map, high, deep, domes, tile }) {
    const { eye, shift, least, toSun, from, to } = this.painting;
    Object.assign(this, { high });
    /** How far inside a cloud a spot is, before billows eat into it: over 0 is in. xz: on the clouds' map, in metres. up: 0 at a cloud's foot, 1 as high as they get. */
    const within = (xz, up) => texture(map, xz.div(tile)).level(0).r.sub(least).sub(up.max(0).pow(1.6).mul(domes));
    const billow = (xz, up) => texture3D(this.block, vec3(xz.x, up.mul(deep), xz.y).div(WIDE)).level(0).r;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false });
    const spot = vec2(positionGeometry.x, mix(from, to, positionGeometry.y).mul(2).sub(1));
    m.vertexNode = vec4(spot.x, spot.y.negate(), 0, 1);
    const at = varying(spot, 'vDome');
    m.fragmentNode = Fn(() => {
      const out = vec4(0).toVar(); // light from all round, light from the sun, nothing, and how much is covered
      const r = dot(at, at).toVar();
      If(r.lessThan(0.985), () => {
        const d = vec3(at.x.mul(2), r.oneMinus(), at.y.mul(2)).div(r.add(1)).toVar();
        const start = float(high).sub(eye.y).div(d.y).toVar();
        const long = min(float(deep).div(d.y), LONGEST).toVar();
        const step = long.div(this.looks).toVar();
        // Each dot starts a little further on than the next, or the looks would show as layers.
        const jitter = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
        const clear = float(1).toVar();
        const near = max(dot(d, toSun), 0).toVar();
        // Light goes on through a cloud more than it turns back, so that edges before the sun gleam.
        const ahead = near.pow(6).mul(0.5).add(near.pow(48).mul(1.6)).add(0.62).toVar();
        Loop(this.looks, ({ i }) => {
          If(clear.greaterThan(0.015), () => {
            const t = start.add(float(i).add(jitter).mul(step)).toVar();
            const xz = eye.xz.add(d.xz.mul(t)).sub(shift).toVar();
            const up = eye.y.add(d.y.mul(t)).sub(high).div(deep).toVar();
            const deepIn = within(xz, up).toVar();
            If(deepIn.greaterThan(0), () => {
              // The same billows again, much smaller, for the curls along an edge.
              const curls = billow(xz.mul(FINER).add(37), up.mul(FINER)).oneMinus().mul(CURLS);
              const eaten = billow(xz, up).oneMinus().add(curls).mul(RAGGED).mul(mix(float(0.55), float(1), up.mul(3).min(1)));
              const dense = smoothstep(0, 0.1, deepIn.sub(eaten.mul(smoothstep(0.5, 0.05, deepIn)))).mul(smoothstep(0, 0.05, up)).toVar();
              If(dense.greaterThan(0.01), () => {
                const passed = float(0).toVar();
                TOWARD_SUN.forEach((far, k) => {
                  const wide = far - (TOWARD_SUN[k - 1] ?? 0);
                  const on = xz.add(toSun.xz.mul(far)).toVar();
                  const over = up.add(toSun.y.mul(far / deep)).toVar();
                  const there = within(on, over);
                  const bitten = k < 2 ? billow(on, over).oneMinus().mul(RAGGED * 0.8) : 0.1;
                  passed.addAssign(smoothstep(0, 0.16, there.sub(bitten)).mul(smoothstep(0, 0.05, over)).mul(wide));
                });
                // Light that has been scattered many times gets further in than light that goes straight.
                const direct = passed.mul(-THICK * 0.55).exp().mul(0.72).add(passed.mul(-THICK * 0.11).exp().mul(0.28));
                // The foot of a tall cloud gets less than that of a thin one.
                const around = mix(mix(float(0.66), float(0.3), smoothstep(0, 0.42, deepIn.add(curls.mul(0.12)))), float(0.78), smoothstep(0, 0.75, up)).mul(mix(float(1), float(0.85), dense));
                const stops = dense.mul(step).mul(-THICK).exp().oneMinus().mul(clear).toVar();
                out.r.addAssign(stops.mul(around));
                out.g.addAssign(stops.mul(direct).mul(ahead));
                out.a.addAssign(stops);
                clear.subAssign(stops);
              });
            });
          });
        });
        // Far off they thin out into the haze.
        out.mulAssign(smoothstep(0.03, 0.15, d.y));
      });
      return out;
    })();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    this.scene = new THREE.Scene().add(mesh);
    this.camera = new THREE.OrthographicCamera();
    return this;
  }

  /** What shows in a direction: light from all round, light from the sun, and how much is covered, all as shares. eye: where from. shift: how far the clouds have come. */
  look(d, eye, shift) {
    const one = (k) => {
      // Where the sight line meets the clouds' feet now, and in which direction that was when this was painted.
      const far = float(this.high).sub(eye.y).div(max(d.y, 0.02));
      const was = eye.xz.add(d.xz.mul(far)).sub(shift).add(this.shifts[k]).sub(this.eyes[k].xz);
      const way = vec3(was.x, float(this.high).sub(this.eyes[k].y), was.y).normalize();
      const uv = way.xz.div(way.y.add(1)).mul(0.5).add(0.5);
      const sees = (x, y) => texture(this.targets[k].texture, uv.add(vec2(x, y).div(this.wide))).level(0);
      // The staggered starts leave a grain in the shading. Averaged over a few dots it goes, while how much is covered stays sharp.
      const sharp = sees(0, 0).toVar();
      const soft = sees(GRAIN, GRAIN / 3).add(sees(-GRAIN / 3, GRAIN)).add(sees(-GRAIN, -GRAIN / 3)).add(sees(GRAIN / 3, -GRAIN)).toVar();
      return vec4(soft.rgb.mul(sharp.a.div(soft.a.max(0.004))), sharp.a);
    };
    return Fn(() => {
      const shows = vec4(0).toVar();
      If(this.second.lessThan(1), () => shows.assign(one(0)));
      If(this.second.greaterThan(0), () => shows.assign(mix(shows, one(1), this.second)));
      return shows;
    })();
  }

  /** The graphics card's program for painting, made ahead of time. */
  async ready(renderer) {
    renderer.setRenderTarget(this.targets[0]);
    const ready = renderer.compileAsync(this.scene, this.camera); // it lists what to do before it first waits
    renderer.setRenderTarget(null);
    await ready;
  }

  /** Call once a picture. now: {eye, shift, least, toSun}. whole: paint all of it at once, as the sky has changed altogether. */
  step(renderer, dt, now, whole) {
    const { parts, front } = this;
    // The sun or the eye has jumped, rather than moved on.
    const gone = Math.hypot(now.eye.x - this.eyes[front].value.x, now.eye.z - this.eyes[front].value.z);
    if (whole || this.lit?.dot(now.toSun) < JUMPED || gone > TOO_FAR) {
      this.begin(now, front);
      this.paint(renderer, this.targets[front], 0, 1);
      this.second.value = front;
      this.part = null;
      return;
    }
    const back = 1 - front;
    if (!this.part) {
      this.begin(now, back);
      this.part = { done: 0, shown: 0 };
    }
    const { part } = this;
    const hurried = gone > FAR;
    if (part.done < parts) {
      const from = part.done;
      part.done = Math.min(parts, from + Math.ceil(Math.max(1, hurried ? parts / HURRY : 0, (parts * dt) / SLOWEST)));
      return this.paint(renderer, this.targets[back], from / parts, part.done / parts);
    }
    part.shown = Math.min(1, part.shown + (dt / TRADES) * (hurried ? 5 : 1));
    this.second.value = back ? part.shown : 1 - part.shown;
    if (part.shown === 1) [this.front, this.part] = [back, null];
  }

  begin({ eye, shift, least, toSun }, k) {
    const { painting: p } = this;
    p.eye.value.copy(eye);
    p.shift.value.copy(shift);
    p.least.value = least;
    p.toSun.value.copy(toSun);
    this.lit = (this.lit ?? new THREE.Vector3()).copy(toSun);
    this.eyes[k].value.copy(eye);
    this.shifts[k].value.copy(shift);
  }

  paint(renderer, target, from, to) {
    this.painting.from.value = from;
    this.painting.to.value = to;
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
    renderer.autoClear = autoClear;
  }

  /** Put the billows in, once they are worked out. */
  fill(data) {
    const { block } = this;
    block.dispose();
    Object.assign(block.image, { data, width: BILLOW, height: BILLOW, depth: BILLOW });
    block.needsUpdate = true;
  }
}
Dome.BILLOW = BILLOW;
