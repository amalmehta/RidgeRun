import assert from 'node:assert/strict';
import test from 'node:test';
import { APART, TALL, bump, hollowMoguls, raiseMoguls, shadeMoguls } from '../src/moguls.js';
import { RidePath } from '../src/path.js';
import { Tier } from '../src/terrain-data.js';

const STEEP = 0.45;
const near = () => {
  const [width, height] = [601, 601];
  const heights = new Float32Array(width * height);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) heights[j * width + i] = 1000 - (j - 300) * STEEP;
  return new Tier({ x: -300, z: -300, width, height, cell: 1 }, heights);
};
const down = (x) => [[x, -290], [x, 0], [x, 290]];
const black = { name: 'Steep', level: 'advanced', line: down(0) };
const flat = (x, z) => 1000 - z * STEEP;

test('bumps are rounded heaps a short turn apart, from 0 to 1', () => {
  let [low, high, tops] = [1, 0, 0];
  for (let x = 0; x < 88; x += 0.25)
    for (let z = 0; z < 88; z += 0.25) {
      const h = bump(x, z);
      [low, high] = [Math.min(low, h), Math.max(high, h)];
      if ([[0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]].every(([a, b]) => bump(x + a, z + b) < h)) tops++;
    }
  assert.ok(low >= 0 && low < 0.1 && high <= 1 && high > 0.95);
  const each = (88 * 88) / tops;
  assert.ok(each > APART ** 2 * 0.5 && each < APART ** 2 * 1.4, `${each} square metres a heap`);
});

test('a steep black run gets moguls, and the slope as a whole keeps its height', () => {
  const tier = near();
  const shareAt = raiseMoguls(tier, [black], null);
  let [sum, most, n] = [0, 0, 0];
  for (let z = -100; z < 100; z++)
    for (let x = -8; x <= 8; x++) {
      const change = tier.heightAt(x, z) - flat(x, z);
      [sum, most, n] = [sum + change, Math.max(most, Math.abs(change)), n + 1];
    }
  assert.ok(shareAt(0, 0) > 0.95);
  assert.ok(most > 0.4 && most <= TALL, `${most}`);
  assert.ok(Math.abs(sum / n) < 0.05, `${sum / n}`);
  assert.equal(shareAt(40, 0), 0);
  assert.ok(Math.abs(tier.heightAt(40, 0) - flat(40, 0)) < 1e-3);
});

test('groomed runs, wooded runs and buildings stay smooth', () => {
  for (const [runs, buildings] of [
    [[black, { name: 'Groomed', level: 'intermediate', line: down(5) }], null],
    [[{ ...black, name: 'Skiways Glades' }], null],
    [[{ ...black, level: 'easy' }], null],
    [[black], { count: 1, x: [0], z: [0], long: [20], wide: [12] }],
  ]) {
    const tier = near();
    const shareAt = raiseMoguls(tier, runs, buildings);
    assert.equal(shareAt(0, 0), 0);
    assert.ok(Math.abs(tier.heightAt(0, 0) - flat(0, 0)) < 1e-3);
  }
});

test('a ride over moguls is slower and bumpier, and still clears the snow', () => {
  const tier = near();
  const shareAt = raiseMoguls(tier, [black], null);
  const height = (x, z) => tier.heightAt(x, z);
  const [smooth, bumpy] = [null, shareAt].map((b) => new RidePath([[0, -150], [0, 150]], height, null, false, b));
  const shake = (p) => {
    let sum = 0;
    for (let i = 60; i < p.eye.length - 60; i++) sum += Math.abs(p.eye[i + 1] - 2 * p.eye[i] + p.eye[i - 1]);
    return sum;
  };
  const middle = bumpy.pace.length >> 1;
  assert.ok(shake(bumpy) > 2 * shake(smooth));
  assert.ok(bumpy.pace[middle] < 0.7 * smooth.pace[middle]);
  bumpy.eye.forEach((y, i) => assert.ok(y > bumpy.ground[i] + 0.9));
});

test('a low sun leaves shadows between the moguls and nowhere else; a high one leaves none', () => {
  const tier = near();
  Object.assign(tier, { lightWidth: 301, lightHeight: 301, lightCell: 2 });
  const share = raiseMoguls(tier, [black], []);
  const plane = new Uint8Array(301 * 301).fill(255);
  const shaded = shadeMoguls(tier, plane, { altitude: 0.2, azimuth: Math.PI / 2 });
  let [bumps, dark] = [0, 0];
  for (let k = 0; k < shaded.length; k++) {
    if (share(-300 + (k % 301) * 2, -300 + Math.floor(k / 301) * 2) < 0.04) assert.equal(shaded[k], 255);
    else if (share(-300 + (k % 301) * 2, -300 + Math.floor(k / 301) * 2) > 0.8) {
      bumps++;
      if (shaded[k] < 150) dark++;
    }
  }
  assert.ok(bumps > 100 && dark > bumps * 0.1 && dark < bumps * 0.95, `${dark} of ${bumps}`);
  assert.equal(shadeMoguls(tier, plane, { altitude: 0.7, azimuth: Math.PI }), plane);
});

test('ruts see less of the sky than the snow around them', () => {
  const tier = near();
  Object.assign(tier, { lightWidth: 301, lightHeight: 301, lightCell: 2, light: new Uint8Array(301 * 301 * 2).fill(240) });
  raiseMoguls(tier, [black], []);
  hollowMoguls(tier);
  const sky = tier.light.filter((_, i) => i % 2);
  assert.ok(Math.min(...sky) < 225 && Math.min(...sky) >= 168);
  assert.equal(Math.max(...sky), 240);
  assert.ok(tier.light.every((v, i) => i % 2 || v === 240), "the sun's part is left alone");
});
