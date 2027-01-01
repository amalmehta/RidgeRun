import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Shade } from '../src/trees.js';

const noon = { altitude: 0.64, azimuth: 3.2 };
const moon = { altitude: 0.6, azimuth: 3.1 };
const shade = () => {
  const s = new Shade({ width: 21, height: 21, x: 0, z: 0 });
  s.setSun(noon);
  return s;
};

test('a second shadow map takes over once it is drawn, every slice once', () => {
  const s = shade();
  const drawn = [];
  for (let i = 0; i < 30; i++) s.follow(s.showing === moon ? null : moon, 0.1, 8, (target, part) => drawn.push([target === s.targets[1], part]));
  assert.deepEqual(drawn, Array.from({ length: 8 }, (_, k) => [true, k]));
  assert.ok(s.front === 1 && s.second.value === 1 && s.showing === moon && !s.part);
  assert.ok(Math.abs(s.climb.value - Math.tan(moon.altitude)) < 1e-9);
});

test('another path in the middle of that leaves one whole map for the newest sun', () => {
  for (const pictures of [3, 12]) {
    const s = shade();
    for (let i = 0; i < pictures; i++) s.follow(moon, 0.1, 8, () => {});
    s.settle();
    assert.ok(!s.part && s.second.value === s.front && s.showing === moon);
    assert.ok(Math.abs(s.climb.value - Math.tan(moon.altitude)) < 1e-9 && s.climb.value === s.aim.climb.value);
  }
});
