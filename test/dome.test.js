import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { Dome, billows } from '../src/dome.js';

const chances = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('the block of billows joins up at all its faces, and has high and low in it', () => {
  const size = 48;
  const drawing = billows(size, chances(5));
  let step = drawing.next();
  while (!step.done) step = drawing.next();
  const block = step.value;
  const at = (i, j, k) => block[((k + size) % size) * size * size + ((j + size) % size) * size + ((i + size) % size)];
  for (const [x, y, z] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    /** How much changes, on average, from one layer of dots to the next. */
    const jump = (n) => {
      let sum = 0;
      for (let a = 0; a < size; a++)
        for (let b = 0; b < size; b++) {
          const spot = x ? [n, a, b] : y ? [a, n, b] : [a, b, n];
          sum += Math.abs(at(...spot) - at(spot[0] - x, spot[1] - y, spot[2] - z));
        }
      return sum / size ** 2;
    };
    const inside = Math.max(...Array.from({ length: size - 1 }, (_, i) => jump(i + 1)));
    assert.ok(jump(0) <= inside * 1.05, `${jump(0)} against ${inside}`);
  }
  const sorted = Float32Array.from(block).sort();
  assert.ok(sorted[Math.floor(size ** 3 * 0.95)] - sorted[Math.floor(size ** 3 * 0.05)] > 60);
});

/** A dome that notes what it would have painted. */
function watched(parts = 4) {
  const dome = new Dome({ wide: 8, looks: 1, parts });
  dome.painted = [];
  dome.paint = (_, target, from, to) => dome.painted.push([dome.targets.indexOf(target), from, to]);
  return dome;
}
const now = (more) => ({ eye: new THREE.Vector3(), shift: new THREE.Vector2(), least: 0.5, toSun: new THREE.Vector3(0, 1, 0), ...more });

test('the dome that shows is never the one being painted, and the two trade places smoothly', () => {
  const dome = watched();
  dome.step(null, 0, now(), true);
  assert.deepEqual(dome.painted.pop(), [0, 0, 1]);
  let was = dome.second.value;
  const fronts = new Set();
  for (let i = 0; i < 1000; i++) {
    dome.step(null, 1 / 60, now());
    for (const [k] of dome.painted.splice(0)) assert.equal(dome.second.value, 1 - k); // only the other one shows
    assert.ok(Math.abs(dome.second.value - was) < 0.02);
    was = dome.second.value;
    fronts.add(dome.front);
  }
  assert.equal(fronts.size, 2);
});

test('all of it is painted, part by part', () => {
  const dome = watched(5);
  dome.step(null, 0, now(), true);
  dome.painted.length = 0;
  for (let i = 0; i < 5; i++) dome.step(null, 1 / 60, now());
  assert.deepEqual(dome.painted.map(([, from, to]) => [from, to]), [0, 1, 2, 3, 4].map((i) => [i / 5, (i + 1) / 5]));
});

test('a jump of the sun or the eye has it painted afresh at once, a small move does not', () => {
  const sun = (a) => new THREE.Vector3(Math.sin(a), Math.cos(a), 0);
  for (const [change, whole] of [[{ toSun: sun(0.2) }, true], [{ toSun: sun(0.01) }, false], [{ eye: new THREE.Vector3(5000, 0, 0) }, true], [{ eye: new THREE.Vector3(900, 0, 0) }, false], [{ eye: new THREE.Vector3(20, 0, 0) }, false]]) {
    const dome = watched();
    dome.step(null, 0, now(), true);
    dome.painted.length = 0;
    dome.step(null, 1 / 60, now(change));
    assert.equal(dome.painted[0][2] - dome.painted[0][1] === 1, whole, JSON.stringify(change));
  }
});

test('the next dome comes sooner after a quick move, and when pictures come slowly', () => {
  /** Pictures until it shows. */
  const wait = (dt, far) => {
    const dome = watched(128);
    dome.step(null, 0, now(), true);
    for (let i = 1; ; i++) {
      dome.step(null, dt, now({ eye: new THREE.Vector3(far, 0, 0) }));
      if (dome.front === 1) return i;
    }
  };
  assert.ok(wait(1 / 60, 900) < 40);
  assert.ok(wait(1 / 60, 0) > 200);
  assert.ok(wait(0.25, 0) * 0.25 < 7);
});

test('painting leaves the renderer as it was', () => {
  const dome = new Dome({ wide: 8, looks: 1, parts: 4 });
  const screen = {};
  const renderer = { autoClear: true, target: screen, setRenderTarget(t) { this.target = t ?? screen; }, render() { assert.ok(!this.autoClear && this.target === dome.targets[1]); } };
  dome.paint(renderer, dome.targets[1], 0, 1);
  assert.ok(renderer.autoClear && renderer.target === screen);
});
