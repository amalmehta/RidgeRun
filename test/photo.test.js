import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FreeCamera, ZOOM } from '../src/photo.js';

const heightAt = (x, z) => 100 - z * 0.2;
const camera = (extra = {}, from = {}) => new FreeCamera({ x: 0, y: 102, z: 0, yaw: 0, pitch: 0, ...from }, { heightAt, inset: () => 1e4, ...extra });
const fly = (c, seconds, wanted) => {
  for (let t = 0; t < seconds; t += 1 / 60) c.step(1 / 60, wanted);
  return c;
};

test('it flies the way it looks, and stops when let go', () => {
  const north = fly(camera(), 1, { ahead: 1 });
  assert.ok(north.z < -5 && Math.abs(north.x) < 1e-6);
  const east = fly(camera({}, { yaw: Math.PI / 2 }), 1, { ahead: 1 });
  assert.ok(east.x > 5);
  assert.ok(fly(camera(), 1, { right: 1 }).x > 5);
  const z = fly(north, 1).z;
  assert.ok(Math.abs(fly(north, 1).z - z) < 0.01);
});

test('it stays over the snow, below the clouds, on its leash and inside the detailed snow', () => {
  const c = fly(camera(), 20, { up: -1 });
  assert.ok(Math.abs(c.y - heightAt(c.x, c.z) - 0.5) < 1e-6);
  fly(c, 60, { up: 1, fast: true });
  assert.ok(c.y - heightAt(c.x, c.z) < 251);
  fly(c, 120, { ahead: 1, fast: true });
  assert.ok(Math.hypot(c.x, c.z) < 401);
  const edge = fly(camera({ inset: (x) => 100 - x }), 60, { right: 1 });
  assert.ok(edge.x < 40.01 && edge.x > 35);
  assert.ok(fly(edge, 1, { right: -1 }).x < 35, 'and can come back');
});

test('zooming has limits and slows the turning', () => {
  const c = camera();
  for (let i = 0; i < 99; i++) c.magnify(1.2);
  assert.equal(c.zoom, ZOOM[1]);
  c.turn(0.6, 9);
  assert.ok(Math.abs(c.yaw - 0.1) < 1e-9 && c.pitch < Math.PI / 2);
});

test('from the skier\'s own eyes it starts a few steps behind', () => {
  const c = camera({ own: true });
  assert.ok(c.z > 5 && c.z < 6 && c.y > 102);
});
