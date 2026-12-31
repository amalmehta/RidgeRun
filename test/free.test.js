import assert from 'node:assert/strict';
import test from 'node:test';
import { FEEL, FreeSki, GEAR, MARGIN, solids } from '../src/free.js';

const nothing = () => [];
const wide = () => 1e6;
const south = Math.PI;
const down = (steep) => (x, z) => -z * steep; // falls away to the south
const ride = (skier, seconds, controls, people) => {
  for (let t = 0; t < seconds; t += 1 / 60) skier.step(1 / 60, controls, people);
  return skier;
};
const on = (steep, heading = south, speed = 0) => {
  const s = new FreeSki(down(steep), nothing, wide);
  s.start(0, 0, heading, speed);
  return s;
};

test('left alone on a slope, a skier settles at a believable speed, faster where it is steeper', () => {
  const [easy, blue, black] = [0.12, 0.25, 0.5].map((g) => ride(on(g), 60).speed * 3.6);
  assert.ok(easy > 40 && easy < 60, `${easy}`);
  assert.ok(blue > 70 && blue < 90, `${blue}`);
  assert.ok(black > 100 && black < 130, `${black}`);
  assert.ok(ride(on(0.25), 60, { push: true }).speed * 3.6 > blue + 10, 'a tuck is faster');
});

test('steering turns the way it says, and a carved turn keeps most of its speed', () => {
  const right = ride(on(0.0, south, 15), 1, { steer: 1 });
  assert.ok(right.x < -1, 'facing south, right is west');
  assert.ok(right.speed > 13.5);
  assert.ok(ride(on(0.0, south, 15), 1, { steer: -1 }).x > 1);
});

test('turning across the slope and braking both stop a skier, who then stays put', () => {
  const across = ride(on(0.25, south, 15), 25, {});
  across.heading = Math.PI / 2;
  assert.ok(ride(across, 25).speed < 0.05);
  assert.ok(Math.abs(across.x) < 1e3);
  const z = across.z;
  assert.ok(Math.abs(ride(across, 10).z - z) < 0.2, 'edges hold');
  assert.ok(ride(on(0.25, south, 15), 6, { brake: 1 }).speed < 0.05);
});

test('nobody slides away backwards, and poles get one going on the flat', () => {
  assert.ok(ride(on(0.3, 0), 5).speed < 0.6);
  const poled = ride(on(0), 8, { push: true }).speed;
  assert.ok(poled > 2 && poled <= 4.1, `${poled}`);
});

test('a drop throws the skier into the air, and they land on the snow', () => {
  const s = new FreeSki((x, z) => (z > 20 ? -3 : 0), nothing, wide);
  s.start(0, 0, south, 14);
  let flew = 0;
  for (let k = 0; k < 240; k++) {
    s.step(1 / 60);
    flew = Math.max(flew, s.air);
    assert.ok(s.y >= s.heightAt(s.x, s.z) - 1e-9 && s.eye > s.heightAt(s.x, s.z) + 0.9);
  }
  assert.ok(flew > 0.6 && flew < 1, `${flew}`);
  assert.equal(s.air, 0);
});

test('trees, walls, people and the edge of the snow all stop a skier, and hidden trees do not', () => {
  const trees = { count: 1, x: [0], z: [20], tall: [12], hidden: [0] };
  const hit = (touching, people, inset = wide) => {
    const s = new FreeSki(() => 0, touching, inset);
    s.start(0.05, 0, south, 14);
    let most = 0;
    for (let k = 0; k < 300; k++) {
      s.step(1 / 60, {}, people);
      most = Math.max(most, s.hit);
      assert.deepEqual(touching(s.x, s.z).filter((c) => c.deep > 0.05), []);
    }
    return { most, z: s.z };
  };
  assert.ok(hit(solids(trees, [], [])).most > 5);
  assert.equal(hit(solids({ ...trees, hidden: [1] }, [], [])).most, 0);
  assert.ok(hit(solids({ count: 0 }, [], [{ x: 0, z: 30, angle: 0.4, long: 12, wide: 8 }])).most > 5);
  assert.ok(hit(solids({ count: 0 }, [{ x: 0, z: 12, room: 0.4 }], [])).most > 5);
  assert.ok(hit(nothing, [{ x: 0, z: 15 }]).most > 5);
  assert.ok(hit(nothing, [], (x, z) => 60 - z).z <= 60 - MARGIN + 0.01);
});

test('the result does not depend on how fast the screen draws', () => {
  const end = (hz) => {
    const s = on(0.3, south, 5);
    for (let k = 0; k < hz * 4; k++) s.step(1 / hz, { steer: k / hz < 2 ? 0.6 : -0.6 });
    return s;
  };
  const [a, b] = [end(30), end(120)];
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.6, `${Math.hypot(a.x - b.x, a.z - b.z)}`);
});

const post = solids({ count: 0 }, [{ x: 0, z: 6, room: 0.6 }], []);
test('running hard into something knocks a skier over, who gets up again and can ski away', () => {
  const s = new FreeSki(down(0.1), post, wide);
  s.start(0, 0, south, 12);
  let [fell, low, downFor] = [false, Infinity, 0];
  for (let t = 0; t < 6; t += 1 / 60) {
    s.step(1 / 60, {});
    if (s.fallen) [fell, downFor] = [true, downFor + 1 / 60];
    low = Math.min(low, s.pose({}).y - s.y);
  }
  assert.ok(fell);
  assert.ok(downFor > 2 && downFor < 3.5, `${downFor}`);
  assert.ok(low < 1.1 && low > 0.3, `${low}`);
  assert.equal(s.fallen, 0);
  assert.equal(s.lying, 0);
});

