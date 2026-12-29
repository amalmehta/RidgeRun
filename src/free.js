// Skiing under your own steam: slope, speed, edges and air, worked out step by step from the shape of the snow.
// The forces are ordinary physics; the grip, drag and turning numbers are set by feel, not measured.
import { EYE, wrap } from './path.js';

const GRAVITY = 9.81;
const GLIDE = 0.045; // share of one's weight lost to skis rubbing on snow
const DRAG = 0.0042; // slowing per (metre per second) squared, standing
const TUCKED = 0.0026; // and crouched
const GRIP = 11; // metres per second squared an edge can hold sideways before it skids
const CARVE = 7.5; // metres per second squared of turning the steering asks for
const PIVOT = 1.5; // radians per second, the quickest turn at low speed
const BRAKE = 4.8; // metres per second squared
const POLE = 1.7; // metres per second squared from pushing with the poles
const POLING = 4; // metres per second above which poles no longer help
const ABSORB = 0.22; // metres the legs reach down into a dip without losing the snow
const THUMP = 0.035; // share of the speed lost for each metre per second a landing knocks one upward, past the first bit
const SOFT = 0.35; // metres per second
const STEP = 1 / 120; // seconds
export const MARGIN = 45; // metres inside the edge of the detailed snow at which the skiing stops
const BODY = 0.45; // metres round a skier
const CRASH = 6.5; // metres per second into something solid that knocks one over
const SLAM = 8.5; // metres per second down onto the snow that does
const DOWN = 1.7; // seconds spent in the snow
const UP = 1.1; // seconds getting up again
/** How the skis answer: turning force, quickest turn, and seconds to get onto an edge. A relaxed skier never falls. */
export const FEEL = { relaxed: { carve: 0.72, pivot: 0.75, lag: 0.24, falls: false }, balanced: { carve: 1, pivot: 1, lag: 0.16, falls: true }, lively: { carve: 1.3, pivot: 1.35, lag: 0.1, falls: true } };

/** Everything solid a skier can run into, looked up by place. trees: hidden ones don't count. posts: [{x, z, room}]. boxes: [{x, z, angle, long, wide}]. */
export function solids(trees, posts, boxes) {
  const size = 12;
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  const add = (thing, reach) => {
    for (let i = Math.floor((thing.x - reach) / size); i <= Math.floor((thing.x + reach) / size); i++)
      for (let j = Math.floor((thing.z - reach) / size); j <= Math.floor((thing.z + reach) / size); j++) {
        const k = key(i, j);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(thing);
      }
  };
  for (let t = 0; t < trees.count; t++) if (trees.tall[t] > 2) add({ x: trees.x[t], z: trees.z[t], room: 0.12 + trees.tall[t] * 0.012 + BODY, tree: t }, 1.5);
  for (const p of posts) add({ x: p.x, z: p.z, room: p.room + BODY }, p.room + 1);
  for (const b of boxes) add({ ...b, c: Math.cos(b.angle), s: Math.sin(b.angle) }, Math.hypot(b.long, b.wide) / 2 + 1);
  /** What (x, z) is inside of: how deep, and the way out. */
  return (x, z) => {
    const out = [];
    for (const o of cells.get(key(Math.floor(x / size), Math.floor(z / size))) ?? []) {
      const [dx, dz] = [x - o.x, z - o.z];
      if (o.room) {
        if (o.tree !== undefined && trees.hidden?.[o.tree]) continue;
        const far = Math.hypot(dx, dz);
        if (far < o.room) out.push({ deep: o.room - far, nx: far ? dx / far : 1, nz: far ? dz / far : 0 });
        continue;
      }
      const [u, v] = [dx * o.c + dz * o.s, dz * o.c - dx * o.s];
      const [a, b] = [o.long / 2 + BODY - Math.abs(u), o.wide / 2 + BODY - Math.abs(v)];
      if (a <= 0 || b <= 0) continue;
      const [nu, nv] = a < b ? [Math.sign(u) || 1, 0] : [0, Math.sign(v) || 1];
      out.push({ deep: Math.min(a, b), nx: nu * o.c - nv * o.s, nz: nu * o.s + nv * o.c });
    }
    return out;
  };
}

export class FreeSki {
  /** heightAt(x, z): the snow. touching(x, z): from solids(). inset(x, z): metres in from the edge of the detailed snow. */
  constructor(heightAt, touching, inset) {
    Object.assign(this, { heightAt, touching, inset, feel: FEEL.balanced });
    this.start(0, 0, 0, 0);
  }

