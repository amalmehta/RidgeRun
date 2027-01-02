import assert from 'node:assert/strict';
import test from 'node:test';
import { Clouds, bankFor, cloudMap, cloudyAt, fogBetween, leastAt, windAt } from '../src/clouds.js';

const bank = bankFor(2600, 3000);

test('fog adds up along a sight line as it does in small steps', () => {
  for (const [a, b, far] of [[3000, 2600, 1500], [2800, 2810, 300], [2790, 2790, 200], [2700, 2900, 900]]) {
    let sum = 0;
    for (let i = 0; i < 2000; i++) sum += ((1 - Math.tanh((a + ((b - a) * (i + 0.5)) / 2000 - bank.middle) / bank.deep) ** 2) * far) / 2000;
    assert.ok(Math.abs(fogBetween(a, b, far, bank) - sum) < 0.01 * far * 0.2 + 0.01, `${a} to ${b}`);
  }
});

test('one skis into the fog and out of it, on long runs and short', () => {
  for (const [low, high] of [[2600, 3000], [2700, 2745]]) {
    const { middle, deep } = bankFor(low, high);
    const thick = (y) => 1 - Math.tanh((y - middle) / deep) ** 2;
    // Even when it has drifted as far as it goes.
    for (const off of [-0.4, 0.4]) assert.ok(thick(high - off * deep) < 0.05 && thick(low - off * deep) < 0.05 && thick(middle) > 0.8);
  }
});

test('it blows harder on a ridge than in a hollow, and never past its limits', () => {
  for (let t = 0; t < 600; t += 0.7) {
    const [ridge, hollow] = [windAt(t, 20), windAt(t, -10)];
    assert.ok(ridge > hollow && hollow >= 0 && ridge <= 1);
    assert.ok(cloudyAt(t) > 0 && cloudyAt(t) < 1);
  }
});

test('the cloud map joins up at its edges, and leaves gaps at every hour', () => {
  const size = 96;
  const drawing = cloudMap(size);
  let step = drawing.next();
  while (!step.done) step = drawing.next();
  const map = step.value;
  const at = (i, j, k) => map[(((j + size) % size) * size + ((i + size) % size)) * 4 + k];
  // From the last dot across the edge to the first is no bigger a step than anywhere inside.
  for (const k of [0, 1]) {
    const jump = (i) => Array.from({ length: size }, (_, j) => Math.abs(at(i, j, k) - at(i - 1, j, k))).reduce((a, b) => a + b) / size;
    const inside = Math.max(...Array.from({ length: size - 1 }, (_, i) => jump(i + 1)));
    assert.ok(jump(0) <= inside * 1.05, `layer ${k}: ${jump(0)} against ${inside}`);
  }
  for (let t = 0; t < 600; t += 25) {
    const least = leastAt(t) * 255;
    const covered = map.filter((v, i) => i % 4 === 0 && v > least).length / (size * size);
    assert.ok(covered > 0.03 && covered < 0.85, `${covered} of the sky at ${t} s`);
  }
});

test('the clouds never jump back, however long they have drifted', () => {
  const clouds = new Clouds([0.8, 0.6]);
  const pair = () => ({ value: { x: 0, y: 0 } });
  Object.assign(clouds, { on: true, shift: pair(), creep: pair(), fog: { value: { set() {} } } });
  let was = 0;
  for (let t = 0; t < 2000; t++) {
    clouds.step(1, null);
    const { x, y } = clouds.shift.value;
    assert.ok(Math.hypot(x, y) > was && Math.hypot(x, y) - was < 20, `at ${t} s`);
    was = Math.hypot(x, y);
  }
});

test('clouds that show before everything is in get their billows within four seconds', () => {
  const clouds = new Clouds([0.8, 0.6]);
  const at = { value: {} };
  let filled = 0;
  Object.assign(clouds, { on: true, map: { image: { width: 8 } }, shift: at, least: at, toSun: at, dome: { step() {}, fill: () => filled++ } });
  let pictures = 0;
  while (!clouds.drawn && pictures < 400) {
    clouds.paint(null, 1 / 60, {});
    pictures++;
  }
  assert.ok(filled === 1 && pictures < 240, `${pictures} pictures`);
});
