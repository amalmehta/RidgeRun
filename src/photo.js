// The camera of the photo mode: it flies freely while everything else stands still, within limits that keep rough far-off detail out of sight.
const RAD = Math.PI / 180;
export const ZOOM = [1, 6];
const LEASH = 400; // metres it may go from where it started
const LOW = 0.5; // metres over the snow
const HIGH = 250;
const EDGE = 60; // metres in from the edge of the detailed snow
const PACE = 9; // metres per second near the snow; it goes faster higher up
const STEEPEST = 85 * RAD;
const BACK = 5.5; // metres behind the skier it starts from, if it was in their eyes
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class FreeCamera {
  /** from: the camera so far, {x, y, z, yaw, pitch, zoom}. heightAt: the snow. inset(x, z): metres in from the edge of the detailed snow. own: whether it looked through the skier's eyes. */
  constructor(from, { heightAt, inset, own = false }) {
    Object.assign(this, { heightAt, inset, x: from.x, y: from.y, z: from.z, yaw: from.yaw, pitch: from.pitch, roll: 0, zoom: from.zoom ?? 1, vx: 0, vy: 0, vz: 0 });
    this.home = [from.x, from.z];
    if (own) this.move(-Math.sin(from.yaw) * BACK, 0.6, Math.cos(from.yaw) * BACK);
  }

  turn(yaw, pitch) {
    this.yaw += yaw / this.zoom;
    this.pitch = clamp(this.pitch + pitch / this.zoom, -STEEPEST, STEEPEST);
  }

  magnify(by) {
    this.zoom = clamp(this.zoom * by, ...ZOOM);
  }

  /** As far that way as it may go. */
  move(dx, dy, dz) {
    const can = (x, z) => this.inset(x, z) > EDGE && Math.hypot(x - this.home[0], z - this.home[1]) < LEASH;
    const free = !can(this.x, this.z); // started outside, from a lift, say: then anywhere that is nearer
    const may = (x, z) => can(x, z) || (free && Math.hypot(x - this.home[0], z - this.home[1]) < EDGE);
    if (may(this.x + dx, this.z + dz)) [this.x, this.z] = [this.x + dx, this.z + dz];
    else if (may(this.x + dx, this.z)) this.x += dx;
    else if (may(this.x, this.z + dz)) this.z += dz;
    const ground = this.heightAt(this.x, this.z);
    this.y = clamp(this.y + dy, ground + LOW, Math.max(ground + HIGH, this.y));
  }

  /** ahead, right, up: -1 to 1 each. fast: whether to hurry. */
  step(dt, { ahead = 0, right = 0, up = 0, fast = false } = {}) {
    const pace = (PACE + clamp(this.y - this.heightAt(this.x, this.z), 0, 120) * 0.35) * (fast ? 3.5 : 1);
    const [s, c, level] = [Math.sin(this.yaw), Math.cos(this.yaw), Math.cos(this.pitch)];
    const wanted = [(s * level * ahead + c * right) * pace, (Math.sin(this.pitch) * ahead + up) * pace, (-c * level * ahead + s * right) * pace];
    const eased = 1 - Math.exp(-dt / 0.12);
    this.vx += (wanted[0] - this.vx) * eased;
    this.vy += (wanted[1] - this.vy) * eased;
    this.vz += (wanted[2] - this.vz) * eased;
    if (Math.hypot(this.vx, this.vy, this.vz) > 0.01) this.move(this.vx * dt, this.vy * dt, this.vz * dt);
  }
}
