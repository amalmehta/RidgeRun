// Skiing under your own steam: slope, speed, edges and air, worked out step by step from the shape of the snow.
// The forces are ordinary physics; the grip, drag and turning numbers are set by feel, not measured.
import { EYE, wrap } from './path.js';

const GRAVITY = 9.81;
const GLIDE = 0.045; // share of one's weight lost to skis rubbing on snow
const DRAG = 0.0042; // slowing per (metre per second) squared, standing
const TUCKED = 0.0026; // and crouched
const PLOUGH = [0.3, 0.05]; // slowing in the deepest powder: metres per second squared, and as much again per metre per second
const SLIPS = 0.75; // share of their hold that edges lose on bare ice
const GRIP = 11; // metres per second squared an edge can hold sideways before it skids
const CARVE = 7.5; // metres per second squared of turning the steering asks for
const SETS = 0.45; // seconds a turn is held before its edge is well set
const TIGHTER = 0.4; // how much harder an edge that is set turns than one just laid over
const GOES = 1; // metres per second sideways at which edges let go
const BACK = 0.3; // and at which they catch again
const LOOSE = 0.7; // share of its hold that an edge keeps once it has let go
const FLOATS = 0.32; // seconds one is light for in going from one turn to the next
const LIGHT = 0.2; // share of one's weight that is off the skis then, at most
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
const BIG = 0.62; // seconds a flight has to last before there is time to spin
const SPIN = 7.4; // radians per second, holding the steering all the way over in the air
const SQUARE = 0.75; // radians off straight, forward or backward, that a landing still holds; past it one goes down
const ROUND = 0.6; // seconds to come round after landing askew or backward
const SOAK = 12; // metres per second down that bent legs take after a real flight
const DOWN = 1.7; // seconds spent in the snow
const UP = 1.1; // seconds getting up again
const ONTO = [0.75, 0.4, 0.45]; // metres to the side of a rail, below its top and above it from which one still gets onto it
const SHUFFLE = 1.2; // metres per second one works along the side of a box one is stopped by
const ALONG = 0.65; // radians off its line that one may be going
const SLIPS_BY = 0.5; // metres per second squared a rail or box takes off one's speed
const ASLANT = 0.9; // radians across a rail that count as sideways
const OFF_THE_END = 1; // metres per second of spring in the legs on leaving one
/** How the skis answer: turning force, quickest turn, seconds to get onto an edge, and how much powder and ice matter. A relaxed skier never falls. */
export const FEEL = { relaxed: { carve: 0.72, pivot: 0.75, lag: 0.24, falls: false, snow: 0.6 }, balanced: { carve: 1, pivot: 1, lag: 0.16, falls: true, snow: 1 }, lively: { carve: 1.3, pivot: 1.35, lag: 0.1, falls: true, snow: 1 } };

/**
 * What a snowboard does differently, each as a share of what skis do. lag: time to get from edge to edge. pivot and
 * carve: how tightly it turns. plough: how much powder slows it, as one wide board floats. push: with a foot, not poles.
 * grip: one edge on ice instead of two.
 */
export const GEAR = { skis: { lag: 1, pivot: 1, carve: 1, plough: 1, push: 1, grip: 1 }, board: { lag: 1.7, pivot: 0.85, carve: 0.94, plough: 0.55, push: 0.75, grip: 0.93 } };

/** Everything solid a skier can run into, looked up by place. trees: hidden ones don't count. posts: [{x, z, room}]. boxes: [{x, z, angle, long, wide}], and for one that can be cleared, top (its height at the middle) and climb (what that gains per metre along it). */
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
  /** What (x, z) is inside of: how deep, the way out, and which tree if it is one. */
  return (x, z) => {
    const out = [];
    for (const o of cells.get(key(Math.floor(x / size), Math.floor(z / size))) ?? []) {
      const [dx, dz] = [x - o.x, z - o.z];
      if (o.room) {
        if (o.tree !== undefined && trees.hidden?.[o.tree]) continue;
        const far = Math.hypot(dx, dz);
        if (far < o.room) out.push({ deep: o.room - far, nx: far ? dx / far : 1, nz: far ? dz / far : 0, tree: o.tree });
        continue;
      }
      const [u, v] = [dx * o.c + dz * o.s, dz * o.c - dx * o.s];
      const [a, b] = [o.long / 2 + BODY - Math.abs(u), o.wide / 2 + BODY - Math.abs(v)];
      if (a <= 0 || b <= 0) continue;
      const [nu, nv] = a < b ? [Math.sign(u) || 1, 0] : [0, Math.sign(v) || 1];
      out.push({ deep: Math.min(a, b), nx: nu * o.c - nv * o.s, nz: nu * o.s + nv * o.c, top: o.top === undefined ? undefined : o.top + o.climb * u });
    }
    return out;
  };
}

