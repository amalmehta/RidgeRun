import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Forest, unpackTrees } from '../src/forest.js';
import { RidePath, lakeFinder } from '../src/path.js';
import { Terrain, Tier, unpackHeights, unpackLight } from '../src/terrain-data.js';

test('heights unpack exactly, including falling ground', () => {
  // The same packing as tools/build_terrain.py, written out by hand for a 3 x 2 grid.
  const q = [[1000, 1300, 900], [980, 1310, 4000]];
  const miss = [[0, 300, -400], [-20, 30, 3090]];
  const folded = miss.flat().map((r) => (r < 0 ? -2 * r - 1 : 2 * r));
  const bytes = Uint8Array.from([...folded.map((v) => v & 255), ...folded.map((v) => v >> 8)]);
  const out = unpackHeights(bytes, { width: 3, height: 2, base: 2000, step: 0.5, first: 1000 });
  assert.deepEqual([...out], q.flat().map((v) => 2000 + v * 0.5));
  assert.throws(() => unpackHeights(bytes.slice(1), { width: 3, height: 2, base: 0, step: 1, first: 0 }));
});

test('light planes unpack to pairs and wrap past 255', () => {
  const bytes = Uint8Array.from([255, 1, 10, 246]);
  assert.deepEqual([...unpackLight(bytes, { lightWidth: 2, lightHeight: 1 })], [255, 10, 0, 0]);
});

const make = (x, cell, n, value) => new Tier({ x, z: x, cell, width: n, height: n }, new Float32Array(n * n).fill(value), null);

test('fine ground fades into coarse ground without a step', () => {
  const terrain = new Terrain({}, [make(-200, 1, 401, 10), make(-2000, 8, 501, 20), make(-20000, 40, 1001, 30)]);
  assert.equal(terrain.heightAt(0, 0), 10);
  assert.equal(terrain.heightAt(1000, 0), 20);
  assert.equal(terrain.heightAt(9000, 0), 30);
  for (let x = 0; x < 3000; x++) assert.ok(Math.abs(terrain.heightAt(x + 1, 0) - terrain.heightAt(x, 0)) < 0.25);
});

const data = new URL('../public/data/', import.meta.url);
test('the shipped terrain matches the real place', { skip: !existsSync(new URL('sky.bin', data)) }, () => {
  const read = (name) => readFileSync(new URL(name, data));
  const meta = JSON.parse(read('terrain.json'));
  const tiers = meta.tiers.map((t) => new Tier(t, unpackHeights(gunzipSync(read(`${t.name}.height.bin`)), t), unpackLight(gunzipSync(read(`${t.name}.light.bin`)), t)));
  const terrain = new Terrain(meta, tiers);
  const run = JSON.parse(read('trails.json')).ridgeRun;
  const top = terrain.heightAt(...run[0]);
  const bottom = terrain.heightAt(...run.at(-1));
  assert.ok(top > 3030 && top < 3045 && bottom > 2595 && bottom < 2612, `${top} to ${bottom}`);
  assert.ok(Math.abs(meta.lake.level - 1897) < 2);
  assert.ok(Math.abs(meta.lake.areaKm2 - 496) < 10, 'Lake Tahoe is about 496 square kilometres');

  const forest = new Forest(unpackTrees(gunzipSync(read('trees.bin')), terrain.near), terrain);
  assert.ok(forest.count > 100000 && forest.count < 170000, `${forest.count} trees`);
  assert.ok(forest.tall.every((t) => t >= 2.4 && t < 60) && forest.wide.every((w) => w > 0.2 && w < 13));
  assert.ok(forest.clear(new RidePath(run, () => 0).line) < 5, 'the mapped run is open snow');
  forest.mapSight();
  const height = (x, z) => terrain.heightAt(x, z);
  const bare = new RidePath(run, height, lakeFinder(terrain));
  const path = new RidePath(run, height, lakeFinder(terrain, forest));
  const turned = (p) => p.lakeYaw.reduce((sum, v) => sum + Math.abs(v), 0);
  assert.ok(turned(path) < turned(bare), 'trees hide some of the lake');
  const heights = [];
  let stray = 0;
  for (let s = 0; s <= path.length; s += 0.5) {
    const p = path.at(s);
    heights.push(p.y - terrain.heightAt(p.x, p.z));
    let nearest = Infinity;
    for (let i = 1; i < run.length; i++) {
      const [ax, az] = run[i - 1];
      const [bx, bz] = run[i];
      const t = Math.min(1, Math.max(0, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      nearest = Math.min(nearest, Math.hypot(ax + (bx - ax) * t - p.x, az + (bz - az) * t - p.z));
    }
    stray = Math.max(stray, nearest);
  }
  heights.sort((a, b) => a - b);
  const middle = heights[heights.length >> 1];
  console.log(`eye above snow: ${heights[0].toFixed(2)} to ${heights.at(-1).toFixed(2)} m, middle ${middle.toFixed(2)}; strays ${stray.toFixed(2)} m at most`);
  assert.ok(heights[0] > 1 && Math.abs(middle - 1.7) < 0.1);
  assert.ok(stray < 3);
  const most = Math.max(...path.lakeYaw.map(Math.abs)) * (180 / Math.PI);
  assert.ok(most > 10 && most <= 35, `turns ${most} degrees at most`);

  const total = meta.tiers.reduce((n, t) => n + t.bytes, 0);
  assert.ok(total < 13e6, `${total} bytes`);
});
