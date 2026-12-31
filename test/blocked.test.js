import assert from 'node:assert/strict';
import test from 'node:test';
import { ACROSS, Blocked, FARTHEST, HIGHEST, LOWEST, SPREAD, STEEPS, stops } from '../src/blocked.js';

const tree = (x, z, tall = 18, wide = 2.4, kind = 0) => ({ x: [x], z: [z], y: [0], tall: [tall], wide: [wide], kind: [kind], hidden: [0], built: [0], blocks: [{ x: Math.floor(x / 64) * 64, z: Math.floor(z / 64) * 64, start: 0, end: 1 }] });
/** How far a lamp's light gets toward (x, z), at a height. */
function gets(blocked, lamp, x, y, z) {
  const out = new Uint8Array(ACROSS * STEEPS);
  blocked.cast(out, 0, lamp);
  const [dx, dz] = [x - lamp.x, z - lamp.z];
  const turn = Math.atan2(dx, -dz) - (lamp.way ? Math.atan2(lamp.way[0], -lamp.way[2]) : 0);
  const k = Math.floor((turn / (lamp.way ? SPREAD : 2 * Math.PI) + 0.5) * ACROSS);
  const row = Math.floor((((y - lamp.y) / Math.hypot(dx, dz) - LOWEST) / (HIGHEST - LOWEST)) * STEEPS);
  return (out[row * ACROSS + k] / 255) * FARTHEST;
}

test('a tree stops the light behind it, and only there', () => {
  const lamp = { x: 0, y: 1.7, z: 0, way: [0, -0.2, -0.98] };
  const blocked = new Blocked(tree(0, -12), []);
  assert.ok(Math.abs(gets(blocked, lamp, 0, 0.5, -20) - 12) < 0.4);
  assert.equal(gets(blocked, lamp, 5, 0.5, -20), FARTHEST);
  // The same for a lamp that shines all round, behind it too, where the two ends of the map meet.
  assert.ok(Math.abs(gets(new Blocked(tree(0.1, 12), []), { x: 0, y: 1.7, z: 0 }, 0.3, 0.5, 20) - 12) < 0.4);
});

test('left-out trees and those at hand stop nothing', () => {
  const lamp = { x: 0, y: 1.7, z: 0, way: [0, 0, -1] };
  const gone = tree(0, -12);
  gone.hidden[0] = 1;
  assert.equal(gets(new Blocked(gone, []), lamp, 0, 1, -20), FARTHEST);
  assert.equal(gets(new Blocked(tree(0, -1), []), lamp, 0, 1, -20), FARTHEST);
});

test('light passes over a wall and round its end, not through it', () => {
  const lodge = { x: 0, y: 0, z: -15, angle: 0, long: 12, wide: 8, eave: 4, ridge: 7, deep: 1 };
  const blocked = new Blocked({ blocks: [] }, [lodge]);
  const lamp = { x: 0, y: 2, z: 0 };
  assert.ok(Math.abs(gets(blocked, lamp, 0, 2, -30) - 11) < 0.4);
  assert.equal(gets(blocked, lamp, 0, 25, -30), FARTHEST);
  assert.equal(gets(blocked, lamp, 14, 2, -15), FARTHEST);
});

test('a pine lets light past under its crown, a dead tree nearly everywhere', () => {
  assert.ok(stops(20, 3, 1, 2) < 0.4 && stops(20, 3, 1, 8) > 0.7);
  assert.ok(stops(20, 3, 3, 8) < 0.4);
  assert.equal(stops(20, 3, 0, 21), 0);
});
