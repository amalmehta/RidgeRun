import assert from 'node:assert/strict';
import test from 'node:test';
import { GEAR } from '../src/free.js';
import { setCourse } from '../src/gates.js';
import { MEDALS, courseOfTheDay, medalFor, pace, targets, withoutOldDays } from '../src/medals.js';

const line = Array.from({ length: 801 }, (_, i) => [0, i]);
const slope = (steep) => (x, z) => 500 - z * steep;
const packed = () => ({ deep: 0, ice: 0 });

test('the automatic skier gets down cleanly, slower on gentle snow and in powder', () => {
  const down = (steep, snow = packed) => pace(setCourse(line, 1, slope(steep), () => true), line, slope(steep), snow);
  const [gentle, steep] = [down(0.08), down(0.2)];
  assert.ok(steep < gentle && steep > 25 && gentle < 120, `${gentle} ${steep}`);
  assert.ok(down(0.2, () => ({ deep: 1, ice: 0 })) > steep + 2);
  assert.equal(down(0.2), steep, 'the same every time');
  assert.equal(pace([], line, slope(0.2), packed), null);
});

test('it gets past a bank it cannot ski up', () => {
  const bank = (x, z) => 500 - z * 0.2 - Math.abs(x) * 0.02 + 3 * Math.exp(-((x * x) / 60 + (z - 300) ** 2 / 30));
  assert.ok(pace(setCourse(line, 1, bank, () => true), line, bank, packed) > 0);
});

test('it follows the run where the gates are far apart', () => {
  // Round a corner, with ground falling away from the run on the outside.
  const bend = Array.from({ length: 700 }, (_, i) => (i < 350 ? [0, i] : [i - 350, 350]));
  const hill = (x, z) => 500 - (z < 350 ? z + Math.max(0, x) : 350 + x) * 0.2 - Math.max(0, z - 358) * 0.5;
  const gates = setCourse(bend, 1, hill, () => true).filter((g, i, all) => !i || i === all.length - 1 || g.s < 200 || g.s > 550);
  assert.ok(pace(gates, bend, hill, packed) < 200);
});

test('medals go by the time on the clock, best first', () => {
  const aims = targets(100);
  assert.deepEqual(aims.map((a) => a.medal), MEDALS.map(([m]) => m));
  assert.ok(aims[0].time < aims[1].time && aims[1].time < aims[2].time);
  assert.equal(medalFor(aims[0].time + 0.09, aims), 'gold');
  assert.equal(medalFor(aims[0].time + 0.11, aims), 'silver');
  assert.equal(medalFor(aims[2].time + 0.1, aims), null);
  assert.deepEqual(targets(null), []);
  assert.equal(medalFor(50, []), null);
});

const runs = Array.from({ length: 24 }, (_, i) => ({ name: `Run ${i}` }));

test('the course of the day follows from the date alone, and each run has its turn', () => {
  const morning = courseOfTheDay(new Date(2027, 0, 5, 0, 1), runs);
  assert.deepEqual(courseOfTheDay(new Date(2027, 0, 5, 23, 59), [...runs].reverse()), morning);
  assert.equal(morning.key, 'day 2027-01-05');
  const first = Array.from({ length: 24 * 3 }, (_, i) => courseOfTheDay(new Date(2027, 0, 5 + i), runs));
  assert.equal(new Set(first.map((d) => d.names[0])).size, 24);
  assert.ok(new Set(first.map((d) => d.vary.apart)).size > 60);
  // Two runs with no room for gates still leave no run with two days in a row.
  const raced = first.map((d) => d.names.find((n) => !['Run 3', 'Run 17'].includes(n)));
  assert.ok(raced.slice(1, 24).every((n, i) => n !== raced[i]));
  for (const { names } of first) assert.equal(new Set(names).size, 24);
});

test('gates can be set another way down the same run', () => {
  const [a, b] = [{}, { side: -1, apart: 1.2, down: 10 }].map((v) => setCourse(line, 1, slope(0.2), () => true, v));
  assert.ok(b.length < a.length && b[1].side === -a[1].side && b[0].s > a[0].s);
});

test('times on days gone by are dropped, all else is kept', () => {
  assert.deepEqual(withoutOldDays({ 'Liz\'s, 9 gates': 1, 'day 2027-01-04, 8 gates': 2, 'day 2027-01-05, 8 gates': 3 }, 'day 2027-01-05'), { 'Liz\'s, 9 gates': 1, 'day 2027-01-05, 8 gates': 3 });
});

test('a snowboard has its own time to beat', () => {
  const course = setCourse(line, 1, slope(0.2), () => true);
  const [skis, board] = [GEAR.skis, GEAR.board].map((gear) => pace(course, line, slope(0.2), packed, gear));
  assert.ok(board > 0 && board !== skis && Math.abs(board / skis - 1) < 0.25, `${skis} ${board}`);
});
