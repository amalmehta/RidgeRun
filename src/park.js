// The markers round the jumps: dye on the snow, and flags. All invented; jumps.js has the jumps themselves.
import * as THREE from 'three/webgpu';
import { attribute, normalLocal, positionGeometry, varying } from 'three/tsl';
import { EDGE, HALF } from './jumps.js';
import { Shape, painted } from './painted.js';

const POLES = 1.5; // metres tall
const [ORANGE, BLUE, DARK] = [[0.75, 0.16, 0.02], [0.02, 0.13, 0.5], [0.05, 0.05, 0.06]];

/** What marks the jumps: a painted line along each lip, and flags at its ends and at the way in. */
export class Park {
  constructor({ jumps, entry }, heightAt) {
    Object.assign(this, { jumps, entry, heightAt });
  }

  build(light) {
    const s = new Shape();
    const { heightAt } = this;
    const flag = (x, z, [dx, dz], colour) => {
      const y = heightAt(x, z);
      s.bar([x, y - 0.4, z], [x, y + POLES, z], 0.018, DARK, 5);
      s.box([x + dx * 0.26, y + POLES - 0.2, z + dz * 0.26], [0.5, 0.34, 0.012], colour, new THREE.Matrix4().makeRotationY(-Math.atan2(dz, dx)));
    };
    for (const j of this.jumps) {
      const spot = (along, across) => [j.x + j.dx * along - j.dz * across, j.z + j.dz * along + j.dx * across];
      // Dye, in flat pieces that follow the snow.
      const patch = (from, to, side0, side1) => {
        const [p, q, r, t] = [[from, side0], [to, side0], [from, side1], [to, side1]].map(([a, c]) => {
          const [x, z] = spot(a, c);
          return [x, heightAt(x, z) + 0.025, z];
        });
        for (const corner of [p, q, r, q, t, r]) s.corner(corner, [0, 1, 0], BLUE);
      };
      for (let c = -HALF; c < HALF - 0.01; c += HALF / 6) patch(-0.32, -0.2, c, c + HALF / 6);
      for (const c of [-HALF, HALF]) for (let a = -j.long * 0.7; a < -0.4; a += 0.5) patch(a, Math.min(-0.2, a + 0.5), c - 0.05, c + 0.05);
      for (const c of [-1, 1]) flag(...spot(-0.4, c * (HALF + EDGE + 0.25)), [-j.dz * c, j.dx * c], ORANGE);
    }
    const { x, z, dx, dz } = this.entry;
    for (const c of [-1, 1]) flag(x + dx * 14 - dz * 3.4 * c, z + dz * 14 + dx * 3.4 * c, [-dz * c, dx * c], ORANGE);
    this.mesh = new THREE.Mesh(s.geometry(THREE.BufferGeometry), painted('Park', { place: positionGeometry, facing: normalLocal, colour: varying(attribute('paint', 'vec4'), 'vParkPaint').rgb, settles: 0 }, light));
    this.mesh.frustumCulled = false;
    return this.mesh;
  }
}
