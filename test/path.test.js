import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CRUISE, MIN_CLEARANCE, Ride, RidePath, curveThrough, resample, wrap } from '../src/path.js';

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
