// What stands in the park: boxes and rails, dye on the snow, and flags. All invented; jumps.js has the snow itself.
import * as THREE from 'three/webgpu';
import { attribute, normalLocal, positionGeometry, varying } from 'three/tsl';
import { EDGE, HALF, layRails } from './jumps.js';
import { Shape, painted } from './painted.js';

const POLES = 1.5; // metres tall
const [ORANGE, BLUE, DARK, STEEL, TOP] = [[0.75, 0.16, 0.02], [0.02, 0.13, 0.5], [0.05, 0.05, 0.06], [0.42, 0.44, 0.47], [0.72, 0.62, 0.08]];

/** A painted line along each lip, flags at its ends and at the way in, and what one slides along. */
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
    for (const r of layRails(this.jumps, heightAt)) {
      const at = (along, across, down = 0) => [r.x + r.dx * along - r.dz * across, r.from + r.climb * along - down, r.z + r.dz * along + r.dx * across];
      // Turned to its line, then tipped along the slope.
      const turn = new THREE.Matrix4().makeRotationY(Math.atan2(-r.dx, -r.dz)).multiply(new THREE.Matrix4().makeRotationX(Math.atan(r.climb)));
      const long = Math.hypot(r.long, r.long * r.climb);
      const box = (along, across, down, size, colour) => s.box(at(along, across, down), size, colour, turn);
      if (r.wide > 0.3) {
        box(r.long / 2, 0, 0.03, [r.wide, 0.05, long], TOP);
        for (const c of [-1, 1]) s.bar(at(0, (c * r.wide) / 2, 0.02), at(r.long, (c * r.wide) / 2, 0.02), 0.03, STEEL, 8);
        box(r.long / 2, 0, 0.3, [r.wide - 0.08, 0.5, long - 0.1], BLUE);
      } else {
        s.bar(at(0, 0, r.wide / 2), at(r.long, 0, r.wide / 2), r.wide / 2, TOP, 12);
        for (let a = 0.5; a < r.long; a += (r.long - 1) / 4 - 1e-6) {
          const [x, y, z] = at(a, 0, r.wide / 2);
          s.bar([x, heightAt(x, z) - 0.3, z], [x, y, z], 0.035, STEEL, 8);
        }
      }
    }
    const { x, z, dx, dz } = this.entry;
    for (const c of [-1, 1]) flag(x + dx * 14 - dz * 3.4 * c, z + dz * 14 + dx * 3.4 * c, [-dz * c, dx * c], ORANGE);
    this.mesh = new THREE.Mesh(s.geometry(THREE.BufferGeometry), painted('Park', { place: positionGeometry, facing: normalLocal, colour: varying(attribute('paint', 'vec4'), 'vParkPaint').rgb, settles: 0 }, light));
    this.mesh.frustumCulled = false;
    return this.mesh;
  }
}