test('a relaxed skier stops without falling, and a gentle bump knocks nobody over', () => {
  for (const [feel, speed] of [['relaxed', 14], ['balanced', 4]]) {
    const s = new FreeSki(down(0.0), post, wide);
    s.start(0, 0, south, speed);
    s.feel = FEEL[feel];
    let hit = 0;
    for (let t = 0; t < 2; t += 1 / 60) {
      s.step(1 / 60, {});
      hit = Math.max(hit, s.hit);
      assert.equal(s.fallen, 0);
    }
    assert.ok(hit > 1);
  }
});

test('lively steering turns tighter than balanced, and relaxed wider', () => {
  const [relaxed, balanced, lively] = ['relaxed', 'balanced', 'lively'].map((feel) => {
    const s = on(0.15, south, 12);
    s.feel = FEEL[feel];
    ride(s, 0.6, { steer: 1 });
    return Math.abs(Math.atan2(Math.sin(s.heading - south), Math.cos(s.heading - south)));
  });
  assert.ok(relaxed < balanced * 0.9 && lively > balanced * 1.1, `${relaxed} ${balanced} ${lively}`);
});

test('dropping off an edge lands with a thump', () => {
  const s = new FreeSki((x, z) => (z > 10 ? 0 : 3), nothing, wide);
  s.start(0, 0, south, 10);
  let thump = 0;
  for (let t = 0; t < 3; t += 1 / 60) {
    s.step(1 / 60, {});
    thump = Math.max(thump, s.thump);
  }
  assert.ok(thump > 4, `${thump}`);
});

test('the edge of the detailed snow stops a skier without a fall or a knock', () => {
  const s = new FreeSki(down(0.1), nothing, (x, z) => 80 - z);
  s.start(0, 0, south, 15);
  for (let t = 0; t < 6; t += 1 / 60) {
    s.step(1 / 60, {});
    assert.deepEqual([s.hit, s.fallen], [0, 0]);
  }
  assert.ok(s.atEdge && s.speed < 1);
});

test('a snowboard is slower from edge to edge than skis, and loses less speed in powder', () => {
  const [skis, board] = [GEAR.skis, GEAR.board].map((gear) => {
    const turn = Object.assign(on(0, south, 12), { gear });
    ride(turn, 0.1, { steer: 1 });
    const deep = Object.assign(new FreeSki(down(0.25), nothing, wide, () => ({ deep: 1, ice: 0 })), { gear });
    deep.start(0, 0, south, 0);
    return { edge: turn.edge, powder: ride(deep, 40).speed };
  });
  assert.ok(board.edge < skis.edge * 0.75 && board.edge > 0.1, `${board.edge} ${skis.edge}`);
  assert.ok(board.powder > skis.powder + 1, `${board.powder} ${skis.powder}`);
});

test('an edge sets while a turn is held, turns harder for it, and the weight comes off on the way to the next', () => {
  const s = on(0.2, south, 14);
  s.step(1 / 60, { steer: 1 });
  const early = s.set;
  ride(s, 1.2, { steer: 1 });
  assert.ok(early < 0.1 && s.set > 0.8, `${early} ${s.set}`);
  const turned = (seconds) => {
    const t = on(0, south, 14);
    ride(t, seconds, { steer: 1 });
    const from = t.heading;
    t.step(1 / 60, { steer: 1 });
    return Math.abs(t.heading - from);
  };
  assert.ok(turned(1.4) > turned(0.5) * 1.1);
  let light = 0;
  for (let t = 0; t < 0.6; t += 1 / 60) {
    s.step(1 / 60, { steer: -1 });
    light = Math.max(light, s.lightness);
  }
  assert.ok(light > 0.9);
  assert.equal(ride(s, 0.5, { steer: -1 }).lightness, 0);
});

test('the weight comes off between turns on skis and board alike, however steering is set', () => {
  for (const gear of Object.values(GEAR)) for (const feel of Object.values(FEEL)) for (const long of [0.8, 1.5]) {
    const s = Object.assign(on(0.2, south, 14), { gear, feel });
    let light = 0;
    for (let k = 0; k < 4; k++) for (let t = 0; t < long; t += 1 / 60) {
      s.step(1 / 60, { steer: k % 2 ? 1 : -1 });
      light = Math.max(light, s.lightness);
    }
    assert.ok(light > 0.9, `${JSON.stringify(gear)} ${JSON.stringify(feel)} ${long}: ${light}`);
  }
});

test('edges hold a hard turn on packed snow, let go on ice, and catch again once it eases', () => {
  const turn = (ice) => {
    const s = new FreeSki(down(0.3), nothing, wide, () => ({ deep: 0, ice }));
    s.start(0, 0, south, 15);
    return ride(s, 2.5, { steer: 1 });
  };
  const packed = turn(0);
  assert.ok(packed.bite > 0.99 && packed.skid < 0.5, `${packed.bite} ${packed.skid}`);
  const icy = turn(0.7);
  assert.ok(icy.bite < 0.8 && icy.skid > 2, `${icy.bite} ${icy.skid}`);
  icy.snowAt = () => ({ deep: 0, ice: 0 });
  ride(icy, 1.5, {});
  assert.ok(icy.bite > 0.95 && icy.skid < 0.5, `${icy.bite} ${icy.skid}`);
});
