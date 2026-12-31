// Turns a handful of clicked points into a camera move: a smooth line on the map, a height above
// the snow at every metre, a gentle lean in the bends, and a gaze that turns toward the lake.

export const EYE = 1.7; // metres above the snow
export const MIN_CLEARANCE = 1.2; // the camera is lifted wherever smoothing would bring it lower
const RAD = Math.PI / 180;
export const MAX_LEAN_TO_LAKE = 35 * RAD;
export const CRUISE = 17.1; // metres per second, about 60 km/h
// Skiing it: invented, gentle turns to either side of the path, and a speed that follows the slope.
const SWAY = 1.3; // metres to each side, at most
export const FARTHEST = 2.9; // metres; turns never carry the camera further than this from the points clicked
const TURN = [58, 84]; // metres for one left and one right, shortest and longest
const FELT = 0.45; // share of each mogul's height that reaches the camera
const SLOWED = 0.5; // share of the speed lost in the biggest moguls
const QUIET = 45; // metres at each end without turns
const PACE = [0.68, 1.35]; // slowest and fastest, as shares of the chosen speed
const ACCELERATION = 3; // m/s^2, easing in and out of the ride

export const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A centripetal Catmull-Rom curve: passes through every point without loops or overshoot. */
export function curveThrough(points, perSegment = 24) {
  const p = points.filter((q, i) => !i || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 0.5);
  if (p.length < 2) return [[...points[0]], [...points[0]]]; // every click in one spot: a path of no length
  const extend = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  const all = [extend(p[0], p[1]), ...p, extend(p.at(-1), p.at(-2))];
  const out = [];
  for (let k = 1; k < all.length - 2; k++) {
    const [a, b, c, d] = all.slice(k - 1, k + 3);
    const knot = (t, u, v) => t + Math.sqrt(Math.hypot(v[0] - u[0], v[1] - u[1]));
    const t0 = 0;
    const t1 = knot(t0, a, b);
    const t2 = knot(t1, b, c);
    const t3 = knot(t2, c, d);
    for (let i = 0; i < perSegment; i++) {
      const t = t1 + ((t2 - t1) * i) / perSegment;
      out.push(
        [0, 1].map((m) => {
          const mix = (u, v, s, e) => ((e - t) * u + (t - s) * v) / (e - s);
          const ab = mix(a[m], b[m], t0, t1);
          const bc = mix(b[m], c[m], t1, t2);
          const cd = mix(c[m], d[m], t2, t3);
          return mix(mix(ab, bc, t0, t2), mix(bc, cd, t1, t3), t1, t2);
        }),
      );
    }
  }
  out.push([...p.at(-1)]);
  return out;
}