  /** Stand at (x, z) facing `heading` (clockwise from north), already moving at `speed`. */
  start(x, z, heading, speed = 0) {
    const y = this.heightAt(x, z);
    Object.assign(this, { x, z, y, heading, vx: Math.sin(heading) * speed, vz: -Math.cos(heading) * speed, vy: 0, edge: 0, skid: 0, air: 0, hit: 0, thump: 0, fallen: 0, side: 1, atEdge: false, left: 0 });
    this.vy = this.climb(this.vx, this.vz);
    this.eye = y + EYE;
    this.eyeSpeed = this.sinking = this.vy;
    this.pitch = this.ahead();
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  /** How far over one is, 0 standing to 1 lying in the snow. */
  get lying() {
    if (!this.fallen) return 0;
    const t = this.fallen > UP ? (DOWN + UP - this.fallen) / 0.35 : this.fallen / UP;
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  }

  /** Over one goes. away: a direction clear of what was hit, if anything was. */
  fall(away) {
    if (this.fallen || !this.feel.falls) return;
    this.fallen = DOWN + UP;
    this.side = this.edge < 0 ? -1 : 1;
    this.away = away;
  }

  /** Where to face on getting up: down the slope, but not back into what was hit. */
  rise() {
    const [gx, gz] = this.slope();
    const steep = Math.hypot(gx, gz);
    if (steep < 0.01 && !this.away) return this.heading;
    let [dx, dz] = steep < 0.01 ? [0, 0] : [-gx / steep, -gz / steep];
    const { away } = this;
    if (away) {
      const into = dx * away[0] + dz * away[1];
      // Along the slope past it, and a little away.
      if (into < 0.3) [dx, dz] = [dx + away[0] * (0.5 - into), dz + away[1] * (0.5 - into)];
    }
    return Math.atan2(dx, -dz);
  }

  /** How steeply the snow rises to the east and south, over the length of a ski. */
  slope() {
    const { x, z, heightAt } = this;
    return [(heightAt(x + 0.9, z) - heightAt(x - 0.9, z)) / 1.8, (heightAt(x, z + 0.9) - heightAt(x, z - 0.9)) / 1.8];
  }

  climb(vx, vz) {
    const [gx, gz] = this.slope();
    return gx * vx + gz * vz;
  }

  /** The slope the way one is facing, as an angle. */
  ahead() {
    const [dx, dz] = [Math.sin(this.heading), -Math.cos(this.heading)];
    return Math.atan2(this.heightAt(this.x + dx * 16, this.z + dz * 16) - this.heightAt(this.x - dx * 4, this.z - dz * 4), 20);
  }

  /** steer: -1 left to 1 right. brake: 0 to 1. push: poling when slow, a tuck when fast. people: others to bump into. */
  step(dt, { steer = 0, brake = 0, push = false } = {}, people = []) {
    this.hit = this.thump = 0;
    this.left += Math.min(dt, 0.1);
    while (this.left >= STEP) {
      this.left -= STEP;
      this.tick(STEP, steer, brake, push, people);
    }
    this.pitch += (this.ahead() - this.pitch) * (1 - Math.exp(-dt / 0.4));
  }

  tick(dt, steer, brake, push, people) {
    const { carve, pivot, lag } = this.feel;
    if (this.fallen) {
      this.fallen = Math.max(0, this.fallen - dt);
      [steer, brake, push] = [0, 1, false];
      // Swings round to face the way out while getting up.
      if (this.fallen < UP + 0.4) this.heading = wrap(this.heading + wrap(this.rise() - this.heading) * (1 - Math.exp(-dt / 0.3)));
    }
    this.edge += (steer - this.edge) * (1 - Math.exp(-dt / lag));
    const flying = this.air > 0;
    const quick = this.speed;
    this.heading = wrap(this.heading + this.edge * Math.min(PIVOT * pivot, (CARVE * carve) / Math.max(quick, 0.1)) * (1 + brake * 0.6) * (flying ? 0.5 : 1) * dt);
    const [dx, dz] = [Math.sin(this.heading), -Math.cos(this.heading)];
    if (!flying) {
      const [gx, gz] = this.slope();
      const flat = 1 / (1 + gx * gx + gz * gz);
      this.vx -= GRAVITY * gx * flat * dt;
      this.vz -= GRAVITY * gz * flat * dt;
      let along = this.vx * dx + this.vz * dz;
      let across = this.vz * dx - this.vx * dz; // to the right
      // The edges stop the skis sliding sideways, as far as they hold.
      const held = GRIP * (1 - 0.45 * brake) * dt;
      across = Math.sign(across) * Math.max(0, Math.abs(across) - held);
      if (push && along < POLING) along += POLE * dt;
      const fast = Math.hypot(along, across);
      let slowing = GLIDE * GRAVITY + (push && fast > POLING ? TUCKED : DRAG) * fast * fast + brake * BRAKE;
      if (along < 0) slowing += 6; // nobody means to slide backwards
      const keep = fast > 0 ? Math.max(0, 1 - (slowing * dt) / fast) : 0;
      along *= keep;
      across *= keep;
      this.skid += (Math.abs(across) - this.skid) * (1 - Math.exp(-dt / 0.08));
      this.vx = along * dx - across * dz;
      this.vz = along * dz + across * dx;
    } else this.skid = 0;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.bump(people);

    // Up and down: thrown clear of the snow wherever it falls away faster than one does.
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    const ground = this.heightAt(this.x, this.z);
    if (this.y <= ground) {
      this.y = ground;
      const climb = this.climb(this.vx, this.vz);
      if (climb > this.vy) {
        // Snow can push up, never pull down, and being thrown about costs speed.
        const knock = climb - this.vy;
        const keep = 1 - Math.min(0.3, Math.max(0, knock - SOFT) * THUMP);
        this.thump = Math.max(this.thump, knock);
        if (knock > SLAM) this.fall();
        this.vx *= keep;
        this.vz *= keep;
        this.vy = climb;
      }
    }
    this.air = this.y <= ground + (flying ? 0 : ABSORB) ? 0 : this.air + dt;

    // The head rides on bent legs: a spring that follows the slope but not every bump.
    this.sinking += (this.vy - this.sinking) * (1 - Math.exp(-dt / 0.25));
    const { lying } = this;
    const want = this.y + EYE - 1.05 * lying - 0.16 * Math.abs(this.edge) * Math.min(1, quick / 8);
    this.eyeSpeed += ((want - this.eye) * 80 + (this.sinking - this.eyeSpeed) * 17) * dt;
    this.eye += this.eyeSpeed * dt;
    const [low, high] = [ground + 0.95 - 0.5 * lying, this.y + 2.2];
    if (this.eye < low || this.eye > high) {
      this.eye = Math.min(Math.max(this.eye, low), Math.max(low, high));
      this.eyeSpeed = this.sinking;
    }
  }

  /** Out of anything solid, losing the speed into it and most of the rest. */
  bump(people) {
    // solid: false for the edge of the detailed snow, which nobody can see and so nobody should fall over.
    const away = (nx, nz, deep, solid = true) => {
      this.x += nx * deep;
      this.z += nz * deep;
      const into = -(this.vx * nx + this.vz * nz);
      if (into <= 0) return;
      this.vx += into * nx;
      this.vz += into * nz;
      if (into < 1 || !solid) return;
      this.hit = Math.max(this.hit, into);
      if (into > CRASH) this.fall([nx, nz]);
      this.vx *= 0.4;
      this.vz *= 0.4;
    };
    for (const { nx, nz, deep } of this.touching(this.x, this.z)) away(nx, nz, deep);
    for (const p of people) {
      const [dx, dz] = [this.x - p.x, this.z - p.z];
      const far = dx * dx + dz * dz;
      if (far < 0.81 && far > 0) away(dx / Math.sqrt(far), dz / Math.sqrt(far), 0.9 - Math.sqrt(far));
    }
    const inside = this.inset(this.x, this.z);
    this.atEdge = inside < MARGIN + 1;
    if (inside < MARGIN) {
      const nx = Math.sign(this.inset(this.x + 1, this.z) - this.inset(this.x - 1, this.z));
      const nz = Math.sign(this.inset(this.x, this.z + 1) - this.inset(this.x, this.z - 1));
      const long = Math.hypot(nx, nz) || 1;
      away(nx / long, nz / long, MARGIN - inside, false);
    }
  }

  /** What the camera needs, as RidePath.at() gives it. */
  pose(out = {}) {
    const { x, z, eye, heading, pitch, edge, speed, lying, side } = this;
    return Object.assign(out, { x, z, y: eye, ground: this.heightAt(x, z), heading, pitch, roll: edge * 0.15 * Math.min(1, speed / 10) + lying * side * 0.75, lakeYaw: 0, pace: 1 });
  }
}
