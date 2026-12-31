// Seeing yourself from outside: a camera that follows behind, and a replay of the last run filmed from beside it.
import { wrap } from './path.js';

const BEHIND = 6.8; // metres
const CLOSEST = 2.8;
const OVER = 2.5; // metres above the skier's feet
const AHEAD = 7; // metres past the skier that the camera looks at, so there is run to see
const EVERY = 0.1; // seconds between moments kept for the replay
const STANDING = 10; // moments of standing still that are left in
const LONGEST = 600; // seconds kept, the latest
const SHOT = 85; // metres of skiing in one shot
const ASIDE = [10, 14, 7.5, 18]; // metres from the track that a camera may stand, best first
const TRIPOD = [2.2, 3.6]; // metres above the snow
const SAME_SIDE = 4; // shots in a row from one side of the run, after which the other is preferred
const HEAD = 1; // metres above the feet: the middle of what the camera looks at
const SEEN = 0.72; // share of a shot in which the skier must be in plain view
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (dt, over) => (over > 0 ? 1 - Math.exp(-dt / over) : 1);

/** Aim a camera at a spot. */
const aim = (out, x, y, z) => {
  const far = Math.hypot(x - out.x, z - out.z);
  out.yaw = Math.atan2(x - out.x, -(z - out.z));
  out.pitch = Math.atan2(y - out.y, far);
  out.roll = 0;
  return out;
};

export class Follower {
  /** topAt(x, z): how tall the trees are there. */
  constructor(heightAt, topAt) {
    Object.assign(this, { heightAt, topAt });
    this.cut();
  }

  /** Forget where the camera was: the next picture starts straight behind. */
  cut() {
    this.way = null;
  }

  /**
   * Where the camera is. body: {x, z, feet, going}: its place, height and the way it is moving. aside and tip: how far
   * the viewer has turned round it and looked up.
   */
  step(body, aside, tip, dt, out = {}) {
    const { heightAt, topAt } = this;
    const fresh = this.way === null || Math.hypot(body.x - this.x, body.z - this.z) > 12;
    if (fresh) [this.way, this.feet, this.far] = [body.going, body.feet, null];
    [this.x, this.z] = [body.x, body.z];
    this.way += wrap(body.going - this.way) * ease(dt, 0.5);
    this.feet += (body.feet - this.feet) * ease(dt, 0.14);
    const way = this.way + aside;
    const [dx, dz] = [Math.sin(way), -Math.cos(way)];
    // As far back as there is room between the trees.
    let room = CLOSEST;
    for (let d = CLOSEST; d <= BEHIND + 0.8; d += 0.7) {
      const [x, z] = [body.x - dx * d, body.z - dz * d];
      if (topAt(x, z) > 0.3) break;
      room = Math.min(BEHIND, d);
    }
    this.far = this.far === null ? room : this.far + (room - this.far) * ease(dt, room < this.far ? 0.12 : 0.7);
    out.x = body.x - dx * this.far;
    out.z = body.z - dz * this.far;
    const over = OVER * (0.55 + (0.45 * this.far) / BEHIND);
    out.y = Math.max(this.feet + over, heightAt(out.x, out.z) + 1.5);
    const [ax, az] = [body.x + dx * AHEAD, body.z + dz * AHEAD];
    // Down the slope with the skier, but never so far down that the view is all snow.
    aim(out, ax, clamp(heightAt(ax, az) + HEAD, this.feet - 3.2, this.feet + 3), az);
    out.pitch = clamp(out.pitch + tip, -1.2, 1);
    return out;
  }
}

/** Remembers the last run, a moment at a time. */
export class Film {
  constructor() {
    this.clear();
  }

  clear() {
    this.rows = [];
    this.since = EVERY;
  }

  /** body: x, z, feet, heading, going, speed, edge, skid, air, lying (signed, by side), brake, s. */
  add(dt, body) {
    this.since += dt;
    if (this.since < EVERY) return;
    this.since = Math.min(EVERY, this.since - EVERY);
    this.rows.push({ ...body });
    if (this.rows.length > LONGEST / EVERY) this.rows.shift();
  }

  get long() {
    return Math.max(0, this.rows.length - 1) * EVERY;
  }

  /** When, in seconds, the skier first got as far down the path as s metres. */
  timeAt(s) {
    const i = this.rows.findIndex((r) => r.s >= s);
    return (i < 0 ? this.rows.length - 1 : i) * EVERY;
  }

  /** The run without the standing about: no more than a second of it at a time. */
  trimmed() {
    const film = new Film();
    let still = STANDING;
    film.rows = this.rows.filter((r) => {
      still = r.speed > 0.6 || r.lying ? 0 : still + 1;
      return still <= STANDING;
    });
    return film;
  }

