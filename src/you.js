// One skier at a time: yourself seen from outside, and the see-through ghost of your best run. Their looks are invented.
import * as THREE from 'three/webgpu';
import { cameraPosition, normalize, positionGeometry, smoothstep, uniform, varying, vec3 } from 'three/tsl';
import { painted } from './painted.js';
import { wrap } from './path.js';
import { boarder, figure, people, putPerson, standing } from './people.js';

const LOOKS = 0.152; // the number that gives the blue jacket and red skis seen from inside
const GHOST = [0.3, 0.62, 1.1];
export const BROADSIDE = 1.15; // radians a braking snowboard turns across the way it goes, heels uphill
const THICK = 0.62; // how solid a ghost looks

export class You {
  /** ghost: see-through, all one colour. */
  constructor(heightAt, ghost = false) {
    Object.assign(this, { heightAt, ghost, off: 0, tuck: 0, pitch: 0, bank: 0, brake: 0, sway: 0, up: 0, over: 0, landed: 1, board: false });
  }

  build(light) {
    const shapes = [figure(), boarder()];
    this.pose = [0, 1, 2].map(() => uniform(new THREE.Vector4())); // place, stance and style
    this.grab = uniform(0);
    const group = new THREE.Group();
    this.sorts = shapes.map(() => new THREE.Group()); // on skis, and on a board
    group.add(...this.sorts);
    if (!this.ghost) {
      this.bodies = shapes.map((shape) => people(shape, 1, light));
      this.bodies.forEach((mesh, k) => this.sorts[k].add(mesh));
    } else {
      const [at, stance, style] = this.pose;
      const worn = standing('Ghost', at, stance, style, this.grab);
      const bodies = shapes.map((shape) => shape.geometry(THREE.BufferGeometry));
      const add = (material, order) => bodies.forEach((g, k) => {
        const mesh = new THREE.Mesh(g, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        this.sorts[k].add(mesh);
      });
      // Only the nearest surface shows, not the insides: depth goes first, a hair behind, then the colour.
      const depth = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, colorWrite: false, transparent: true });
      depth.positionNode = worn.place.add(normalize(worn.place.sub(cameraPosition)).mul(0.012));
      add(depth, 3);
      const m = painted('Ghost', { ...worn, colour: vec3(...GHOST), settles: 0 }, light);
      Object.assign(m, { transparent: true, forceSinglePass: true, depthWrite: false });
      // It thins out toward the skis, and as you ski into it.
      const near = varying(smoothstep(1, 3.5, worn.place.sub(cameraPosition).length()), 'vGhostNear');
      m.opacityNode = varying(smoothstep(-0.4, 1.1, positionGeometry.y), 'vGhostTall').mul(near).mul(THICK);
      add(m, 4);
    }
    group.visible = false; // until there is somebody to show
    this.group = group;
    return group;
  }

  /**
   * body: {x, z, heading, speed, edge}, and optionally feet (their height), air, lying (signed, by side), brake, grab, holds (which grab, as in free.js) and board;
   * null for nobody. seen: whether to draw the figure. shadows, optional: where to put its shadow, seen or not.
   */
  show(body, dt, { seen = true, shadows = null } = {}) {
    if (!this.group) return; // not made yet
    this.group.visible = Boolean(body) && seen;
    if (!body) return;
    const { heightAt } = this;
    const { x, z, heading, speed, edge, feet, air = 0, lying = 0, brake = 0, grab = 0, holds = 1, going = heading, board = false, set = 0, light = 0 } = body;
    this.sorts.forEach((sort, k) => (sort.visible = board === Boolean(k)));
    this.brake += (brake - this.brake) * Math.min(1, dt * 6);
    const slip = board ? this.brake * BROADSIDE : 0;
    const faces = heading + slip;
    const [dx, dz] = [Math.sin(faces) * 0.8, -Math.cos(faces) * 0.8];
    const [front, back] = [heightAt(x + dx, z + dz), heightAt(x - dx, z - dz)];
    const moving = Math.min(1, speed / 8);
    const lofted = air > 0.15;
    // Every movement runs into the next: nothing about the pose jumps.
    const toward = (from, to, rate) => from + (to - from) * (rate === Infinity ? 1 : Math.min(1, dt * rate));
    this.bank = toward(this.bank, Math.atan(edge * (0.66 + 0.22 * set)) * moving * (lofted ? 0.25 : 1), 11);
    const { bank } = this;
    // The shoulders stay behind as the skis come round.
    this.off += (bank * 1.6 - this.off) * Math.min(1, dt * 3);
    const flat = Math.abs(lying);
    const upright = 1 - flat;
    // In the air the knees come up, and one keeps the slope one left at, easing toward level, whichever way one spins.
    this.tuck += ((lofted ? 1 : 0) - this.tuck) * Math.min(1, dt * 7);
    const off = lofted ? wrap(heading - going) : 0;
    this.landed = lofted ? 0 : Math.min(1, this.landed + dt * 4);
    this.pitch = lofted ? this.pitch * Math.exp(-dt * 1.5) : toward(this.pitch, Math.atan2(front - back, 1.6), this.landed === 1 ? Infinity : 14 + 30 * this.landed);
    const [nose, tilt] = [this.pitch * Math.cos(off), this.pitch * Math.sin(off)];
    // One grab for the tail brings the tips up; the biggest lays one over.
    this.up = toward(this.up, holds === 2 ? 0.45 * grab : 0, 9);
    this.over = toward(this.over, holds === 3 ? 0.5 * grab : 0, 9);
    const { up, over } = this;
    this.sway = toward(this.sway, Math.max(-1, Math.min(1, this.off * 2.2)) * moving, 8);
    // Fallen, one lies along the snow, whichever way it slopes.
    const across = flat ? Math.atan2(heightAt(x - dz * 1.25, z + dx * 1.25) - heightAt(x + dz * 1.25, z - dx * 1.25), 2) : 0;
    this.pose[0].value.set(x, (air > 0 ? Math.max(feet, (front + back) / 2) : (front + back) / 2) - 0.1 * flat, z, faces);
    this.pose[1].value.set(nose + up, (bank + tilt + over + slip * 0.16 * moving) * upright + (lying * Math.PI) / 2 - across * flat, LOOKS, 1);
    this.pose[2].value.set((0.14 + 0.24 * moving + Math.abs(bank) * 0.8 + this.brake * 0.3 + this.tuck * 0.35 + grab * 0.35 + (set * 0.1 - light * 0.16) * moving) * upright, board ? 0 : this.brake * 0.12 * (1 - Math.abs(edge)) * upright, (board ? slip * 0.45 : this.off * 0.55) * upright, board ? 0 : this.sway);
    this.grab.value = grab * upright;
    const [place, stance, style] = this.pose.map((p) => p.value.toArray());
    this.bodies?.forEach((mesh) => {
      putPerson(mesh, 0, { place, stance, style });
      mesh.userData.grab = this.grab.value;
    });
    shadows?.put(place, stance, style, { grab: grab * upright, board, own: true });
  }
}
