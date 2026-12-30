// A snow groomer at work beside the run toward sunset, when real ones start. All of it is invented; it keeps to a lane
// clear of the ride, the gates, the jumps, the trees and everyone else.
import * as THREE from 'three/webgpu';
import { attribute, normalLocal, positionGeometry, select, uniform, varying, vec3, vec4 } from 'three/tsl';
import { Shape, painted } from './painted.js';
import { curveThrough, resample, wrap } from './path.js';
import { shadowStrip } from './shadows.js';
import { CLEAR, openStretch, skiDown } from './skiers.js';

const SPEED = 3.2; // metres per second; about 11 km/h, a usual working speed
const [SHORTEST, LONGEST] = [70, 260]; // metres of lane
const HALF = 2.5; // metres from its middle to the end of its blade
const TURNS = 0.5; // radians per second on the spot
const SIDES = [10, -10, 13, -13, 16, -16, 20, -20]; // metres from the middle of the run, tried in turn
export const KEEP_OFF = CLEAR + HALF; // metres from its middle that the ride has to stay
const [RED, DARK, GLASS, GREY] = [[0.42, 0.03, 0.02], [0.03, 0.03, 0.035], [0.05, 0.08, 0.1], [0.24, 0.25, 0.26]];
const LAMP = [1, 0.86, 0.6, 1];
const BEACON = [1, 0.3, 0.02, 2];

/** Drawn facing -z, its tracks at the origin's height. */
function machine() {
  const s = new Shape();
  for (const way of [-1, 1]) {
    s.box([way * 1.35, 0.42, 0], [1.1, 0.55, 3.7], DARK);
    for (const end of [-1.85, 1.85]) s.bar([way * 1.9, 0.43, end], [way * 0.8, 0.43, end], 0.28, DARK, 12);
    for (let z = -1.7; z < 1.9; z += 0.34) s.box([way * 1.35, 0.72, z], [1.14, 0.05, 0.08], GREY);
  }
  s.box([0, 1.05, 0.3], [2.3, 0.6, 3.3], RED).box([0, 1.5, 1.25], [2.2, 0.5, 1.4], RED);
  s.box([0, 1.95, -0.45], [1.9, 1.25, 1.6], GLASS).box([0, 2.62, -0.4], [2, 0.1, 1.8], RED);
  for (const x of [-0.95, 0.95]) for (const z of [-1.25, 0.35]) s.box([x, 1.95, z], [0.08, 1.3, 0.08], RED);
  // A blade in front, and a tiller dragged behind that leaves the snow combed.
  s.box([0, 0.62, -2.75], [2 * HALF, 0.95, 0.12], GREY, new THREE.Matrix4().makeRotationX(-0.2)).bar([-0.6, 0.7, -1.7], [-0.6, 0.6, -2.7], 0.08, DARK).bar([0.6, 0.7, -1.7], [0.6, 0.6, -2.7], 0.08, DARK);
  s.box([0, 0.4, 2.75], [4.6, 0.45, 0.7], GREY).box([0, 0.12, 3.25], [4.6, 0.06, 0.7], DARK).bar([0, 0.8, 1.8], [0, 0.5, 2.7], 0.1, DARK);
  for (const x of [-0.8, -0.3, 0.3, 0.8]) s.ball([x, 2.72, -1.3], 0.1, LAMP, [1.2, 0.8, 0.6]);
  for (const x of [-0.7, 0.7]) s.ball([x, 2.72, 0.5], 0.09, LAMP, [1.2, 0.8, 0.6]);
  s.ball([0, 2.78, 0.1], 0.1, BEACON);
  return s;
}

export class Groomer {
  /** usual: the run it grooms when no other is given. open(x, z): whether a spot is free of trees and buildings. */
  constructor(usual, heightAt, near, open) {
    Object.assign(this, { usual, heightAt, near, open, lane: [], working: false, turn: uniform(new THREE.Matrix4()), at: uniform(new THREE.Vector3()), flash: uniform(0), clock: 0 });
  }

  /** Pick a lane beside a run, clear of taken(x, z). Returns its points, for others to keep off. */
  setOut(line, taken) {
    const even = resample(curveThrough(line), 2);
    const free = (x, z) => this.near.inset(x, z) > 20 && !taken(x, z) && this.open(x, z);
    let best = [];
    for (const side of SIDES) {
      const track = skiDown(even, side, 0, 1e6, 0);
      const wide = track.map(([x, z], i) => {
        const [a, b] = [track[Math.max(0, i - 1)], track[Math.min(track.length - 1, i + 1)]];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [nx, nz] = [-(b[1] - a[1]) / long, (b[0] - a[0]) / long];
        return [-HALF, -HALF / 2, 0, HALF / 2, HALF].every((k) => free(x + nx * k, z + nz * k));
      });
      const found = openStretch(track.map((p, i) => [p, wide[i]]), (_, ok) => ok).map(([p]) => p);
      if (found.length > best.length) best = found;
      if (best.length > LONGEST) break;
    }
    const spare = Math.max(0, best.length - LONGEST) >> 1;
    this.lane = best.length < SHORTEST ? [] : best.slice(spare, spare + LONGEST);
    [this.s, this.way] = [this.lane.length * 0.4, 1];
    this.heading = this.lane.length ? this.bearing() : 0;
    return this.lane;
  }

