import assert from 'node:assert/strict';
import test from 'node:test';
import { bankFor, cloudyAt, fogBetween, windAt } from '../src/clouds.js';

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
