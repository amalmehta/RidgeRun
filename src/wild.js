// Ravens circling over the run, and snow the wind lifts off high crests. Where the crests are is real; the rest is invented.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cross, dot, max, mx_noise_float, normalLocal, normalize, positionGeometry, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { Shape, painted } from './painted.js';

const FLOCK = 10;
const AHEAD = 90; // metres in front of the rider the flock drifts toward
const ABOVE = 34; // metres over the snow
const DRIFT = 11; // metres per second at which it follows
const LOST = 500; // metres; further than this from the rider it starts anew, too far off to be seen
const GLIDE = 9.5; // metres per second round the circle
const BLACK = [0.012, 0.012, 0.015];
const GUST = 13; // metres per second
/** Crests, in scene metres, that stand against the sky as seen from Ridge Run and fall away on both sides of the usual wind. */
const CRESTS = [[498, -841], [486, -975], [394, -1066], [344, -1176], [270, -1230], [218, -1322], [114, -1438], [-241, -1649], [-239, -1916], [-600, -2150], [-377, -2163], [367, -2628], [157, 603], [349, 583], [-709, 366]];

/** Where bird i of the flock is at a time, round a middle: {x, y, z, heading, bank}. */
export function birdAt(i, time, { x, y, z }) {
  const wide = 12 + ((i * 7.3) % 17);
  const way = i % 3 ? 1 : -1;
  const turn = way * ((time * GLIDE) / wide) + i * 2.4;
  const drift = [Math.sin(time * 0.11 + i) * 9, Math.cos(time * 0.09 + i * 2) * 9];
  return {
    x: x + drift[0] + Math.cos(turn) * wide, y: y + ((i * 5.1) % 12) + Math.sin(time * 0.3 + i * 1.7) * 2.5, z: z + drift[1] + Math.sin(turn) * wide,
    heading: turn + (way > 0 ? Math.PI : 0), bank: way * Math.atan((GLIDE * GLIDE) / (wide * 9.81)),
  };
}

export class Wild {
  /** wind: [east, south] it blows toward. */
  constructor(heightAt, wind) {
    Object.assign(this, { heightAt, wind, now: uniform(0), hard: uniform(1) });
  }

