import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CRUISE, FARTHEST, MIN_CLEARANCE, Ride, RidePath, curveThrough, resample, wrap } from '../src/path.js';

const slope = (x, z) => 100 - 0.17 * x + 1.5 * Math.sin(x / 9) + Math.cos(z / 7);
const bends = Array.from({ length: 30 }, (_, i) => [i * 40, 60 * Math.sin(i / 2)]);

test('the curve passes through every clicked point', () => {
  const curve = curveThrough(bends);
  for (const p of bends) {
    const nearest = Math.min(...curve.map((c) => Math.hypot(c[0] - p[0], c[1] - p[1])));
    assert.ok(nearest < 1e-6, `missed ${p} by ${nearest}`);
  }
});

test('repeated clicks and two-point paths do not break the curve', () => {
  const path = new RidePath([[0, 0], [0, 0], [100, 0], [100, 0]], slope);
  assert.ok(Math.abs(path.length - 100) < 0.01);
  for (const list of [path.eye, path.heading, path.pitch, path.roll]) assert.ok(list.every(Number.isFinite));
});

test('clicks all in one spot give a path of no length, not a crash', () => {
  const path = new RidePath([[5, 5], [5, 5]], slope);
  assert.equal(path.length, 0);
  assert.ok(Object.values(path.at(0)).every(Number.isFinite));
});

test('resampling is even and keeps both ends', () => {
  const { points, length } = resample([[0, 0], [10, 0], [10, 25]], 1);
  assert.equal(length, 35);
  assert.deepEqual(points[0], [0, 0]);
  assert.deepEqual(points.at(-1), [10, 25]);
});

test('the camera never drops below its clearance, even over a sudden 6 m bank', () => {
  for (const ground of [slope, (x) => (x > 300 ? 6 : 0), (x) => (Math.abs(x - 300) < 1 ? 4 : 0)]) {
    const path = new RidePath(bends, ground);
    for (let s = 0; s <= path.length; s += 0.37) {
      const p = path.at(s);
      assert.ok(p.y - ground(p.x, p.z) > MIN_CLEARANCE - 0.55, `clearance ${p.y - ground(p.x, p.z)} at ${s}`);
    }
  }
});

test('heading follows compass bearings: north 0, east 90', () => {
  const north = new RidePath([[0, 0], [0, -200]], slope).at(100).heading;
  const east = new RidePath([[0, 0], [200, 0]], slope).at(100).heading;
  assert.ok(Math.abs(wrap(north)) < 1e-6);
  assert.ok(Math.abs(wrap(east - Math.PI / 2)) < 1e-6);
});

test('heading has no jump when the path turns through south', () => {
  const circle = Array.from({ length: 40 }, (_, i) => [100 * Math.cos(i / 5), 100 * Math.sin(i / 5)]);
  const { heading } = new RidePath(circle, slope);
  for (let i = 1; i < heading.length; i++) assert.ok(Math.abs(heading[i] - heading[i - 1]) < 0.05);
});

test('the gaze leans toward the lake by at most 35 degrees, and ignores a lake behind', () => {
  const straight = [[0, 0], [0, -600]];
  const to = (deg) => new RidePath(straight, slope, () => ({ bearing: (deg * Math.PI) / 180, share: 0.5 })).at(300).lakeYaw * (180 / Math.PI);
  assert.ok(Math.abs(to(20) - 20) < 0.01);
  assert.ok(Math.abs(to(80) - 35) < 0.01);
  assert.ok(Math.abs(to(-80) + 35) < 0.01);
  assert.ok(Math.abs(to(170)) < 0.01);
});

test('Ridge Run at cruise takes about two and a half minutes and stops at the end', () => {
  const ride = new Ride(2561);
  let t = 0;
  while (!ride.done && t < 400) {
    ride.step(1 / 60);
    t += 1 / 60;
  }
  assert.ok(ride.done);
  assert.ok(t > 145 && t < 165, `took ${t}`);
  assert.equal(ride.v, 0);
  assert.ok(ride.step(1, CRUISE) === 2561);
});

