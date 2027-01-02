import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three/webgpu';
import { Forest } from '../src/forest.js';
import { Tier } from '../src/terrain-data.js';
import { Trees } from '../src/trees.js';

const near = new Tier({ x: 0, z: 0, width: 1001, height: 1001, cell: 1 }, []);
const terrain = { near, meta: { sun: { altitude: 0.6, azimuth: 3 } }, heightAt: () => 0 };

/** A forest of n trees listed block by block, with stand-ins for what is drawn. */
function plant(n) {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spots = Array.from({ length: n }, () => [random() * 1000, random() * 1000]);
  const block = ([x, z]) => Math.floor(z / 64) * 100 + Math.floor(x / 64);
  spots.sort((a, b) => block(a) - block(b));
  const pick = (f) => Float32Array.from(spots, f);
  const trees = new Trees(new Forest({ count: n, x: pick((s) => s[0]), z: pick((s) => s[1]), y: new Float32Array(n), tall: pick(() => 12), wide: pick(() => 2) }, terrain), null, []);
  const set = () => ({ ids: new THREE.InstancedBufferAttribute(new Float32Array(n), 1), mesh: { geometry: {} }, room: n, used: 0 });
  trees.full = [set(), set(), set(), set()];
  trees.further = [set(), set(), set(), set()];
  trees.boards = set();
  return trees;
}

const listed = (sets) => sets.flatMap(({ ids, mesh }) => [...ids.array.subarray(0, mesh.geometry.instanceCount)].map((v) => Math.floor(v / 4)));

test('no tree in view is ever missing or drawn twice, however fast the view moves', () => {
  const trees = plant(20000);
  const camera = new THREE.PerspectiveCamera(52, 1.6, 0.25, 90000);
  camera.rotation.order = 'YXZ';
  const frustum = new THREE.Frustum();
  let slow = 0;
  let sent;
  let there;
  for (let f = 0; f < 240; f++) {
    // Coasting, then swinging round, then standing still.
    const turn = f < 100 ? 0.002 * f : f < 160 ? 0.2 + (f - 100) * 0.12 : 7.4;
    camera.position.set(300 + Math.min(f, 160) * 0.4, 2, 700 - Math.min(f, 160) * 0.8);
    camera.rotation.set(-0.05, turn, 0);
    camera.updateMatrixWorld();
    trees.follow(camera);
    if (trees.next) slow++;
    // The lists are being rewritten while a choice is worked out; the card keeps what it was last sent.
    if (trees.chosen !== sent) {
      sent = trees.chosen;
      const [full, boards] = [listed([...trees.full, ...trees.further]), listed([trees.boards])];
      for (const list of [full, boards]) assert.equal(new Set(list).size, list.length);
      there = new Set([...full, ...boards]);
      // Both, only where one turns into the other.
      const both = full.filter((i) => boards.includes(i)).map((i) => Math.hypot(trees.x[i] - camera.position.x, trees.z[i] - camera.position.z));
      assert.ok(Math.min(...both) > 15 && Math.max(...both) < 58);
    }
    frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (let i = 0; i < trees.count; i++)
      if (frustum.containsPoint(new THREE.Vector3(trees.x[i], 6, trees.z[i]))) assert.ok(there.has(i), `tree ${i} missing in frame ${f}`);
  }
  assert.ok(slow > 5, 'a slow move should be shared out over frames');
});
