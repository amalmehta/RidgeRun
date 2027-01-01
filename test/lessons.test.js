import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FreeSki } from '../src/free.js';
import { LESSONS, Lesson, bestStart } from '../src/lessons.js';

const lesson = (id) => new Lesson(LESSONS.findIndex((l) => l.id === id));
const on = (snowAt, steep = 0.22, heightAt = (x, z) => -z * steep) => {
  const s = new FreeSki(heightAt, () => [], () => 1e6, snowAt);
  s.start(0, 0, Math.PI, 4);
  return s;
};
/** Skis until the lesson is done or time is up. Returns the seconds it took. */
const take = (l, s, seconds, controls) => {
  let t = 0;
  for (; t < seconds && !l.done; t += 1 / 60) {
    s.step(1 / 60, controls(t, s));
    l.step(1 / 60, s);
  }
  return t;
};

test('turning: linked turns count, one long turn does not', () => {
  const l = lesson('turns');
  assert.ok(take(l, on(), 60, (t) => ({ steer: Math.floor(t / 1.4) % 2 ? 0.8 : -0.8 })) < 20);
  const same = lesson('turns');
  take(same, on(), 20, () => ({ steer: 0.5 }));
  assert.ok(same.count <= 1);
});

test('stopping: hard braking counts three times, drifting to a stop does not', () => {
  const l = lesson('stops');
  let braking = false;
  take(l, on(), 90, (t, s) => ({ brake: (braking = s.speed > 9 || (braking && s.speed > 0.3)) ? 1 : 0, push: !braking }));
  assert.ok(l.done, `${l.count}`);
  const slow = lesson('stops');
  take(slow, on(undefined, 0), 1, (t, s) => ((s.vz = 12), {}));
  take(slow, on(undefined, 0), 5, () => ({}));
  const s = on(undefined, 0);
  s.start(0, 0, Math.PI, 12);
  take(slow, s, 60, () => ({}));
  assert.ok(!slow.done && slow.count === 0 && /took \d+ m/.test(slow.says), slow.says);
});

test('powder and ice count metres on the right snow only', () => {
  const powder = lesson('powder');
  take(powder, on(() => ({ deep: 1, ice: 0 })), 60, () => ({}));
  assert.ok(powder.done);
  const packed = lesson('powder');
  take(packed, on(), 20, () => ({}));
  assert.equal(packed.count, 0);
  const ice = lesson('ice');
  take(ice, on(() => ({ deep: 0, ice: 0.9 })), 30, () => ({}));
  assert.ok(ice.done);
  assert.match(ice.progress, /^40 of 40 m$/);
});

test('a jump counts when landed upright', () => {
  const l = lesson('jump');
  const skier = (landed, fallen) => ({ speed: 9, landed, fallen });
  l.step(0.1, skier({ built: true }, 2));
  l.step(0.1, skier({ built: false }, 0));
  assert.equal(l.count, 0);
  assert.ok(l.step(0.1, skier({ built: true }, 0)));
  l.step(0.1, skier({ built: true }, 0));
  assert.ok(l.done);
});

test('a lesson starts where there is most of its snow and a clear way', () => {
  const line = Array.from({ length: 800 }, (_, i) => [0, i]);
  const at = bestStart(line, 'deep', (x, z) => ({ deep: z > 400 && Math.abs(x) > 20 ? 1 : 0, ice: 0 }), (x) => x > -15);
  assert.ok(at.z >= 390 && at.x > 20 && Math.abs(Math.abs(at.heading) - Math.PI) < 1e-6, JSON.stringify(at));
  assert.equal(bestStart(line, 'ice', () => ({ deep: 1, ice: 0 }), () => true), null);
});