  at(time, out = {}) {
    const u = clamp(time / EVERY, 0, this.rows.length - 1.0001);
    const i = Math.floor(u);
    const [a, b, f] = [this.rows[i], this.rows[i + 1], u - i];
    for (const k of ['x', 'z', 'feet', 'speed', 'edge', 'skid', 'lying', 'brake', 'grab', 's']) out[k] = a[k] + (b[k] - a[k]) * f;
    for (const k of ['heading', 'going']) out[k] = a[k] + wrap(b[k] - a[k]) * f;
    for (const k of ['air', 'board', 'holds']) out[k] = (f < 0.5 ? a : b)[k];
    for (const k of ['deep', 'ice', 'set', 'light']) out[k] = (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * f; // what the snow was like, and the weight on the skis
    return out;
  }
}

/**
 * Where to film a run from: [{from, to, x, y, z}] in seconds and metres, one after another. A shot without a place has
 * no clear view from beside the run, and is filmed from behind. inside(x, z): in or too near something solid.
 */
export function filmRun(film, { heightAt, topAt, inside }) {
  const { rows } = film;
  const shots = [];
  /** Whether the skier can be seen from a camera, past snow and trees. */
  const sees = (cam, r) => {
    const [dx, dy, dz] = [r.x - cam.x, r.feet + HEAD - cam.y, r.z - cam.z];
    const far = Math.hypot(dx, dz);
    const n = Math.ceil(far / 1.2);
    for (let k = 1; k < n; k++) {
      const [x, z, y] = [cam.x + (dx * k) / n, cam.z + (dz * k) / n, cam.y + (dy * k) / n];
      if (heightAt(x, z) + Math.max(0.15, topAt(x, z)) > y) return false;
    }
    return !inside(cam.x + dx * 0.5, cam.z + dz * 0.5);
  };
  let side = 1;
  let taken = 0; // shots in a row from that side
  for (let i = 0; i < rows.length - 1; ) {
    let [j, gone] = [i, 0];
    while (j < rows.length - 1 && gone < SHOT) {
      gone += Math.hypot(rows[j + 1].x - rows[j].x, rows[j + 1].z - rows[j].z);
      j++;
    }
    if (rows.length - 1 - j < 3 / EVERY) j = rows.length - 1; // no scrap of a shot at the end
    const shot = { from: i * EVERY, to: j * EVERY };
    const part = rows.slice(i, j + 1);
    const looks = part.filter((_, k) => k % Math.max(1, Math.floor(part.length / 14)) === 0);
    let best = SEEN;
    for (const share of [0.62, 0.45, 0.8]) {
      const r = part[Math.floor((part.length - 1) * share)];
      const [dx, dz] = [Math.sin(r.going), -Math.cos(r.going)];
      for (const [k, away] of ASIDE.entries())
        for (const way of [side, -side])
          for (const up of TRIPOD) {
            const [x, z] = [r.x - dz * away * way, r.z + dx * away * way];
            if (topAt(x, z) > 0.2 || inside(x, z) || part.some((p) => Math.hypot(p.x - x, p.z - z) < 5)) continue;
            const cam = { x, z, y: heightAt(x, z) + up, side: way };
            // A clear view first; then the usual distance, on the side the last shot was taken from, for a few.
            const score = looks.filter((p) => sees(cam, p)).length / looks.length - k * 0.02 - ((way === side) === taken < SAME_SIDE ? 0 : 0.05) - (up > 3 ? 0.03 : 0);
            if (score > best) {
              best = score;
              Object.assign(shot, cam);
            }
          }
    }
    taken = shot.side && shot.side !== side ? 1 : taken + 1;
    side = shot.side ?? side;
    shots.push(shot);
    i = j;
  }
  return shots;
}

/** Turn a camera standing beside the run to the skier, zooming in while they are far off. aimed: kept between pictures; new for each shot. */
export function track(shot, body, aimed, dt, out = {}) {
  Object.assign(out, { x: shot.x, y: shot.y, z: shot.z });
  aim(out, body.x, body.feet + HEAD, body.z);
  const zoom = clamp((Math.hypot(body.x - shot.x, body.z - shot.z) / 11) ** 0.8, 1, 3.2);
  if (aimed.yaw === undefined) Object.assign(aimed, { yaw: out.yaw, pitch: out.pitch, zoom });
  // An operator's hand: a moment behind, never quite still.
  aimed.yaw += wrap(out.yaw - aimed.yaw) * ease(dt, 0.09);
  aimed.pitch += (out.pitch - aimed.pitch) * ease(dt, 0.12);
  aimed.zoom += (zoom - aimed.zoom) * ease(dt, 0.4);
  return Object.assign(out, aimed);
}
