import assert from 'node:assert/strict';
import test from 'node:test';
import { FEEL, FreeSki } from '../src/free.js';
import { layPistes } from '../src/piste.js';
import { HARDEST, Snow } from '../src/snow.js';

const near = { x: 0, z: 0, maxX: 800, maxZ: 800 };
const pistes = layPistes([{ level: 'intermediate', line: [[400, 0], [400, 400], [400, 800]] }], near);
const steep = (slope, more = {}) => new Snow(pistes, { slopeAt: () => slope, ...more });

test('the runs are packed, and the snow beside them is deep', () => {
  const snow = steep(0.1);
  assert.equal(snow.at(400, 300).deep, 0);
  assert.equal(snow.at(410, 300).deep, 0);
  assert.ok(snow.at(430, 300).deep > 0.7);
  assert.ok(snow.at(100, 300).deep > 0.7);
});

test('ice lies only where a run is steep, and only in patches', () => {
  const icy = (snow) => {
    let n = 0;
    for (let z = 80; z < 720; z += 2) for (let x = 390; x <= 410; x += 2) n += snow.at(x, z).ice > 0.5;
    return n / (320 * 11);
  };
  assert.equal(icy(steep(0.1)), 0);
  const share = icy(steep(0.35));
  assert.ok(share > 0.02 && share < 0.3, `${share}`);
  assert.equal(steep(0.35).at(200, 300).ice, 0);
});

test('trodden places and the jumps are packed', () => {
  const snow = steep(0.35, { flattened: [{ x: 200, z: 300, room: 20 }], packedAt: (x) => x > 600 });
  assert.equal(snow.at(200, 300).deep, 0);
  assert.deepEqual(snow.at(650, 300), { deep: 0, ice: 0 });
});

test('skiing presses powder down and hardens a run, until the groomers have been', () => {
  const snow = steep(0.1);
  const before = snow.at(100.5, 300.5).deep;
  const pass = (x, z) => {
    snow.wear(x, z);
    snow.wear(x, z + 2);
  };
  snow.wear(100.5, 300.5);
  assert.equal(snow.at(100.5, 300.5).deep, before, 'not under one on the way through');
  snow.wear(100.5, 302.5);
  assert.ok(snow.at(100.5, 300.5).deep < before * 0.75);
  for (let k = 0; k < 40; k++) pass(400.5, 300.5);
  assert.ok(Math.abs(snow.at(400.5, 300.5).ice - HARDEST) < 1e-9);
  assert.equal(snow.asGroomed(400.5, 300.5).ice, 0, 'a race takes no notice');
  snow.groom();
  assert.equal(snow.at(400.5, 300.5).ice, 0);
  assert.equal(snow.at(100.5, 300.5).deep, before);
});

test('new snow covers ice and softens the runs', () => {
  const snow = steep(0.35);
  const fresh = snow.asGroomed(400, 200);
  snow.covered = 1;
  assert.deepEqual(snow.asGroomed(400, 200), fresh, 'races are on groomed snow');
  for (let z = 80; z < 720; z += 8) {
    const { deep, ice } = snow.at(400, z);
    assert.equal(ice, 0);
    assert.ok(deep > 0.3);
  }
});

const south = Math.PI;
const ride = (under, seconds, controls = {}, { slope = 0.25, speed = 0, feel = 'balanced' } = {}) => {
  const s = new FreeSki((x, z) => -z * slope, () => [], () => 1e6, () => under);
  s.feel = FEEL[feel];
  s.start(0, 0, south, speed);
  let skid = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    s.step(1 / 60, controls);
    skid = Math.max(skid, s.skid);
  }
  return { s, skid };
};
const PACKED = { deep: 0, ice: 0 };
const POWDER = { deep: 1, ice: 0 };
const ICE = { deep: 0, ice: 1 };

test('powder is slower but never stops one on a real slope, and turns come round later', () => {
  const [hard, soft] = [PACKED, POWDER].map((u) => ride(u, 60).s.speed * 3.6);
  assert.ok(soft < hard - 15 && soft > 40, `${soft} against ${hard}`);
  assert.ok(ride(POWDER, 30, {}, { slope: 0.12 }).s.speed * 3.6 > 15);
  const turned = (u) => Math.abs(ride(u, 0.5, { steer: 1 }, { speed: 14 }).s.heading - south);
  const off = (u) => Math.min(turned(u), 2 * Math.PI - turned(u));
  assert.ok(off(POWDER) < off(PACKED) * 0.8);
});

test('ice lets the skis slide out of a hard turn and makes braking longer, less so for a relaxed skier', () => {
  const slip = (u, feel) => ride(u, 1.5, { steer: 1 }, { speed: 18, feel }).skid;
  assert.ok(slip(ICE) > slip(PACKED) + 2, `${slip(ICE)} against ${slip(PACKED)}`);
  assert.ok(slip(ICE, 'relaxed') < slip(ICE));
  const stops = (u) => ride(u, 3, { brake: 1 }, { speed: 15, slope: 0.1 }).s.speed;
  assert.ok(stops(ICE) > stops(PACKED) + 2);
  assert.ok(ride(ICE, 20, { brake: 1 }, { speed: 15 }).s.speed < 2, 'but one can still stop');
});

test('a landing is softer in powder', () => {
  const drop = (under) => {
    const s = new FreeSki(() => 0, () => [], () => 1e6, () => under);
    s.start(0, 0, south, 8);
    [s.y, s.eye, s.air] = [3, 4.7, 0.1];
    let most = 0;
    for (let t = 0; t < 1.5; t += 1 / 60) {
      s.step(1 / 60, {});
      most = Math.max(most, s.thump);
    }
    return most;
  };
  assert.ok(drop(POWDER) < drop(PACKED) * 0.6, `${drop(POWDER)} against ${drop(PACKED)}`);
});
