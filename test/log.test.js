import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DayLog, readDay, summed } from '../src/log.js';

const RUN = { name: 'Ridge Run', colour: 'blue' };
/** Ski `long` metres east from x, falling a fifth of that. */
const ski = (log, long, { x = 0, y = 3000, run = RUN, date = '2027-02-10', speed = 15 } = {}) => {
  for (let d = 0; d <= long; d += 0.5) log.follow({ x: x + d, z: 0, y: y - d / 5, speed, run }, date);
};
const lift = (log, long, date = '2027-02-10') => {
  for (let d = 0; d <= long; d += 0.5) log.follow({ x: 1000 - d, z: 50, y: 2800 + d / 5, speed: 0, lift: 'Ridge Express' }, date);
};

test('a day adds up: runs, lifts, distance, metres down and top speed', () => {
  const log = new DayLog(null);
  assert.equal(log.days.length, 0);
  ski(log, 1000);
  lift(log, 1000);
  ski(log, 500, { speed: 22 });
  const { day } = log;
  assert.deepEqual(day.runs.map((r) => r.name), ['Ridge Run', 'Ridge Run']);
  assert.deepEqual(day.lifts, ['Ridge Express']);
  assert.ok(Math.abs(day.distance - 1500) < 2, 'the lift is not skied');
  assert.ok(Math.abs(day.down - 300) < 3, `${day.down}`);
  assert.equal(day.top, 22);
  assert.deepEqual(day.lines.map((l) => l.lift), [false, true, false]);
  const [only] = summed(day.runs);
  assert.ok(only.times === 2 && Math.abs(only.long - 1500) < 2 && only.top === 22);
});

test('a false start is no run, and going back to the top begins another', () => {
  const log = new DayLog(null);
  ski(log, 100);
  ski(log, 400);
  ski(log, 400);
  assert.equal(log.day.runs.length, 2);
  assert.ok(Math.abs(log.day.distance - 900) < 2, 'the leaps are not skied');
});

test('moving on down the run by hand stays the same go, and is not skied', () => {
  const log = new DayLog(null);
  ski(log, 300);
  ski(log, 300, { x: 900, y: 2820 });
  assert.equal(log.day.runs.length, 1);
  assert.ok(Math.abs(log.day.distance - 600) < 2);
  assert.equal(log.day.lines.length, 2, 'no line across what was skipped');
});

test('standing on bumpy ground adds no metres down', () => {
  const log = new DayLog(null);
  for (let i = 0; i < 2000; i++) log.follow({ x: i * 0.1, z: 0, y: 3000 + 0.3 * Math.sin(i), speed: 3, run: RUN }, '2027-02-10');
  assert.equal(log.day.down, 0);
});

test('a new day starts afresh at the first move, and what was stored comes back', () => {
  const log = new DayLog(null);
  ski(log, 400);
  const again = new DayLog(String(log));
  assert.deepEqual(again.day, log.day);
  ski(again, 200, { date: '2027-02-11' });
  assert.equal(again.day.date, '2027-02-11');
  assert.ok(again.day.distance < 201);
  assert.deepEqual(new DayLog(String(again)).before, log.day, 'the day before is kept');
  again.clear();
  assert.equal(again.days.length, 0);
});

test('what cannot be a day is not believed', () => {
  const log = new DayLog(null);
  ski(log, 400);
  const day = JSON.parse(String(log));
  for (const wrong of [null, 'x', '{}', JSON.stringify({ ...day, distance: 'far' }), JSON.stringify({ ...day, date: '<b>' }), JSON.stringify({ ...day, lines: [{ points: [1, 2, null, 4] }] }), JSON.stringify({ ...day, runs: [{ name: 3 }] })]) assert.equal(readDay(wrong), null);
});

test('a very long day still fits', () => {
  const log = new DayLog(null);
  for (let k = 0; k < 130; k++) ski(log, 1200);
  const points = log.day.lines.reduce((n, l) => n + l.points.length / 2, 0);
  assert.ok(points <= 12001, `${points}`);
  assert.ok(log.day.spacing > 10 && readDay(String(log)));
});

test('a pause, a look back or a hand on the slider does not make another run or lift', () => {
  const log = new DayLog(null);
  ski(log, 300);
  log.lift();
  ski(log, 300, { x: 300, y: 2940 });
  assert.equal(log.day.runs.length, 1);
  log.rest();
  lift(log, 200);
  log.lift();
  for (let d = 200; d < 400; d += 0.5) log.follow({ x: 1000 - d, z: 50, y: 2800 + d / 5, speed: 0, lift: 'Ridge Express' }, '2027-02-10');
  assert.equal(log.day.lifts.length, 1);
});

test('skiing on past midnight is still the same day', () => {
  const log = new DayLog(null);
  for (let d = 0; d < 600; d += 1) log.follow({ x: d, z: 0, y: 3000 - d / 5, speed: 10, run: RUN }, d < 300 ? '2027-02-10' : '2027-02-11', 1e12 + d * 100);
  assert.ok(log.day.date === '2027-02-10' && log.day.runs.length === 1 && log.day.distance > 590);
});
