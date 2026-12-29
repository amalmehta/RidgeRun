import assert from 'node:assert/strict';
import test from 'node:test';
import { Life } from '../src/life.js';
import { GAUGE } from '../src/lifts.js';

const lodge = { x: 0, z: 0, y: 100, angle: 0.4, long: 20, wide: 12, eave: 4 };
const lift = { seats: 4, posts: [{ x: 200, z: 0 }, { x: 260, z: 0 }] };
const forest = (list) => ({ count: list.length, x: list.map((t) => t[0]), z: list.map((t) => t[1]), wide: list.map(() => 1.5), built: new Uint8Array(list.length) });
const level = () => 99.8;
const outside = (along, side) => [along * Math.cos(0.4) - side * Math.sin(0.4), along * Math.sin(0.4) + side * Math.cos(0.4)];

test('a lodge gets a deck with people standing on its floor', () => {
  const life = new Life([lodge], [], level, forest([]));
  assert.equal(life.decks.length, 1);
  const [deck] = life.decks;
  assert.equal(life.racks.length, 1);
  assert.ok(life.solids.includes(life.racks[0]));
  const standing = life.people.filter((p) => !p.walks);
  assert.ok(standing.length >= 2);
  for (const p of standing) {
    assert.equal(p.y, deck.floor);
    const [dx, dz] = [p.x - deck.x, p.z - deck.z];
    assert.ok(Math.abs(dx * Math.cos(0.4) + dz * Math.sin(0.4)) < deck.long / 2);
    assert.ok(Math.abs(dz * Math.cos(0.4) - dx * Math.sin(0.4)) < deck.wide / 2);
  }
});

test('no deck where snow would bury it or trees fill it; a tree or two are left out', () => {
  assert.equal(new Life([lodge], [], () => 102, forest([])).decks.length, 0);
  const one = forest([outside(12, 0)]);
  assert.equal(new Life([lodge], [], level, one).decks.length, 1);
  assert.equal(one.built[0], 1);
  const many = forest([-4, -2, 0, 2, 4].map((side) => outside(12, side)));
  assert.equal(new Life([lodge], [], level, many).decks.length, 0);
  assert.deepEqual([...many.built], [0, 0, 0, 0, 0]);
});

test('stairs reach down to the snow', () => {
  const [deck] = new Life([lodge], [], (x) => (x > 11 ? 98 : 99.8), forest([])).decks;
  assert.ok(deck.steps > 6 && deck.floor - (deck.steps + 1) * 0.2 <= 98.05, `${deck.steps}`);
});

test('a lift line waits below the station on the way up, facing the lift, clear of trees', () => {
  const tree = [186, GAUGE];
  const { people } = new Life([], [lift], level, forest([tree]));
  const clear = new Life([], [lift], level, forest([])).people;
  assert.ok(people.length > 2 && people.length < clear.length && clear.length > 8);
  for (const p of people) {
    assert.ok(p.x < 200 - 11 && Math.abs(p.z - GAUGE) < 2);
    assert.ok(Math.abs(p.yaw - Math.PI / 2) < 0.2);
    assert.ok(Math.hypot(p.x - tree[0], p.z - tree[1]) >= 2);
  }
});