/** Metres from a point to the nearest part of a line. */
const awayFrom = ([x, z], line) => Math.min(...line.slice(1).map(([bx, bz], i) => {
  const [ax, az] = line[i];
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z);
}));

test('skied turns swing to both sides, stay near the clicked points, and keep the ends', () => {
  const clicks = [[0, 0], [400, 0], [800, 60]];
  const path = new RidePath(clicks, slope, null, true);
  // Where the smooth curve already strays that far from the clicks, there are no turns.
  assert.ok(path.line.every((p) => awayFrom(p, clicks) < FARTHEST + 0.05 || awayFrom(p, path.traced) < 0.05));
  const sides = path.line.slice(60, 300).map(([, z], i) => z - path.traced[i + 60][1]);
  assert.ok(Math.max(...sides) > 0.8 && Math.min(...sides) < -0.8, 'swings both ways');
  assert.ok(Math.hypot(path.line.at(-1)[0] - 800, path.line.at(-1)[1] - 60) < 1e-6);
  assert.ok(path.roll.some((r) => r > 0.03) && path.roll.some((r) => r < -0.03), 'leans both ways');
  assert.deepEqual(new RidePath(clicks, slope).line, path.traced, 'a steady glide keeps to the path');
});

test('skiing is quicker on steep snow but takes as long overall', () => {
  const hill = (x) => (x < 500 ? 300 - x * 0.1 : 250 - (x - 500) * 0.3);
  const time = (path) => {
    const ride = new Ride(path.length);
    let t = 0;
    for (; !ride.done && t < 400; t += 1 / 60) ride.step(1 / 60, CRUISE * path.at(ride.s).pace);
    return t;
  };
  const skied = new RidePath([[0, 0], [1000, 0]], hill, null, true);
  assert.ok(skied.at(750).pace > skied.at(250).pace * 1.5);
  assert.ok(Math.abs(time(skied) / time(new RidePath([[0, 0], [1000, 0]], hill)) - 1) < 0.05);
  for (const ground of [() => 5, (x) => x * 0.1]) // flat, and uphill
    assert.ok(new RidePath([[0, 0], [500, 0]], ground, null, true).pace.every((p) => p > 0.9 && p < 1.1));
});

test('skied speeds keep to their limits, and a path of many clicks is ready quickly', () => {
  const cliff = (x) => (x < 800 ? 300 - x * 0.03 : 276 - (x - 800) * 0.6);
  const { pace } = new RidePath([[0, 0], [1000, 0]], cliff, null, true);
  assert.ok(Math.max(...pace) <= 1.35 && Math.min(...pace) >= 0.68);
  assert.ok(Math.abs(pace.reduce((sum, p) => sum + 1 / p, 0) / pace.length - 1) < 0.02);
  const many = Array.from({ length: 1999 }, (_, i) => [i * 1.3, 60 * Math.sin(i / 90)]);
  const time = (skied) => {
    const from = performance.now();
    new RidePath(many, slope, null, skied);
    return performance.now() - from;
  };
  time(true);
  assert.ok(time(true) < time(false) * 4 + 100);
});

test('looking for the lake bit by bit ends the same as all at once, and starts right where the ride is', () => {
  const line = Array.from({ length: 30 }, (_, i) => [Math.sin(i / 4) * 80, i * 60]);
  const args = [line, (x, z) => 500 - z * 0.2, (x) => ({ bearing: x / 100, share: 0.5 })];
  const [whole, part] = [new RidePath(...args), new RidePath(...args, false, null, [-150, 500])];
  assert.ok(whole.lakeYaw.slice(0, 380).every((v, i) => Math.abs(v - part.lakeYaw[i]) < 1e-3));
  assert.notDeepEqual(part.lakeYaw, whole.lakeYaw);
  let looks = 0;
  for (const _ of part.looking()) looks++;
  assert.ok(looks > 30);
  assert.deepEqual(part.lakeYaw, whole.lakeYaw);
});
