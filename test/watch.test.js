import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Film, Follower, filmRun, track } from '../src/watch.js';

const slope = (x, z) => 500 - z * 0.3;
const bare = () => 0;
/** A run straight south at 12 m/s, swinging from side to side. */
const film = (seconds = 40, topAt = bare) => {
  const f = new Film();
  for (let t = 0; t < seconds; t += 1 / 60) {
    const [x, z] = [Math.sin(t) * 4, t * 12];
    f.add(1 / 60, { x, z, feet: slope(x, z), heading: Math.PI + Math.cos(t) * 0.3, going: Math.PI + Math.cos(t) * 0.3, speed: 12, edge: 0, skid: 0, air: 0, lying: 0, brake: 0, s: z });
  }
  return f;
};

test('the camera behind stays behind, above the snow, with the skier in the middle of the picture', () => {
  const follower = new Follower(slope, bare);
  const out = {};
  for (let t = 0; t < 30; t += 1 / 60) {
    const body = { x: Math.sin(t) * 6, z: t * 12, going: Math.PI + Math.cos(t) * 0.45 };
    body.feet = slope(body.x, body.z);
    follower.step(body, 0, 0, 1 / 60, out);
    const [dx, dz] = [body.x - out.x, body.z - out.z];
    const far = Math.hypot(dx, dz);
    assert.ok(far > 2 && far < 7.5, `${far} m away`);
    assert.ok(out.y > slope(out.x, out.z) + 1.4);
    const aside = Math.atan2(dx, -dz) - out.yaw;
    assert.ok(Math.abs(Math.atan2(Math.sin(aside), Math.cos(aside))) < 0.02);
    const down = Math.atan2(body.feet + 1 - out.y, far) - out.pitch;
    assert.ok(Math.abs(down) < 0.4, `skier ${down} off the middle`);
  }
});

test('it comes closer rather than stand in a tree', () => {
  const wood = (x, z) => (z < 97 ? 12 : 0);
  const out = new Follower(slope, wood).step({ x: 0, z: 100, feet: slope(0, 100), going: Math.PI }, 0, 0, 0.02, {});
  assert.ok(Math.hypot(out.x, out.z - 100) < 3, `${out.z}`);
});

test('a replay shows each moment as it was, and leaves out standing about', () => {
  const f = film(20);
  const now = f.at(10);
  assert.ok(Math.abs(now.z - 120) < 1.5 && Math.abs(now.x - Math.sin(now.z / 12) * 4) < 0.1);
  const stood = new Film();
  stood.rows = [...f.rows.slice(0, 50), ...Array.from({ length: 300 }, () => ({ ...f.rows[50], speed: 0 })), ...f.rows.slice(50)];
  assert.ok(Math.abs(stood.trimmed().long - f.long) < 1.2, `${stood.trimmed().long} s`);
  const down = new Film();
  down.rows = f.rows.map((r) => ({ ...r, speed: 0, lying: -1 }));
  assert.ok(Math.abs(down.trimmed().long - f.long) < 0.01, 'a fall is worth seeing');
  assert.equal(new Film().trimmed().long, 0);
});

test('only the last ten minutes are kept', () => {
  const f = new Film();
  for (let k = 0; k < 7000; k++) f.add(0.1, { x: k });
  assert.ok(f.rows.length <= 6000 && f.rows.at(-1).x === 6999);
});

test('shots follow one another, from open spots beside the run with the skier in view', () => {
  const trees = (x, z) => (x < -8 || Math.hypot(x - 10, z - 250) < 6 ? 15 : 0);
  const f = film();
  const shots = filmRun(f, { heightAt: slope, topAt: trees, inside: (x, z) => Math.hypot(x - 10, z - 60) < 5 });
  assert.equal(shots[0].from, 0);
  assert.ok(Math.abs(shots.at(-1).to - f.long) < 1e-9);
  shots.forEach((s, i) => i && assert.equal(s.from, shots[i - 1].to));
  const beside = shots.filter((s) => s.x !== undefined);
  assert.ok(beside.length > shots.length / 2, `${beside.length} of ${shots.length}`);
  for (const s of beside) {
    assert.ok(trees(s.x, s.z) === 0 && Math.hypot(s.x - 10, s.z - 60) >= 5);
    assert.ok(s.y > slope(s.x, s.z) + 1.5);
    for (const r of f.rows.slice(s.from * 10, s.to * 10)) assert.ok(Math.hypot(r.x - s.x, r.z - s.z) >= 5, 'nobody skis into the camera');
  }
});

test('with nowhere to stand, the run is filmed from behind', () => {
  assert.ok(filmRun(film(), { heightAt: slope, topAt: (x) => (Math.abs(x) > 3 ? 20 : 0), inside: () => false }).every((s) => s.x === undefined));
});

test('a camera beside the run keeps the skier in the picture, nearer when far', () => {
  const [shot, aimed, out] = [{ x: 12, y: slope(12, 60) + 2.2, z: 60 }, {}, {}];
  let last;
  for (let t = 0; t < 9; t += 1 / 60) {
    const [x, z] = [0, t * 12];
    track(shot, { x, z, feet: slope(x, z) }, aimed, 1 / 60, out);
    const off = Math.atan2(x - shot.x, shot.z - z) - out.yaw;
    assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) * out.zoom < 0.32, `off by ${off} at ${t}`);
    assert.ok(out.zoom >= 1 && out.zoom <= 3.2);
    if (last) assert.ok(Math.abs(out.zoom - last) < 0.1);
    last = out.zoom;
  }
});

test('a replay can be moved to a place on the run', () => {
  const f = film();
  f.rows.forEach((r, i) => (r.s = i * 2));
  assert.ok(Math.abs(f.timeAt(100) - 5) < 1e-9);
  assert.equal(f.timeAt(-10), 0);
  assert.ok(Math.abs(f.timeAt(1e9) - f.long) < 1e-9);
});