export class FreeSki {
  /** heightAt(x, z): the snow. touching(x, z): from solids(). inset(x, z): metres in from the edge of the detailed snow. snowAt(x, z): {deep, ice}, from Snow. */
  constructor(heightAt, touching, inset, snowAt = () => ({ deep: 0, ice: 0 })) {
    Object.assign(this, { heightAt, touching, inset, snowAt, under: { deep: 0, ice: 0 }, feel: FEEL.balanced, gear: GEAR.skis, rails: [], clock: 0 });
    this.start(0, 0, 0, 0);
  }

  /** Stand at (x, z) facing `heading` (clockwise from north), already moving at `speed`. */
  start(x, z, heading, speed = 0) {
    const y = this.heightAt(x, z);
    Object.assign(this, { x, z, y, heading, vx: Math.sin(heading) * speed, vz: -Math.cos(heading) * speed, vy: 0, edge: 0, skid: 0, air: 0, set: 0, pressed: 0, bite: 1, load: 1, float: 0, turning: 0, hit: 0, thump: 0, fallen: 0, side: 1, atEdge: false, left: 0, flight: null, slide: null, landed: null, grab: 0, holds: 0, round: 0 });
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
    this.flight = this.slide = null;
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

  /** The way one is moving, whichever way one faces. */
  get going() {
    return this.speed > 0.5 ? Math.atan2(this.vx, -this.vz) : this.heading;
  }

  /** Seconds until the snow, from here, at this speed. */
  hang() {
    const { x, z, y, vx, vz, vy } = this;
    for (let t = 0.1; t < 5; t += 0.1) if (y + vy * t - (GRAVITY / 2) * t * t <= this.heightAt(x + vx * t, z + vz * t)) return t;
    return 5;
  }

  /** The slope the way one is facing, as an angle; in a spin, the way one is flying. */
  ahead() {
    const way = this.flight || this.round || this.slide ? this.going : this.heading;
    const [dx, dz] = [Math.sin(way), -Math.cos(way)];
    return Math.atan2(this.heightAt(this.x + dx * 16, this.z + dz * 16) - this.heightAt(this.x - dx * 4, this.z - dz * 4), 20);
  }

  /** The rail one is over, near enough to its top to get onto it, and going its way. */
  meet() {
    const { x, z, y, vx, vz, vy } = this;
    return this.rails.find((r) => {
      const along = (x - r.x) * r.dx + (z - r.z) * r.dz;
      if (along < 0 || along > r.long * 0.8 || Math.abs((z - r.z) * r.dx - (x - r.x) * r.dz) > ONTO[0]) return false;
      const over = y - r.from - r.climb * along;
      const pace = vx * r.dx + vz * r.dz;
      return over > -ONTO[1] && over < ONTO[2] && pace > 2 && pace > this.speed * Math.cos(ALONG) && vy - r.climb * pace < 1.5;
    });
  }

  /** Along a rail: steering turns one across it, and letting go straightens up again, for the landing. */
  ride(dt, steer) {
    const { slide } = this;
    const { rail: r } = slide;
    let pace = this.vx * r.dx + this.vz * r.dz;
    pace = Math.max(0, pace - (GRAVITY * r.climb + SLIPS_BY + DRAG * pace * pace) * dt);
    const off = wrap(this.heading - Math.atan2(r.dx, -r.dz));
    const turned = (Math.round(slide.base / Math.PI) * Math.PI + (steer * Math.PI) / 2 - off) % (2 * Math.PI);
    this.heading = wrap(this.heading + wrap(turned) * (1 - Math.exp(-dt / 0.09)));
    let along = (this.x - r.x) * r.dx + (this.z - r.z) * r.dz;
    const across = ((this.z - r.z) * r.dx - (this.x - r.x) * r.dz) * Math.exp(-dt / 0.06);
    along += pace * dt;
    [this.x, this.z] = [r.x + r.dx * along - r.dz * across, r.z + r.dz * along + r.dx * across];
    [this.vx, this.vz, this.vy] = [r.dx * pace, r.dz * pace, r.climb * pace];
    this.y += (r.from + r.climb * along - this.y) * (1 - Math.exp(-dt / 0.03));
    slide.time += dt;
    if (Math.abs(Math.sin(off)) > Math.sin(ASLANT)) slide.sideways += dt;
    [this.air, this.skid] = [0.1, 0]; // off the snow, but not flying
    if (along < r.long && pace > 0.5) return;
    this.slide = null;
    this.vy += OFF_THE_END;
    // Still turning, that is the start of a spin.
    this.flight = { time: 0, turned: 0, held: 0, holds: [0, 0, 0, 0], high: 0, spin: 0, built: true, free: Math.abs(steer) < 0.3, tucked: true, slide };
  }

  /** steer: -1 left to 1 right. brake: 0 to 1. push: poling when slow, a tuck when fast. people: others to bump into. */
  step(dt, { steer = 0, brake = 0, push = false } = {}, people = []) {
    this.hit = this.thump = 0;
    this.landed = null;
    this.left += Math.min(dt, 0.1);
    this.clock += dt;
    this.under = this.air > 0 ? { deep: 0, ice: 0 } : this.snowAt(this.x, this.z);
    while (this.left >= STEP) {
      this.left -= STEP;
      this.tick(STEP, steer, brake, push, people);
    }
    this.pitch += (this.ahead() - this.pitch) * (1 - Math.exp(-dt / 0.4));
  }

  tick(dt, steer, brake, push, people) {
    const { snow } = this.feel;
    const { gear } = this;
    const [carve, pivot, lag] = ['carve', 'pivot', 'lag'].map((k) => this.feel[k] * gear[k]);
    let [deep, ice] = [this.under.deep * snow, this.under.ice * snow];
    if (this.fallen) {
      this.fallen = Math.max(0, this.fallen - dt);
      if (!this.fallen) this.away = null; // up again, and past it
      [steer, brake, push] = [0, 1, false];
      // Swings round to face the way out while getting up.
      if (this.fallen < UP + 0.4) this.heading = wrap(this.heading + wrap(this.rise() - this.heading) * (1 - Math.exp(-dt / 0.3)));
    }
    this.edge += (steer - this.edge) * (1 - Math.exp(-dt / (lag * (1 + 0.9 * deep)))); // powder answers slowly
    const quick = this.speed;
    this.weigh(dt, quick);
    const rail = !this.fallen && !this.slide && this.rails.length ? this.meet() : null;
    if (rail) {
      this.slide = { rail, time: 0, sideways: 0, base: wrap(this.heading - Math.atan2(rail.dx, -rail.dz)), on: this.flight?.turned ?? 0, holds: this.flight?.holds, held: this.flight?.held ?? 0, air: this.flight?.time ?? 0 };
      this.flight = null;
      this.round = 0;
    }
    if (this.slide) {
      this.ride(dt, steer);
      this.grab *= Math.exp(-dt / 0.1);
      return this.stand(dt, quick, this.heightAt(this.x, this.z));
    }
    const flying = this.air > 0;
    const { flight } = this;
    if (flight) this.fly(dt, steer, brake, push);
    else this.heading = wrap(this.heading + this.edge * Math.min(PIVOT * pivot, (CARVE * carve * (1 - TIGHTER / 2 + TIGHTER * this.set)) / Math.max(quick, 0.1)) * (1 + 0.3 * this.lightness) * (1 + brake * 0.6) * (1 - 0.18 * deep) * (flying ? 0.5 : 1) * dt);
    this.grab += ((flight && this.holds ? 1 : 0) - this.grab) * (1 - Math.exp(-dt / 0.1));
    if (this.round > 0) {
      this.round = Math.max(0, this.round - dt);
      if (!flying) this.heading = wrap(this.heading + wrap(this.going - this.heading) * (1 - Math.exp(-dt / 0.13)));
    }
    const [dx, dz] = [Math.sin(this.heading), -Math.cos(this.heading)];
    if (!flying) {
      const [gx, gz] = this.slope();
      const flat = 1 / (1 + gx * gx + gz * gz);
      this.vx -= GRAVITY * gx * flat * dt;
      this.vz -= GRAVITY * gz * flat * dt;
      let along = this.vx * dx + this.vz * dz;
      let across = this.vz * dx - this.vx * dz; // to the right
      // The edges stop the skis sliding sideways, as far as they hold.
      const held = GRIP * this.load * this.bite * (1 - 0.45 * brake) * (this.round ? 0.12 : 1) * (1 - SLIPS * ice) * (1 - (1 - gear.grip) * ice) * dt; // coming round, the skis lie flat
      across = Math.sign(across) * Math.max(0, Math.abs(across) - held);
      if (push && along < POLING) along += POLE * gear.push * dt;
      const fast = Math.hypot(along, across);
      let slowing = GLIDE * GRAVITY + (push && fast > POLING ? TUCKED : DRAG) * fast * fast + brake * BRAKE * (1 - 0.4 * ice) + deep * gear.plough * (PLOUGH[0] + PLOUGH[1] * fast);
      slowing -= GLIDE * GRAVITY * 0.35 * ice;
      if (along < 0 && !this.round) slowing += 6; // nobody means to slide backwards
      // Too much asked of them, and they let go until the slide is nearly over.
      const loose = Math.abs(across) > (this.bite < 0.99 ? BACK : GOES) && Math.abs(this.edge) > 0.15 && !brake && !this.round;
      this.bite += ((loose ? LOOSE : 1) - this.bite) * (1 - Math.exp(-dt / (loose ? 0.06 : 0.2)));
      const keep = fast > 0 ? Math.max(0, 1 - (slowing * dt) / fast) : 0;
      along *= keep;
      across *= keep;
      this.skid += (Math.abs(across) - this.skid) * (1 - Math.exp(-dt / 0.08));
      this.vx = along * dx - across * dz;
      this.vz = along * dz + across * dx;
    } else this.skid = 0;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.bump(people, push ? dt : 0);

    // Up and down: thrown clear of the snow wherever it falls away faster than one does.
    const rising = this.vy;
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    const ground = this.heightAt(this.x, this.z);
    if (this.y <= ground) {
      this.y = ground;
      if (flying) deep = this.snowAt(this.x, this.z).deep * snow; // what one comes down in
      if (flight) this.land();
      const climb = this.climb(this.vx, this.vz);
      if (climb > this.vy) {
        // Snow can push up, never pull down, and being thrown about costs speed.
        const knock = climb - this.vy;
        const keep = 1 - Math.min(0.3, Math.max(0, knock - SOFT) * THUMP * (1 - 0.6 * deep));
        this.thump = Math.max(this.thump, knock * (1 - 0.5 * deep)); // powder is a soft landing
        if (knock > (flight ? SOAK : SLAM) * (1 + 0.35 * deep)) this.fall();
        this.vx *= keep;
        this.vz *= keep;
        this.vy = climb;
      }
    }
    this.air = this.y <= ground + (flying ? 0 : ABSORB) ? 0 : this.air + dt;
    if (this.air > 0 && !flying && !this.fallen && this.speed > 4) {
      const long = this.hang();
      if (long > BIG) {
        const built = Boolean(this.onJump?.(this.x, this.z)); // off one of the jumps, not a bump
        this.flight = { time: 0, turned: 0, held: 0, holds: [0, 0, 0, 0], high: 0, spin: 0, built, free: built || Math.abs(steer) < 0.3, tucked: Boolean(push) };
      }
    }

    // What the snow pushes back with, against standing still: less over a crest, more in a dip.
    const felt = this.air > 0 ? 0 : Math.min(1.6, Math.max(0.9, 1 + (this.vy - rising) / dt / GRAVITY));
    this.load += (felt * (1 - LIGHT * this.lightness) - this.load) * (1 - Math.exp(-dt / 0.35));
    this.stand(dt, quick, ground);
  }

  /** How light one is on the snow in going over from one edge to the other: 0 to 1 and back. */
  get lightness() {
    return this.float > 0 ? Math.sin((Math.PI * this.float) / FLOATS) : 0;
  }

  /** Follow the turn: an edge sets deeper the longer it is held, and the weight comes off it on the way to the next. */
  weigh(dt, quick) {
    const way = Math.abs(this.edge) > 0.15 ? Math.sign(this.edge) : 0;
    this.float = Math.max(0, this.float - dt);
    if (way && way !== this.turning) {
      if (this.turning && this.pressed > 0.3 && quick > 5 && !this.air) this.float = FLOATS;
      this.turning = way;
      this.set = this.pressed = 0;
    }
    const want = way && !this.air && !this.fallen ? Math.abs(this.edge) * this.bite : 0;
    this.set += (want - this.set) * (1 - Math.exp(-dt / (want > this.set ? SETS : 0.15)));
    this.pressed = Math.max(this.set, this.pressed * Math.exp(-dt / 0.6)); // how well it was set a moment ago
  }

  /** The head rides on bent legs: a spring that follows the slope but not every bump. */
  stand(dt, quick, ground) {
    this.sinking += (this.vy - this.sinking) * (1 - Math.exp(-dt / 0.25));
    const { lying } = this;
    const want = this.y + EYE - 1.05 * lying - (0.09 * Math.abs(this.edge) + 0.13 * this.set - 0.07 * this.lightness) * Math.min(1, quick / 8);
    this.eyeSpeed += ((want - this.eye) * 80 + (this.sinking - this.eyeSpeed) * 17) * dt;
    this.eye += this.eyeSpeed * dt;
    const [low, high] = [ground + 0.95 - 0.5 * lying, this.y + 2.2];
    if (this.eye < low || this.eye > high) {
      this.eye = Math.min(Math.max(this.eye, low), Math.max(low, high));
      this.eyeSpeed = this.sinking;
    }
  }

  /**
   * In the air with time to spare: steering spins one round, and letting go squares up for the landing. A turn one was
   * already in when a bump threw one up is not a spin, unless off a built jump. Braking and pushing each reach for a
   * grab of their own, and both together for a third; a tuck held since before the jump does not.
   */
  fly(dt, way, brake, push) {
    const { flight } = this;
    if (!push) flight.tucked = false;
    this.holds = (brake > 0.5 ? 1 : 0) + (push && !flight.tucked ? 2 : 0);
    flight.free ||= Math.abs(way) < 0.3;
    const steer = flight.free ? way : 0;
    const off = wrap(this.heading - this.going);
    // The nearer of straight ahead and straight back, going the way one is already turning.
    const on = off + flight.spin * 0.16;
    const square = Math.round(on / Math.PI) * Math.PI;
    const want = steer ? steer * SPIN : Math.max(-SPIN, Math.min(SPIN, (square - off) * 7));
    flight.spin += (want - flight.spin) * (1 - Math.exp(-dt / (steer ? 0.14 : 0.07)));
    this.heading = wrap(this.heading + flight.spin * dt);
    flight.turned += flight.spin * dt;
    flight.time += dt;
    if (this.holds && this.grab > 0.6) {
      flight.held += dt;
      flight.holds[this.holds] += dt;
    }
    flight.high = Math.max(flight.high, this.y - this.heightAt(this.x, this.z));
  }

  /** Down again. A landing too far from square puts one in the snow; a backward one comes round by itself. */
  land() {
    const { flight } = this;
    this.flight = null;
    const off = Math.abs(wrap(this.heading - this.going));
    const askew = Math.min(off, Math.PI - off);
    if (off > 0.2) this.round = ROUND;
    if (askew > SQUARE) {
      this.fall();
      this.vx *= 0.6;
      this.vz *= 0.6;
    }
    this.landed = { ...flight, askew, board: this.gear === GEAR.board };
  }

  /** Out of anything solid, losing the speed into it and most of the rest. */
  bump(people, pushing) {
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
    for (const { nx, nz, deep, top } of this.touching(this.x, this.z)) {
      if (top !== undefined && this.y >= top - ONTO[1]) continue;
      away(nx, nz, deep);
      if (top === undefined || this.speed > SHUFFLE || this.fallen) continue;
      // Pushing against the side of a box gets one along it, the way the snow falls.
      const [gx, gz] = this.slope();
      const way = gx * nz - gz * nx > 0 ? 1 : -1;
      this.x += way * -nz * SHUFFLE * pushing;
      this.z += way * nx * SHUFFLE * pushing;
    }
    for (const p of people) {
      const [dx, dz] = [this.x - p.x, this.z - p.z];
      const far = dx * dx + dz * dz;
      const room = p.room ?? 0.9;
      if (far < room * room && far > 0 && this.y - (p.y ?? this.y) < 2.5) away(dx / Math.sqrt(far), dz / Math.sqrt(far), room - Math.sqrt(far));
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
    return Object.assign(out, { x, z, y: eye, ground: this.heightAt(x, z), heading, pitch, roll: edge * (this.gear === GEAR.board ? 0.2 : 0.15) * (0.85 + 0.3 * this.set) * Math.min(1, speed / 10) + lying * side * 0.75, lakeYaw: 0, pace: 1 });
  }
}
