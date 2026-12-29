import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PENALTY, Race, WIDE, clock, setCourse } from '../src/gates.js';

const line = Array.from({ length: 801 }, (_, i) => [0, i]); // straight south, 800 m
const slope = (x, z) => 200 - z * 0.2;
const course = (open = () => true) => setCourse(line, 1, slope, open);
/** Ski through the given points at 10 m/s, in sixtieths of a second. */
const ski = (race, points) => {
  const said = [];
  let [x, z] = points[0];
  for (const [toX, toZ] of points.slice(1)) {
    const steps = Math.max(1, Math.ceil(Math.hypot(toX - x, toZ - z) * 6));
    const [fromX, fromZ] = [x, z];
    for (let k = 1; k <= steps; k++) {
      const [nx, nz] = [fromX + ((toX - fromX) * k) / steps, fromZ + ((toZ - fromZ) * k) / steps];
      const says = race.step(1 / 60, x, z, nx, nz);
      if (says) said.push(says);
      [x, z] = [nx, nz];
    }
  }
  return said;
};
const through = (gates) => [[0, 0], ...gates.flatMap((g) => [[g.x, g.z - 1], [g.x, g.z + 1]]), [0, 800]];

test('gates stand in order down the path, on alternate sides, with room between them', () => {
  const gates = course();
  assert.ok(gates.length > 14);
  for (let i = 1; i < gates.length; i++) assert.ok(gates[i].z - gates[i - 1].z > 20);
  const sides = gates.slice(1, -1).map((g) => g.side);
  assert.ok(sides.every((s, i) => !i || s === -sides[i - 1]));
  assert.ok(gates.every((g) => Math.abs(g.dz - 1) < 1e-9));
});

test('no gate stands where there is no room, and a short path gets no course', () => {
  const open = (x, z) => !(z > 300 && z < 420) && Math.abs(x) < 6;
  for (const g of course(open).slice(1, -1))
    for (const side of [-1, 1]) assert.ok(open(g.x + (side * WIDE) / 2, g.z), `${g.x}, ${g.z}`);
  assert.deepEqual(setCourse(line.slice(0, 90), 1, slope, () => true), []);
});

test('a clean run is timed from the start to the finish', () => {
  const gates = course();
  const race = new Race(gates);
  const said = ski(race, through(gates));
  assert.deepEqual([said[0], said.at(-1), race.missed, race.state], ['started', 'finished', 0, 'finished']);
  assert.equal(said.filter((s) => s === 'passed').length, gates.length - 2);
  let far = 0;
  for (let i = 1; i < gates.length; i++) far += Math.hypot(gates[i].x - gates[i - 1].x, gates[i].z - gates[i - 1].z);
  assert.ok(race.time > (far / 10) * 0.97 && race.time < (far / 10) * 1.15, `${race.time} for ${far} m`);
  const { time } = race;
  ski(race, [[0, 0], [0, 800]]);
  assert.equal(race.time, time);
});

test('each gate passed outside costs its penalty', () => {
  const gates = course();
  const race = new Race(gates);
  const around = through(gates);
  for (const i of [3, 4]) around[i][0] = gates[1].x + 9; // beside the first gate
  assert.ok(ski(race, around).includes('missed'));
  assert.equal(race.missed, 1);
  assert.ok(Math.abs(race.total - race.time - PENALTY) < 1e-9);
});

test('gates skipped from far away all count, and the race still ends', () => {
  const gates = course();
  const race = new Race(gates);
  ski(race, [[0, 0], [0, gates[0].z + 2], [200, gates[0].z + 3], [200, 700], [0, 740], [0, 800]]);
  assert.equal(race.state, 'finished');
  assert.ok(race.missed > 10, `${race.missed}`);
});

test('starting below the start line starts nothing', () => {
  const race = new Race(course());
  assert.deepEqual(ski(race, [[0, 60], [0, 800]]), []);
  assert.deepEqual([race.state, race.time, race.missed], ['ready', 0, 0]);
});

test('a pole that is hit says which one it is', () => {
  const gates = course();
  const race = new Race(gates);
  ski(race, [[0, 0], [0, gates[0].z + 2]]);
  const g = gates[1];
  race.step(1 / 60, g.x + WIDE / 2, g.z - 0.1, g.x + WIDE / 2, g.z + 0.1);
  assert.ok(race.brushed === 2 || race.brushed === 3);
});

test('times read as minutes, seconds and tenths', () => {
  assert.deepEqual([clock(0), clock(9.96), clock(83.46), clock(59.97)], ['0:00.0', '0:09.9', '1:23.4', '0:59.9']);
});

test('not even a thin trunk stands in the way through a gate, the start or the finish', () => {
  const trunks = [];
  for (let z = 5; z < 800; z += 23) trunks.push([Math.sin(z) * 9, z + 0.6]);
  for (const x of [0.5, -2]) trunks.push([x, 26.5], [x, 777.4]); // on the usual start and finish
  const free = (x, z) => trunks.every(([a, b]) => Math.hypot(a - x, b - z) > 0.6);
  const gates = course(free);
  assert.ok(gates.length > 6, `${gates.length}`);
  for (const g of gates)
    for (const [x, z] of trunks) {
      const [across, along] = [(z - g.z) * g.dx - (x - g.x) * g.dz, (x - g.x) * g.dx + (z - g.z) * g.dz];
      assert.ok(Math.abs(across) > g.half || Math.abs(along) > 8.5, `trunk ${x}, ${z} in the gate at ${g.x}, ${g.z}`);
    }
});
