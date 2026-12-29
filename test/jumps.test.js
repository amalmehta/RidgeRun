import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FEEL, FreeSki } from '../src/free.js';
import { PUSH, inPark, layJumps, mound, raiseJumps } from '../src/jumps.js';
import { Tally, judge } from '../src/tricks.js';
import { wrap } from '../src/path.js';

const { ridgeRun } = JSON.parse(readFileSync(new URL('../public/data/trails.json', import.meta.url)));
const { jumps, entry } = layJumps(ridgeRun);
/** A steady slope toward the west, steep enough to keep one's speed, with the jumps on it. */
const snow = (x, z) => jumps.reduce((h, j) => h + mound(j, x, z), 0) + jumpSlope(x, z);
const [first, last] = [jumps[0], jumps.at(-1)];
const long = Math.hypot(last.x - first.x, last.z - first.z);
const jumpSlope = (x, z) => (-0.2 * ((x - first.x) * (last.x - first.x) + (z - first.z) * (last.z - first.z))) / long;

/** Ski the line. trick(flight): {steer, brake} in the air. Returns every landing, with whether one fell. */
function ski(feel, trick = () => ({}), built = true) {
  const s = new FreeSki(snow, () => [], () => 1000);
  s.feel = FEEL[feel];
  s.onJump = () => built;
  s.start(entry.x, entry.z, entry.heading, PUSH);
  const landings = [];
  let next = 0;
  for (let k = 0; k < 60 * 60 && next < jumps.length; k++) {
    const j = jumps[next];
    if ((s.x - j.x) * j.dx + (s.z - j.z) * j.dz > 1) {
      next++;
      continue;
    }
    const off = wrap(Math.atan2(j.x - s.x, -(j.z - s.z)) - s.heading);
    s.step(1 / 60, s.flight ? trick(s.flight) : { steer: s.round ? 0 : Math.max(-1, Math.min(1, off * 2)), push: true });
    if (s.landed) landings.push({ ...s.landed, fell: s.fallen > 0 });
  }
  return landings;
}

test('each jump is a ramp up to a lip and a drop behind it', () => {
  for (const j of jumps) {
    const at = (along, across = 0) => mound(j, j.x + j.dx * along - j.dz * across, j.z + j.dz * along + j.dx * across);
    assert.ok(Math.abs(at(0) - j.tall) < 1e-9);
    for (let a = -j.long; a < -0.5; a += 0.5) assert.ok(at(a + 0.5) >= at(a));
    assert.equal(at(-j.long - 0.1), 0);
    assert.equal(at(3), 0);
    assert.equal(at(-1, 6), 0);
    assert.ok(inPark(jumps, j.x, j.z) && inPark(jumps, j.x + j.dx * 20, j.z + j.dz * 20));
  }
  assert.ok(!inPark(jumps, 0, 0));
});

test('the jumps are built into the snow, and nowhere else', () => {
  const near = { x: first.x - 40, z: first.z - 40, cell: 1, width: 81, height: 81, heights: new Float32Array(81 * 81) };
  raiseJumps(near, [first]);
  assert.ok(Math.max(...near.heights) > first.tall * 0.8);
  near.heights.forEach((h, i) => h && assert.ok(Math.hypot((i % 81) - 40, Math.floor(i / 81) - 40) < first.long + 8));
});

test('anyone who goes straight over them lands on their feet', () => {
  for (const feel of Object.keys(FEEL)) {
    const landings = ski(feel);
    assert.ok(landings.length >= 3, `${feel}: ${landings.length}`);
    for (const l of landings) assert.ok(!l.fell && l.askew < 0.1 && l.time > 0.5, `${feel}: ${JSON.stringify(l)}`);
  }
});

test('half a turn lands backward and clean, comes round by itself, and a grab counts its time', () => {
  const landings = ski('balanced', ({ turned }) => ({ steer: turned < 1.9 ? 1 : 0, brake: 1 }));
  assert.ok(landings.length >= 3);
  for (const l of landings) assert.ok(!l.fell && Math.round(l.turned / Math.PI) === 1 && l.held > 0.1, JSON.stringify(l));
});

test('landing sideways puts one in the snow, except when steering is relaxed', () => {
  const sideways = ({ turned }) => ({ steer: turned < 1.2 ? 0.6 : 0.01 });
  assert.ok(ski('balanced', sideways).some((l) => l.fell));
  assert.ok(ski('relaxed', sideways).every((l) => !l.fell));
});

test('a turn one was already in is not a spin, away from the built jumps', () => {
  const landings = ski('balanced', () => ({ steer: 1 }), false);
  assert.ok(landings.length > 0);
  for (const l of landings) assert.ok(!l.built && (Math.abs(l.turned) < 0.5 || l.free));
  for (const l of ski('balanced')) assert.ok(l.built);
});

test('harder and cleaner tricks are worth more, and doing one again less', () => {
  const points = (landed, fell) => judge({ time: 1, turned: 0, held: 0, askew: 0, ...landed }, fell).points;
  assert.ok(points({}) < points({ turned: Math.PI }) && points({ turned: Math.PI }) < points({ turned: -2 * Math.PI }));
  assert.ok(points({ held: 0.8 }) > points({}));
  assert.ok(points({ askew: 0.4 }) < points({}) && points({ askew: 0.7 }) < points({ askew: 0.4 }));
  assert.equal(points({ turned: 6.3 }, true), 0);
  const tally = new Tally();
  const trick = { time: 1, turned: Math.PI, held: 0.5, askew: 0 };
  const [one, two] = [tally.add(trick, false), tally.add(trick, false)];
  assert.equal(one.name, '180 with a grab');
  assert.ok(two.points < one.points && tally.total === one.points + two.points && tally.count === 2);
  assert.match(tally.add(trick, true).says, /No points/);
});
