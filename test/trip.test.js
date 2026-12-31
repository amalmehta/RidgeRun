import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Terrain, Tier, unpackHeights } from '../src/terrain-data.js';
import { INSIDE } from '../src/runs.js';
import { LIMITS, joinUp, planTrip, tell } from '../src/trip.js';

const read = (name) => readFileSync(new URL(`../public/data/${name}`, import.meta.url));
const [trails, lifts, meta] = ['trails.json', 'lifts.json', 'terrain.json'].map((name) => JSON.parse(read(name)));
const terrain = new Terrain(meta, meta.tiers.map((t) => new Tier(t, unpackHeights(gunzipSync(read(`${t.name}.height.bin`)), t))));
const heightAt = (x, z) => terrain.heightAt(x, z);
const places = joinUp(trails, lifts, (x, z) => terrain.near.inset(x, z), heightAt);
const trip = (a, b, limit) => planTrip(places, a, b, limit);
const [top, bottom] = [trails.ridgeRun[0], trails.ridgeRun.at(-1)];

test('down Ridge Run is Ridge Run', () => {
  const { parts } = trip(top, bottom, 'blue');
  assert.equal(parts.length, 1);
  assert.deepEqual(parts[0].runs, [{ name: 'Ridge Run', colour: 'blue' }]);
  assert.equal(tell(parts), 'Ridge Run.');
});

test('back up is by the lift there', () => {
  assert.deepEqual(trip(bottom, top, 'blue').parts.map((p) => p.lift), ['Sky Express']);
});

test('trips keep to the difficulty chosen, go down on snow and hold together', () => {
  const spots = [top, bottom, ...lifts.flatMap((l) => l.ends), ...trails.runs.filter((r) => r.level && terrain.near.inset(...r.line[0]) > 70).map((r) => r.line[0])];
  let found = 0;
  for (const limit of LIMITS)
    for (const a of spots.filter((_, i) => i % 3 === 0))
      for (const b of spots.filter((_, i) => i % 4 === 0)) {
        const way = trip(a, b, limit);
        if (!way) continue;
        const { from, to, parts } = way;
        found++;
        let at = [from.x, from.z];
        for (const p of parts) {
          const lift = p.lift && lifts.find((l) => l.name === p.lift);
          const [starts, ends] = lift ? lift.ends : [p.points[0], p.points.at(-1)];
          assert.ok(Math.hypot(starts[0] - at[0], starts[1] - at[1]) < 350, `${tell(parts)} ${p.lift ?? 'run'} starts ${Math.hypot(starts[0] - at[0], starts[1] - at[1])} m off`);
          at = ends;
          if (lift) continue;
          assert.ok(p.drop > 0, `${tell(parts)} climbs`);
          for (const q of p.points) assert.ok(terrain.near.inset(...q) >= INSIDE - 1, `${tell(parts)} leaves the detailed snow`);
          for (const r of p.runs) assert.ok(LIMITS.indexOf(r.colour) <= LIMITS.indexOf(limit), `${r.name} is ${r.colour}`);
        }
        assert.ok(Math.hypot(to.x - at[0], to.z - at[1]) < 350, `${tell(parts)} ends off`);
      }
  assert.ok(found > 40, `${found} trips`);
});

test('nowhere to go is said so', () => {
  assert.equal(trip(top, bottom, 'green'), null); // it is a blue run
  assert.equal(trip(top, top, 'black'), null);
  assert.equal(trip(bottom, lifts.find((l) => l.name === 'Dipper Express').ends[1], 'black'), null); // that lift starts beyond the map
});
