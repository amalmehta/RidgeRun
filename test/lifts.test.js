import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { APART, GAUGE, Lifts, SPEED, chairAt, findStations, liftsFrom, ropeAt, runsFrom, stringLift } from '../src/lifts.js';
import { Terrain, Tier, unpackHeights } from '../src/terrain-data.js';

const slope = (x) => 100 + x * 0.3;
const example = { name: 'Test', seats: 4, ends: [[0, 0], [300, 0]], towers: [[60, 0, 12], [180, 0, 15]] };

test('a lift runs uphill whichever way its line was drawn, with the rope at every tower top', () => {
  for (const ends of [example.ends, [...example.ends].reverse()]) {
    const towers = ends[0][0] ? [...example.towers].reverse() : example.towers;
    const lift = stringLift({ ...example, ends, towers }, slope);
    assert.ok(lift.posts[0].ground < lift.posts.at(-1).ground);
    for (const p of lift.posts) assert.ok(Math.abs(ropeAt(lift, p.at).y - p.rope) < 1e-9);
  }
});

test('a chair goes round without a jump, always on its rope', () => {
  const lift = stringLift(example, slope);
  const loop = 2 * (lift.length + Math.PI * GAUGE);
  let before = chairAt(lift, 0);
  for (let s = 0.5; s <= loop + 0.5; s += 0.5) {
    const now = chairAt(lift, s);
    assert.ok(Math.hypot(now.x - before.x, now.z - before.z) < 0.52, `jumps at ${s}`);
    assert.ok(Math.abs(Math.sin((now.yaw - before.yaw) / 2)) < 0.09, `spins at ${s}`);
    before = now;
  }
  const [up, down] = [chairAt(lift, 100), chairAt(lift, loop - 100 - Math.PI * GAUGE)];
  assert.ok(up.up && !down.up);
  assert.ok(Math.abs(up.z - GAUGE) < 1e-9 && Math.abs(down.z + GAUGE) < 1e-9, 'up on the right, down on the left');
});

test('each real lift has believable towers, and chairs at the usual distance apart', () => {
  const lifts = JSON.parse(readFileSync(new URL('../public/data/lifts.json', import.meta.url)));
  assert.equal(lifts.length, 4);
  for (const l of lifts) {
    assert.ok(l.seats >= 4 && l.seats <= 6);
    for (const [, , tall] of l.towers) assert.ok(tall > 8 && tall < 26);
  }
  const { chairs } = new Lifts(lifts, () => 0);
  for (const lift of new Set(chairs.map((c) => c.lift))) {
    const [a, b] = chairs.filter((c) => c.lift === lift);
    assert.ok(Math.abs(b.start - a.start - APART) < 0.5);
  }
});

const data = new URL('../public/data/', import.meta.url);
test("on the real mountain, nobody's skis touch the snow between the first and last towers", { skip: !existsSync(new URL('terrain.json', data)) }, () => {
  const read = (name) => readFileSync(new URL(name, data));
  const meta = JSON.parse(read('terrain.json'));
  const terrain = new Terrain(meta, meta.tiers.map((t) => new Tier(t, unpackHeights(gunzipSync(read(`${t.name}.height.bin`)), t))));
  const heightAt = (x, z) => terrain.heightAt(x, z);
  for (const lift of new Lifts(JSON.parse(read('lifts.json')), heightAt).lifts) {
    const turn = Math.PI * GAUGE;
    for (let s = lift.posts[1].at; s <= lift.posts.at(-2).at; s += 2)
      for (const c of [chairAt(lift, s), chairAt(lift, 2 * lift.length + turn - s)])
        assert.ok(c.y - 3.6 - heightAt(c.x, c.z) > 1.5, `${lift.name}: ${(c.y - 3.6 - heightAt(c.x, c.z)).toFixed(1)} m at ${s.toFixed(0)}`);
  }
});

test('riders get off at the top and nobody rides down', () => {
  const lift = stringLift(example, slope);
  assert.ok(chairAt(lift, lift.length - 0.1).up);
  assert.ok(!chairAt(lift, lift.length + 0.1).up);
});

test('a building at a lift end becomes its station, and the rest stay lodges', () => {
  const lift = stringLift(example, slope);
  const box = (x, z) => ({ x, z, angle: 0, long: 20, wide: 7 });
  const [station, lodge] = [box(5, 1), box(40, 30)];
  const found = findStations([lift], [lodge, station]);
  assert.deepEqual(found.lodges, [lodge]);
  assert.equal(found.stations.length, 2);
  assert.equal(found.stations[0].x, 5);
  assert.equal(found.stations[1].x, 300);
});

test('a lift is loudest right by a tower', () => {
  const lifts = Object.create(Lifts.prototype);
  lifts.lifts = [stringLift(example, slope)];
  const [by, off, far] = [0, 25, 400].map((z) => lifts.loudness({ x: 60, z }));
  assert.ok(by > 0.95 && off < 0.5 && off > 0.2 && far < 0.001);
});

test('one gets on at the bottom, rides up without a jump, and gets off at the top', () => {
  const lifts = new Lifts([example, { ...example, name: 'Other', ends: [[0, 90], [300, 90]], towers: [] }], slope);
  const [lift] = lifts.lifts;
  for (const start of [0, 3.3, 71.9, 5000]) {
    const { side } = lifts.board(lift, start);
    assert.ok(Math.abs(side - 0.78) < 1e-9);
    let before = null;
    let gone;
    for (let t = start; ; t += 0.1) {
      const now = lifts.ridden(t);
      gone = now.gone;
      if (!before) assert.ok(gone >= 0 && gone <= APART + 1, `gets on ${gone} m up`);
      if (gone > lift.length) break;
      const [x, y, z] = now.seat;
      assert.ok(y > slope(x) + 0.3, 'clear of the snow');
      assert.ok(Math.abs(z - GAUGE - side) < 1e-6, 'on the outside of the side that goes up');
      if (before) assert.ok(Math.hypot(x - before[0], y - before[1], z - before[2]) < SPEED * 0.1 * 1.5);
      before = [x, y, z];
    }
  }
});

test('lifts are offered where they can be reached, the way back first', () => {
  const at = (name, x, z, top) => ({ name, posts: [{ x, z }, { x: top, z }] });
  const lifts = [at('near', 10, 0, 5000), at('back', 100, 0, 900), at('far', 600, 0, 900), at('also', 50, 0, 7000)];
  assert.deepEqual(liftsFrom(lifts, [0, 0], 330, [1000, 0]).map((l) => l.name), ['back', 'near']);
  assert.deepEqual(liftsFrom(lifts, [0, 0], 5, [1000, 0]), []);
  const runs = [300, 100, 2000, 1500].map((x) => ({ line: [[900 + x, 0]] }));
  assert.deepEqual(runsFrom(lifts[1], runs), [runs[1], runs[0]]);
  assert.deepEqual(runsFrom(lifts[0], runs.slice(2)), [runs[3], runs[2]].map((r) => r).sort((a, b) => Math.abs(a.line[0][0] - 5000) - Math.abs(b.line[0][0] - 5000)));
});
