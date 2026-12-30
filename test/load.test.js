import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DataUtils } from 'three';
import { loadGround } from '../src/load.js';
import { evens, slopesOf, toHalf } from '../src/unpack.js';

test('numbers pack to 16 bits as three.js packs them, to the last bit or so', () => {
  for (const v of [0, 1, -1, 0.5, 0.1234, -3.75, 100.3, 1e-3, -2e-5, 6e-8, 1e-12, 60000]) {
    const [mine, theirs] = [DataUtils.fromHalfFloat(toHalf(v)), DataUtils.fromHalfFloat(DataUtils.toHalfFloat(v))];
    assert.ok(Math.abs(mine - theirs) <= Math.max(6e-8, Math.abs(v) / 1000), `${v}: ${mine}, not ${theirs}`);
  }
  assert.ok(DataUtils.fromHalfFloat(toHalf(1e9)) > 65000, 'too big a number is cut to the biggest');
});

test('slopes are right everywhere, edges and corners too', () => {
  const [width, height, cell] = [7, 5, 2];
  const heights = Float32Array.from({ length: width * height }, (_, k) => (k % width) * cell * 0.5 - Math.floor(k / width) * cell * 0.25);
  const slopes = slopesOf({ width, height, heights, cell });
  for (let k = 0; k < width * height; k++) assert.deepEqual([slopes[k * 2], slopes[k * 2 + 1]].map(DataUtils.fromHalfFloat), [0.5, -0.25]);
  assert.deepEqual([...evens([1, 2, 3, 4])], [1, 3]);
});

const data = new URL('../public/data/', import.meta.url);
test('the far ground answers first, and the fine ground slots in after', { skip: !existsSync(new URL('near.height.bin', data)) }, async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(url.split('/').at(-1));
    return new Response(readFileSync(new URL(asked.at(-1), data)));
  });
  let most = 0;
  const ground = await loadGround('http://test/', (share) => (most = Math.max(most, share)));
  const terrain = await ground.terrain;
  await ground.arrived;
  assert.equal(most, 1);
  assert.ok(!asked.some((name) => name.startsWith('near')), 'nothing of the fine ground is fetched before it is wanted');
  const [x, z] = JSON.parse(readFileSync(new URL('trails.json', data))).ridgeRun[0];
  const rough = terrain.heightAt(x, z);
  const put = await ground.refine();
  assert.equal(terrain.heightAt(x, z), rough, 'nothing moves until it is put in place');
  put();
  const fine = terrain.heightAt(x, z);
  assert.ok(fine !== rough && Math.abs(fine - rough) < 4, `${rough}, then ${fine}`);
  assert.ok(terrain.near.bumpyAt && terrain.near.slopes.length === terrain.near.width * terrain.near.height * 2);
});

test('files asked for early are used once, counted once, and fetched again only if they failed', async (t) => {
  const { counted, fetched, gathered } = await import('../src/fetched.js');
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => (asked.push(url), new Response('new')));
  t.after(() => delete globalThis.early);
  const bytes = new TextEncoder().encode('early').buffer;
  const failed = Promise.reject(new Error('lost'));
  failed.catch(() => {});
  globalThis.early = { base: 'http://test/', pieces: { a: { got: 5, bytes: Promise.resolve(bytes) }, b: { got: 0, bytes: failed } } };
  let got = 0;
  const early = await gathered('http://test/', ['a', 'b', 'c'], (n) => (got += n));
  assert.equal(got, 5);
  assert.deepEqual(Object.keys(early.pieces), ['a']);
  assert.ok(!counted('http://test/a'), 'the page still has to count its own');
  assert.deepEqual(await Promise.all(['a', 'b', 'c'].map(async (n) => (await fetched(`http://test/${n}`)).text())), ['early', 'new', 'new']);
  globalThis.early = early; // as the worker has it
  assert.ok(counted('http://test/a') && !counted('http://test/b'));
  assert.deepEqual([...asked].sort(), ['http://test/b?v=2', 'http://test/c?v=2']);
});

test('the early requests ask for the same version of the data as the rest', async () => {
  const { VERSION } = await import('../src/fetched.js');
  const { readFileSync } = await import('node:fs');
  assert.ok(readFileSync(new URL('../public/early.js', import.meta.url), 'utf8').includes(`?v=${VERSION}\``));
});