  /** Which way the lane goes here, the way it is being driven. */
  bearing() {
    const { lane, s, way } = this;
    const k = Math.min(lane.length - 3, Math.max(2, Math.floor(s)));
    const [a, b] = way > 0 ? [lane[k - 2], lane[k + 2]] : [lane[k + 2], lane[k - 2]];
    return Math.atan2(b[0] - a[0], -(b[1] - a[1]));
  }

  build(light) {
    const paint = varying(attribute('paint', 'vec4'), 'vGroomerPaint');
    const lamps = select(paint.w.lessThan(0.5), vec3(0), select(paint.w.lessThan(1.5), paint.rgb.mul(9), paint.rgb.mul(this.flash).mul(14)));
    const body = new THREE.Mesh(machine().geometry(THREE.BufferGeometry), painted('Groomer', {
      place: this.turn.mul(vec4(positionGeometry, 1)).xyz, facing: this.turn.mul(vec4(normalLocal, 0)).xyz, colour: paint.rgb, settles: 0.4, glow: lamps.mul(light.night.bulbs),
    }, light));
    const [a, b, c, d] = [[0, 0.75, -1.9], [0, 0.75, 2.4], [0, 1.9, -0.6], [0, 1.6, 1.2]].map((p) => this.turn.mul(vec4(...p, 0)).xyz);
    const shadow = shadowStrip('GroomerShadow', { at: this.at, joints: [a, b, c, d], sticks: [[0, 1, 1.2], [2, 3, 0.95]], tall: 2.9, wide: 5 }, light, THREE.BufferGeometry);
    this.group = new THREE.Group();
    this.group.add(body, shadow);
    this.group.visible = false;
    body.frustumCulled = false;
    return this.group;
  }

  get out() {
    return this.working && this.lane.length > 0;
  }

  /** For a skier to run into: three rounds, blade to tiller. */
  get solids() {
    if (!this.out) return [];
    const { x, y, z } = this.at.value;
    return [-1.7, 0.2, 2.2].map((k) => ({ x: x + Math.sin(this.heading) * -k, y, z: z + Math.cos(this.heading) * k, room: 2.9 }));
  }

  /** rider, optional: it stops for one close ahead. */
  step(dt, rider) {
    this.group.visible = this.out;
    if (!this.out) return;
    this.clock += dt;
    this.flash.value = Math.max(0, Math.sin(this.clock * 7)) ** 4;
    const { lane, heightAt } = this;
    const off = wrap(this.bearing() - this.heading);
    const [sin, cos] = [Math.sin(this.heading), -Math.cos(this.heading)];
    const { x: wasX, z: wasZ } = this.at.value;
    const [rx, rz] = rider ? [rider.x - wasX, rider.z - wasZ] : [0, 0];
    const waits = rider && rx * sin + rz * cos > 0 && rx * sin + rz * cos < 14 && Math.abs(rx * cos - rz * sin) < 4;
    if (Math.abs(off) > 0.35) this.heading = wrap(this.heading + Math.sign(off) * Math.min(Math.abs(off), TURNS * dt));
    else {
      this.heading = wrap(this.heading + off * Math.min(1, dt * 1.5));
      if (!waits) this.s += this.way * SPEED * dt;
      if (this.s > lane.length - 4 || this.s < 3) {
        this.s = Math.min(lane.length - 4, Math.max(3, this.s));
        this.way = -this.way;
      }
    }
    const k = Math.min(lane.length - 2, Math.floor(this.s));
    const f = this.s - k;
    const [x, z] = [0, 1].map((c) => lane[k][c] + (lane[k + 1][c] - lane[k][c]) * f);
    const [dx, dz] = [Math.sin(this.heading), -Math.cos(this.heading)];
    const [front, back] = [heightAt(x + dx * 1.8, z + dz * 1.8), heightAt(x - dx * 1.8, z - dz * 1.8)];
    const [right, left] = [heightAt(x - dz * 1.4, z + dx * 1.4), heightAt(x + dz * 1.4, z - dx * 1.4)];
    this.at.value.set(x, (front + back + left + right) / 4 - 0.22, z);
    const ahead = new THREE.Vector3(dx * 3.6, front - back, dz * 3.6).normalize();
    const over = new THREE.Vector3(-dz * 2.8, right - left, dx * 2.8);
    const up = over.cross(ahead).normalize();
    const side = new THREE.Vector3().crossVectors(ahead, up);
    this.turn.value.makeBasis(side, up, ahead.clone().negate()).setPosition(this.at.value);
  }
}
