import assert from 'node:assert/strict';
import test from 'node:test';
import { ACROSS, Blocked, FARTHEST, HIGHEST, LOWEST, SPREAD, STEEPS, sifts, stops } from '../src/blocked.js';

const tree = (x, z, tall = 18, wide = 2.4, kind = 0) => ({ x: [x], z: [z], y: [0], tall: [tall], wide: [wide], kind: [kind], hidden: [0], built: [0], blocks: [{ x: Math.floor(x / 64) * 64, z: Math.floor(z / 64) * 64, start: 0, end: 1 }] });
/** How a lamp's light gets on toward (x, z), at a height: how far off the first branches and the first solid thing are, and the share left behind the branches. */
function gets(blocked, lamp, x, y, z) {
  const out = new Uint8Array(ACROSS * STEEPS * 4);
  blocked.cast(out, 0, lamp);
  const [dx, dz] = [x - lamp.x, z - lamp.z];
  const turn = Math.atan2(dx, -dz) - (lamp.way ? Math.atan2(lamp.way[0], -lamp.way[2]) : 0);
  const k = Math.floor((turn / (lamp.way ? SPREAD : 2 * Math.PI) + 0.5) * ACROSS);
  const row = Math.floor((((y - lamp.y) / Math.hypot(dx, dz) - LOWEST) / (HIGHEST - LOWEST)) * STEEPS);
  const [branches, left, solid] = out.subarray((row * ACROSS + k) * 4).slice(0, 3);
  return { branches: (branches / 255) * FARTHEST, left: left / 255, solid: (solid / 255) * FARTHEST };
}
const clear = { branches: FARTHEST, left: 1, solid: FARTHEST };

test('a trunk stops the light behind it, branches let a little by, and beside the tree it is all there', () => {
  const lamp = { x: 0, y: 1.7, z: 0, way: [0, -0.2, -0.98] };
  const blocked = new Blocked(tree(0, -12), []);
  assert.ok(Math.abs(gets(blocked, lamp, 0, 0.5, -20).solid - 12) < 0.4);
  const through = gets(blocked, lamp, 1.6, 2.5, -20);
  assert.equal(through.solid, FARTHEST);
  assert.ok(through.branches < 12 && through.branches > 10 && through.left > 0 && through.left < 0.8, JSON.stringify(through));
  assert.deepEqual(gets(blocked, lamp, 5, 0.5, -20), clear);
  // The same for a lamp that shines all round, behind it too, where the two ends of the map meet.
  assert.ok(Math.abs(gets(new Blocked(tree(0, 12), []), { x: 0, y: 1.7, z: 0 }, 0.05, 1.2, 20).solid - 12) < 0.4);
});

test('more light gets through the edge of a crown than its middle, and through its gaps', () => {
  assert.ok(sifts(0, 0.5) < 0.1 && sifts(0.95, 0.5) > 0.35 && sifts(1, 0.5) === 1);
  assert.ok(sifts(0.3, 0) > sifts(0.3, 1) * 5);
});

test('left-out trees and those at hand stop nothing', () => {
  const lamp = { x: 0, y: 1.7, z: 0, way: [0, 0, -1] };
  const gone = tree(0, -12);
  gone.hidden[0] = 1;
  assert.deepEqual(gets(new Blocked(gone, []), lamp, 0, 1, -20), clear);
  assert.deepEqual(gets(new Blocked(tree(0, -1), []), lamp, 0, 1, -20), clear);
});

test('light passes over a wall and round its end, not through it', () => {
  const lodge = { x: 0, y: 0, z: -15, angle: 0, long: 12, wide: 8, eave: 4, ridge: 7, deep: 1 };
  const blocked = new Blocked({ blocks: [] }, [lodge]);
  const lamp = { x: 0, y: 2, z: 0 };
  assert.ok(Math.abs(gets(blocked, lamp, 0, 2, -30).solid - 11) < 0.4);
  assert.deepEqual(gets(blocked, lamp, 0, 25, -30), clear);
  assert.deepEqual(gets(blocked, lamp, 14, 2, -15), clear);
});

test('a pine lets light past under its crown, a dead tree nearly everywhere', () => {
  assert.ok(stops(20, 3, 1, 2)[1] === 0 && stops(20, 3, 1, 8)[1] > 1);
  assert.ok(stops(20, 3, 3, 8)[1] === 0 && stops(20, 3, 3, 8)[0] < 0.4);
  assert.deepEqual(stops(20, 3, 0, 21), [0, 0]);
});

test('a tree far behind another does not darken the snow between them', () => {
  const two = { x: [0, 0.4], z: [-10, -50], y: [0, 0], tall: [18, 30], wide: [2.4, 5], kind: [0, 0], hidden: [0, 0], built: [0, 0], blocks: [{ x: 0, z: -64, start: 0, end: 2 }] };
  const lamp = { x: 0, y: 1.7, z: 0, way: [0, 0, -1] };
  const raw = (trees) => (new Blocked(trees, []).cast(out, 0, lamp), out.slice());
  const out = new Uint8Array(ACROSS * STEEPS * 4);
  const [one, both] = [raw({ ...two, blocks: [{ ...two.blocks[0], end: 1 }] }), raw(two)];
  let further = 0;
  for (let k = 0; k < one.length; k += 4) {
    if (one[k] === 255) continue; // only behind the near one
    assert.ok(both[k] === one[k] && both[k + 1] === one[k + 1]);
    if (both[k + 3] < 255) further++, assert.ok((both[k + 3] / 255) * FARTHEST > 40);
  }
  assert.ok(further > 20);
});