  build(light) {
    const s = new Shape();
    s.ball([0, 0, 0], 0.085, BLACK, [0.9, 0.8, 2.3]).ball([0, 0.02, -0.21], 0.06, BLACK, [0.9, 0.9, 1.2]).bar([0, 0.015, -0.27], [0, 0, -0.34], 0.018, BLACK, 5, 0.004);
    s.box([0, 0, 0.27], [0.13, 0.012, 0.22], BLACK);
    for (const way of [-1, 1]) for (const [at, long, deep] of [[0.17, 0.2, 0.22], [0.36, 0.2, 0.2], [0.53, 0.18, 0.14]]) s.box([way * at, 0.02, at * 0.12 - 0.03], [long, 0.012, deep], BLACK);
    const g = s.geometry();
    g.instanceCount = FLOCK;
    this.places = ['place', 'stance'].map((label) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(FLOCK * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(label, a);
      return a;
    });
    const [at, stance] = [attribute('place', 'vec4'), attribute('stance', 'vec4')]; // x, y, z, heading; bank, own number
    // A few wingbeats, then a glide with the wings held a little up.
    const beating = smoothstep(0.1, 0.5, sin(this.now.mul(0.55).add(stance.y.mul(37))));
    const lift = sin(this.now.mul(stance.y.mul(4).add(19))).mul(beating).mul(0.5).add(0.13);
    const v = positionGeometry;
    const p = vec3(v.x, v.y.add(v.x.abs().mul(lift)), v.z);
    const turned = (q) => {
      const [c, si] = [stance.x.cos(), stance.x.sin()];
      const r = vec3(q.x.mul(c).sub(q.y.mul(si)), q.x.mul(si).add(q.y.mul(c)), q.z);
      return vec3(r.x.mul(at.w.cos()).sub(r.z.mul(at.w.sin())), r.y, r.x.mul(at.w.sin()).add(r.z.mul(at.w.cos())));
    };
    this.birds = new THREE.Mesh(g, painted('Raven', { place: turned(p).add(at.xyz), facing: turned(normalLocal), colour: vec3(...BLACK), settles: 0 }, light));
    this.birds.frustumCulled = false;

    const { toSun, sunlight, around, throughAir, curve, clearness } = light;
    const sheet = new THREE.InstancedBufferGeometry();
    sheet.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3));
    sheet.setIndex([0, 1, 2, 1, 3, 2]);
    const crests = CRESTS.flatMap(([x, z], i) => {
      const top = this.crest(x, z);
      return [-1, 0, 1].map((k) => {
        const [a, b] = [top[0] - this.wind[1] * k * 38, top[1] + this.wind[0] * k * 38];
        return [a, this.heightAt(a, b), b, (i * 0.37 + k * 0.21 + 1) % 1];
      });
    });
    sheet.setAttribute('crest', new THREE.InstancedBufferAttribute(new Float32Array(crests.flat()), 4));
    sheet.instanceCount = crests.length;
    const crest = attribute('crest', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false });
    const along = vec3(this.wind[0], 0.16, this.wind[1]);
    const toward = crest.xyz.sub(cameraPosition);
    const up = normalize(cross(along, cross(vec3(0, 1, 0).add(normalize(toward).mul(0.001)), along)));
    const long = crest.w.mul(110).add(190);
    const tall = crest.w.mul(24).add(40);
    const place = crest.xyz.add(along.mul(positionGeometry.x.sub(0.08).mul(long))).add(up.mul(positionGeometry.y.sub(0.06).mul(tall).mul(positionGeometry.x.mul(0.9).add(0.35))));
    m.positionNode = place.sub(vec3(0, dot(toward.xz, toward.xz).mul(curve), 0));
    const point = varying(m.positionNode, 'vPlumePoint');
    // Seen along the wind a sheet is only an edge, so there it fades.
    const across = varying(smoothstep(0.1, 0.45, dot(normalize(toward), vec3(-this.wind[1], 0, this.wind[0])).abs()), 'vPlumeAcross');
    const spot = varying(vec3(positionGeometry.xy, crest.w), 'vPlumeSpot');
    m.colorNode = Fn(() => {
      const blown = vec2(spot.x.mul(6).sub(this.now.mul(GUST / 40)), spot.y.mul(2.2)).add(spot.z.mul(91));
      const thick = mx_noise_float(blown).mul(0.9).add(mx_noise_float(blown.mul(2.7)).mul(0.5)).add(0.85);
      // It comes in gusts.
      const gust = smoothstep(-0.9, 0.4, sin(this.now.mul(0.35).sub(spot.x.mul(1.6)).add(spot.z.mul(40))));
      const edge = smoothstep(0, 0.15, spot.y).mul(smoothstep(1, 0.2, spot.y)).mul(smoothstep(0, 0.06, spot.x)).mul(smoothstep(1, 0.15, spot.x));
      const lit = sunlight.mul(max(toSun.y, 0).mul(0.5).add(0.25)).add(max(around(vec3(0, 1, 0)), 0)).mul(0.9).div(Math.PI);
      return vec4(throughAir(lit, point), thick.clamp(0, 1).mul(edge).mul(gust).mul(clearness).mul(across).mul(this.hard).mul(1.5).min(0.95));
    })();
    this.plumes = new THREE.Mesh(sheet, m);
    this.plumes.frustumCulled = false;
    this.plumes.renderOrder = 2;
    const group = new THREE.Group();
    group.add(this.birds, this.plumes);
    return group;
  }

  /** The highest spot across the wind's way near (x, z). */
  crest(x, z) {
    let best = [x, z];
    for (let d = -60; d <= 60; d += 6) {
      const spot = [x + this.wind[0] * d, z + this.wind[1] * d];
      if (this.heightAt(...spot) > this.heightAt(...best)) best = spot;
    }
    return best;
  }

  /** eye: {x, z, yaw}. calm: no birds or blowing snow, as in snowfall. hard: how hard it blows, 1 for an ordinary day. */
  step(dt, eye, calm, hard = 1) {
    this.hard.value = hard;
    this.now.value = (this.now.value + dt) % 7200;
    this.birds.visible = this.plumes.visible = !calm;
    if (calm) return;
    const { heightAt } = this;
    const want = [eye.x + Math.sin(eye.yaw) * AHEAD, eye.z - Math.cos(eye.yaw) * AHEAD];
    const over = (x, z) => heightAt(x, z) + ABOVE;
    if (!this.flock || Math.hypot(this.flock.x - eye.x, this.flock.z - eye.z) > LOST) {
      const from = this.flock ? 2.6 : 1;
      const [x, z] = [eye.x + (want[0] - eye.x) * from, eye.z + (want[1] - eye.z) * from];
      this.flock = { x, z, y: over(x, z) };
    }
    const { flock } = this;
    const far = Math.hypot(want[0] - flock.x, want[1] - flock.z);
    const go = Math.min(1, (Math.min(DRIFT, far * 0.1) * dt) / (far || 1));
    flock.x += (want[0] - flock.x) * go;
    flock.z += (want[1] - flock.z) * go;
    flock.y += (over(flock.x, flock.z) - flock.y) * Math.min(1, dt * 0.5);
    const [place, stance] = this.places;
    for (let i = 0; i < FLOCK; i++) {
      const b = birdAt(i, this.now.value, flock);
      place.array.set([b.x, b.y, b.z, b.heading], i * 4);
      stance.array.set([b.bank, (i * 0.61803) % 1, 0, 0], i * 4);
    }
    place.needsUpdate = stance.needsUpdate = true;
  }
}
