import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findLodges, lodgeShade, shapeLodges } from '../src/lodge.js';
import { Tier } from '../src/terrain-data.js';

const near = new Tier({ x: 0, z: 0, width: 201, height: 201, cell: 1 }, []);
const town = { count: 3, x: [100, 100, 900], z: [100, 150, 100], long: [20, 6, 20], wide: [8, 14, 8], angle: [0.4, 0, 0], tall: [7, 7, 7] };
const slope = (x, z) => 0.2 * z;

test('only buildings by the run become lodges, with the roof along the longer side', () => {
  const lodges = findLodges(town, near, slope);
  assert.deepEqual(lodges.map((l) => l.number), [0, 1]);
  assert.ok(lodges.every((l) => l.long >= l.wide && l.eave > 2.5 && l.eave < l.ridge && l.ridge === 7));
  assert.ok(Math.abs(lodges[1].angle - Math.PI / 2) < 1e-9);
});

test('lodge walls reach below the lowest ground, and every face looks outward', () => {
  const [lodge] = findLodges(town, near, slope);
  const { position, normal, surface, about } = shapeLodges([lodge]);
  assert.ok([position, normal, surface, about].flat().every(Number.isFinite));
  assert.equal(position.length / 3, surface.length / 4);
  assert.equal(about.length, surface.length);
  const [c, s] = [Math.cos(lodge.angle), Math.sin(lodge.angle)];
  let buried = 0;
  for (let i = 0; i < position.length / 3; i++) {
    const [x, y, z] = position.slice(i * 3, i * 3 + 3);
    if (surface[i * 4] !== 0) continue; // walls only: they surround the middle, so outward is away from it
    const [nx, , nz] = normal.slice(i * 3, i * 3 + 3);
    assert.ok((x - lodge.x) * nx + (z - lodge.z) * nz > 0);
    const local = [(x - lodge.x) * c + (z - lodge.z) * s, (z - lodge.z) * c - (x - lodge.x) * s];
    assert.ok(Math.abs(local[0]) < lodge.long / 2 + 1e-3 && Math.abs(local[1]) < lodge.wide / 2 + 1e-3);
    if (y < slope(x, z) - 0.5) buried++;
  }
  assert.ok(buried >= 8);
});

test('the lodge shade formula agrees with following rays toward the sun', () => {
  const lodge = { long: 20, wide: 8, eave: 4.5, ridge: 7 };
  const roof = (x, z) => (Math.abs(x) > 10 || Math.abs(z) > 4 ? -Infinity : 7 - (2.5 * Math.abs(z)) / 4);
  for (const climb of [0.12, 0.28, 0.75])
    for (const bearing of [0, 0.7, 2.2, 4.3])
      for (let x = -31; x < 32; x += 6.3)
        for (let z = -23; z < 24; z += 5.7) {
          const [tx, tz] = [Math.sin(bearing), -Math.cos(bearing)];
          let top = -Infinity;
          for (let d = 0; d < 80; d += 0.01) top = Math.max(top, roof(x + tx * d, z + tz * d) - d * climb);
          const got = lodgeShade(lodge, x, z, tx, tz, climb);
          // Rays that only clip a corner can fall between the steps of the march.
          if (top === -Infinity) assert.ok(got === -Infinity || Math.abs(Math.abs(x) - 10) < 0.02 || lodgeShade(lodge, x + 0.02, z, tx, tz, climb) === -Infinity || lodgeShade(lodge, x - 0.02, z, tx, tz, climb) === -Infinity);
          else assert.ok(Math.abs(got - top) < 0.03, `${climb} ${bearing} ${x} ${z}: ${got} against ${top}`);
        }
});