/** Points spaced evenly along a line, about `spacing` metres apart. */
export function resample(line, spacing) {
  const s = [0];
  for (let i = 1; i < line.length; i++)
    s.push(s[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const length = s.at(-1);
  const n = Math.max(2, Math.round(length / spacing) + 1);
  const out = [];
  for (let i = 0, k = 0; i < n; i++) {
    const at = (length * i) / (n - 1);
    while (k < line.length - 2 && s[k + 1] < at) k++;
    const f = (at - s[k]) / (s[k + 1] - s[k] || 1);
    out.push([line[k][0] + (line[k + 1][0] - line[k][0]) * f, line[k][1] + (line[k + 1][1] - line[k][1]) * f]);
  }
  return { points: out, length, step: length / (n - 1) || 1 };
}

/** Gaussian blur of a list, holding the end values. `sigma` is in list steps. */
export function blur(values, sigma) {
  const r = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = kernel.reduce((a, b) => a + b);
  const last = values.length - 1;
  return Float64Array.from(values, (_, i) => {
    let v = 0;
    for (let k = -r; k <= r; k++) v += values[clamp(i + k, 0, last)] * kernel[k + r];
    return v / sum;
  });
}

/**
 * Metres from each point of a curve to the line through the clicked points. Both run the same way, so only the
 * segments near the last match are tried. Where a path doubles back this can read high, which only makes turns smaller.
 */
function strayed(curve, line) {
  let near = 0;
  return Float64Array.from(curve, ([x, z]) => {
    let best = Infinity;
    for (let i = Math.max(0, near - 2), end = Math.min(line.length - 1, near + 9); i < end; i++) {
      const [[ax, az], [bx, bz]] = [line[i], line[i + 1]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const away = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (away < best) [best, near] = [away, i];
    }
    return best;
  });
}

/** The same line with linked turns, smaller near its ends and wherever it already strays from the clicked points. */
export function weave(line, step, clicked) {
  const last = line.length - 1;
  const cramped = strayed(line, clicked).map((away) => Math.max(0, away + SWAY - FARTHEST));
  const room = blur(spread(cramped, Math.round(24 / step)), 8 / step).map((v) => Math.max(0, SWAY - v));
  let phase = 0;
  return line.map(([x, z], i) => {
    const s = i * step;
    phase += (2 * Math.PI * step) / (TURN[0] + (TURN[1] - TURN[0]) * (0.5 + 0.5 * Math.sin(s / 97)));
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(last, i + 1)]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const side = Math.sin(phase) * room[i] * clamp(Math.min(s, (last - i) * step) / QUIET, 0, 1);
    return [x - ((b[1] - a[1]) / long) * side, z + ((b[0] - a[0]) / long) * side];
  });
}

/** Speed at each metre as a share of the chosen one: quicker on steep snow, with the whole ride taking as long. */
export function paceOf(height, step) {
  const last = height.length - 1;
  const reach = Math.max(1, Math.round(15 / step));
  const drop = Float64Array.from(height, (_, i) => {
    const [a, b] = [Math.max(0, i - reach), Math.min(last, i + reach)];
    return Math.max(0, height[a] - height[b]) / ((b - a) * step || 1);
  });
  const usual = drop.reduce((a, b) => a + b, 0) / drop.length;
  if (!(usual > 0.01)) return new Float64Array(height.length).fill(1);
  const wish = blur(drop.map((d) => clamp(Math.sqrt(d / usual), ...PACE)), 18 / step);
  // Scale until the ride takes as long as a steady one, without passing the limits.
  let pace = wish;
  for (let scale = 1, k = 0; k < 12; k++) {
    scale *= pace.reduce((sum, p) => sum + 1 / p, 0) / pace.length;
    pace = wish.map((p) => clamp(p * scale, ...PACE));
  }
  return pace;
}

/** Largest value within `r` steps. */
const spread = (values, r) =>
  Float64Array.from(values, (_, i) => {
    let v = -Infinity;
    for (let k = Math.max(0, i - r); k <= Math.min(values.length - 1, i + r); k++) v = Math.max(v, values[k]);
    return v;
  });

export class RidePath {
  /**
   * points: [[x, z], ...] clicked on the map. heightAt(x, z): the snow.
   * lakeAt(x, y, z), optional: {bearing, share} of the lake as seen from there, or null.
   * skied: turn to either side of the path, and vary the speed with the slope.
   * bumpyAt(x, z), optional: how tall moguls are there, 0 to 1. The ride slows for them, and legs can't hide them.
   * first, optional: look for the lake only between these two metres. looking() does the rest.
   */
  constructor(points, heightAt, lakeAt, skied = false, bumpyAt = null, first = [-Infinity, Infinity]) {
    let { points: line, length, step } = resample(curveThrough(points), 1);
    this.traced = line;
    if (skied && length > 2 * QUIET) ({ points: line, length, step } = resample(weave(line, step, points), 1));
    this.length = length;
    this.step = step;
    this.line = line;
    const n = line.length;
    this.ground = Float64Array.from(line, ([x, z]) => heightAt(x, z));

    // Legs absorb small bumps: follow a smoothed slope, lifted wherever a bump would come too close.
    const soft = blur(this.ground, 5 / step);
    const lift = Float64Array.from(soft, (g, i) => Math.max(0, this.ground[i] + MIN_CLEARANCE - (g + EYE)));
    const eased = blur(spread(lift, Math.round(8 / step)), 2 / step);
    this.eye = Float64Array.from(soft, (g, i) => g + EYE + eased[i]);
    const bumpy = bumpyAt && blur(line.map(([x, z]) => bumpyAt(x, z)), 4 / step);
    if (bumpy?.some((b) => b > 0.01)) {
      const felt = blur(this.ground, 1.1 / step);
      this.eye.forEach((y, i) => (this.eye[i] = Math.max(y + bumpy[i] * FELT * (felt[i] - soft[i]), this.ground[i] + MIN_CLEARANCE)));
    }

    // Heading looks 12 m ahead, unwrapped so blurring never crosses the +-180 degree seam.
    const heading = new Float64Array(n);
    const ahead = Math.round(12 / step);
    for (let i = 0; i < n; i++) {
      const a = line[Math.min(i, n - 2)];
      const b = line[Math.min(n - 1, Math.max(i + 1, Math.min(n - 1, i + ahead)))];
      const h = Math.atan2(b[0] - a[0], -(b[1] - a[1])); // clockwise from grid north
      heading[i] = i ? heading[i - 1] + wrap(h - heading[i - 1]) : h;
    }
    this.heading = blur(heading, 9 / step);
    const pitch = Float64Array.from(soft, (_, i) => {
      const j = Math.min(n - 1, i + Math.round(40 / step));
      const k = Math.max(0, j - Math.round(40 / step));
      return Math.atan2(soft[j] - soft[k], Math.max(1, (j - k) * step));
    });
    this.pitch = blur(pitch, 14 / step);
    this.roll = blur(
      this.heading.map((h, i) => {
        const turn = (this.heading[Math.min(n - 1, i + 1)] - this.heading[Math.max(0, i - 1)]) / (2 * step);
        const most = (skied ? 5 : 4) * RAD;
        return clamp((turn * CRUISE * CRUISE * 0.25) / 9.81, -most, most);
      }),
      8 / step,
    );
    this.pace = skied ? paceOf(soft, step) : new Float64Array(n).fill(1);
    if (bumpy) this.pace = this.pace.map((p, i) => p * (1 - SLOWED * bumpy[i]));
    this.lakeAt = lakeAt;
    this.every = Math.max(1, Math.round(20 / step));
    this.toLake = Array.from({ length: lakeAt ? Math.ceil(n / this.every) : 0 }, (_, k) => (k * this.every * step >= first[0] && k * this.every * step <= first[1] ? this.lookFrom(k * this.every) : null));
    this.lakeYaw = this.gaze();
  }

  /** Looks for the lake from the places left out at first, one each time it is asked, and then turns toward it there too. */
  *looking() {
    for (let k = 0; k < this.toLake.length; k++)
      if (this.toLake[k] === null) {
        this.toLake[k] = this.lookFrom(k * this.every);
        yield;
      }
    this.lakeYaw = this.gaze();
  }

  /** How far to turn from the heading toward the lake at one spot. */
  lookFrom(i) {
    const lake = this.lakeAt(this.line[i][0], this.eye[i], this.line[i][1]);
    if (!lake) return 0;
    const off = wrap(lake.bearing - this.heading[i]);
    // Past 100 degrees the lake is behind; turning part-way would show neither lake nor run.
    const behind = 1 - clamp((Math.abs(off) - 100 * RAD) / (40 * RAD), 0, 1);
    return clamp(off, -MAX_LEAN_TO_LAKE, MAX_LEAN_TO_LAKE) * behind * Math.min(1, lake.share * 4);
  }

  /** The same at every metre, eased. */
  gaze() {
    const n = this.line.length;
    if (!this.lakeAt) return new Float64Array(n);
    const { every } = this;
    let last = this.toLake.find((off) => off !== null) ?? 0;
    const coarse = this.toLake.map((off) => (last = off ?? last)); // not looked from yet: as from the last place that was
    const full = Float64Array.from({ length: n }, (_, i) => {
      const k = Math.min(i / every, coarse.length - 1);
      const a = Math.floor(k);
      return coarse[a] + ((coarse[a + 1] ?? coarse[a]) - coarse[a]) * (k - a);
    });
    return blur(full, 28 / this.step);
  }

  /** Everything the camera needs, `s` metres down the path. */
  at(s, out = {}) {
    const u = clamp(s / this.step, 0, this.line.length - 1.0001);
    const i = Math.floor(u);
    const f = u - i;
    const mix = (list) => list[i] + (list[i + 1] - list[i]) * f;
    out.x = this.line[i][0] + (this.line[i + 1][0] - this.line[i][0]) * f;
    out.z = this.line[i][1] + (this.line[i + 1][1] - this.line[i][1]) * f;
    out.y = mix(this.eye);
    out.ground = mix(this.ground);
    out.heading = mix(this.heading);
    out.pitch = mix(this.pitch);
    out.roll = mix(this.roll);
    out.lakeYaw = mix(this.lakeYaw);
    out.pace = mix(this.pace);
    return out;
  }
}

/** Where the lake is from a viewpoint, by marching sight lines across the terrain and trees. */
export function lakeFinder(terrain, forest) {
  const { level, minX, maxX, minZ, maxZ } = terrain.meta.lake;
  const EARTH = 2 * 6371000 * 1.15; // twice the radius, allowing for air bending light downward
  const distances = [];
  // Short steps while there may be trees to hit, then longer and longer ones.
  for (let d = forest ? 4 : 15; d < 42000; d += forest && d < 600 ? 1 : d * 0.055) distances.push(d);
  return (x, y, z) => {
    let sx = 0;
    let sz = 0;
    let seen = 0;
    const rays = 90;
    for (let k = 0; k < rays; k++) {
      const a = (2 * Math.PI * k) / rays;
      const dx = Math.sin(a);
      const dz = -Math.cos(a);
      let steepest = -Infinity;
      for (const d of distances) {
        const px = x + dx * d;
        const pz = z + dz * d;
        const ground = terrain.heightAt(px, pz);
        const water = ground < level && px > minX && px < maxX && pz > minZ && pz < maxZ;
        const top = water ? level : ground + (forest && d < 2500 ? forest.topAt(px, pz) : 0);
        const slope = (top - (d * d) / EARTH - y) / d;
        if (water && slope > steepest) {
          sx += dx;
          sz += dz;
          seen++;
          break;
        }
        if (slope > steepest) steepest = slope;
        if (steepest > 0 && y > level) break; // hidden above eye level, and the lake is always below it
      }
    }
    return seen ? { bearing: Math.atan2(sx, -sz), share: seen / rays } : null;
  };
}

/** How steep a path is, in degrees: {average, steepest}, the steepest over any 50 metres of it. ground: heights, evenly spaced along `length` metres. */
export function steepness(ground, length) {
  const step = length / (ground.length - 1);
  const over = Math.max(1, Math.min(ground.length - 1, Math.round(50 / step)));
  let most = 0;
  for (let i = over; i < ground.length; i++) most = Math.max(most, (ground[i - over] - ground[i]) / (over * step));
  const degrees = (slope) => (Math.atan(slope) * 180) / Math.PI;
  return { average: degrees((ground[0] - ground.at(-1)) / length), steepest: degrees(most) };
}

/** Moves along the path with an eased start and finish. */
export class Ride {
  constructor(length) {
    this.length = length;
    this.s = 0;
    this.v = 0;
  }

  step(dt, cruise = CRUISE) {
    const room = Math.max(0, this.length - this.s);
    const target = Math.min(cruise, Math.sqrt(2 * ACCELERATION * room));
    const change = ACCELERATION * dt;
    this.v = this.v < target ? Math.min(target, this.v + change) : Math.max(target, this.v - change * 4);
    this.s = Math.min(this.length, this.s + this.v * dt);
    if (room < 0.05) {
      this.s = this.length;
      this.v = 0;
    }
    return this.s;
  }

  get done() {
    return this.s >= this.length;
  }
}
