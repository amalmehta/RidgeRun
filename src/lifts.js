// The chairlifts near the run. Lines, towers and seats per chair come from OpenStreetMap and most tower heights
// from the lidar (tools/build_lifts.py). Shapes, colours, speed and who is riding are invented.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cross, dot, float, max, mix, normalLocal, normalize, positionGeometry, screenSize, select, varying, vec3, vec4,
} from 'three/tsl';
import { Shape, painted } from './painted.js';

export const SPEED = 5; // metres per second; usual for a fast chairlift
export const APART = 29; // metres between chairs, near what Sky Express needs for its mapped 2,400 people an hour
export const GAUGE = 3; // metres from the middle line to each rope
/**
 * How many metres off someone is still drawn on a picture `tall` pixels high: about until they are two pixels wide.
 * own: their number, so that a group never blinks out all at once.
 */
export const sightOf = (tall, own) => 0.55 * tall * (0.85 + 0.3 * own);
const DROP = 0.6; // metres from a tower's measured top down to the rope
const DOCK = 3.6; // metres above the snow at each end, so a seat arrives at knee height
const AT_END = 12; // metres from a lift's end within which a mapped building is its station
const SAG = 0.00035; // metres of sag per square metre of span, up to
const MOST_SAG = 0.03; // of the span: a longer one is pulled tighter
const HANGS = 3.6; // metres from the rope down to a rider's skis
const CLEAR = 3; // metres kept between those skis and the snow, wherever the towers are tall enough
const WALK = 400; // metres from the top of a lift within which a run counts as starting there
const STEEL = [0.2, 0.21, 0.22];
const PAINT = [0.1, 0.13, 0.12];
const PALE = [0.5, 0.52, 0.53];
const WHITE = [0.9, 0.91, 0.93];
const PAD = [0.03, 0.05, 0.12];

/**
 * Sorts the buildings near the run into lift stations and lodges. Every lift end gets a station: the mapped
 * building if there is one, or one of the usual size.
 */
export function findStations(lifts, buildings) {
  const taken = new Set();
  const stations = lifts.flatMap(({ posts }) => [[posts[0], posts[1]], [posts.at(-1), posts.at(-2)]].map(([end, next]) => {
    const from = (b) => Math.hypot(b.x - end.x, b.z - end.z);
    const [found] = buildings.filter((b) => !taken.has(b) && from(b) < AT_END).sort((a, b) => from(a) - from(b));
    if (found) taken.add(found);
    const { x, z, angle, long, wide } = found ?? { x: end.x, z: end.z, angle: Math.atan2(next.z - end.z, next.x - end.x), long: 20, wide: 7.5 };
    return { x, y: end.ground, z, angle, long, wide: Math.max(wide, 2 * GAUGE + 1.4), eave: 5.7, ridge: 6.1 };
  }));
  return { stations, lodges: buildings.filter((b) => !taken.has(b)) };
}

/** One lift, ready to be asked where a chair is. heightAt: the snow. */
export function stringLift({ name, seats, ends, towers }, heightAt) {
  const posts = [[...ends[0], DOCK + DROP], ...towers, [...ends[1], DOCK + DROP]].map(([x, z, tall]) => ({ x, z, tall, ground: heightAt(x, z) }));
  if (posts[0].ground > posts.at(-1).ground) posts.reverse();
  let far = 0;
  posts.forEach((p, i) => {
    if (i) far += Math.hypot(p.x - posts[i - 1].x, p.z - posts[i - 1].z);
    p.at = far;
    p.rope = p.ground + p.tall - DROP;
  });
  // How far each span hangs. Next to a station the rope comes down to the snow anyway, so only the others are kept clear.
  for (let i = 1; i < posts.length; i++) {
    const [a, b] = [posts[i - 1], posts[i]];
    const span = b.at - a.at;
    b.sag = Math.min(SAG * span * span, MOST_SAG * span);
    if (i === 1 || i === posts.length - 1) continue;
    for (let t = 0.05; t < 1; t += 0.05) {
      const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
      const [nx, nz] = [(-(b.z - a.z) / span) * GAUGE, ((b.x - a.x) / span) * GAUGE];
      const snow = Math.max(heightAt(x + nx, z + nz), heightAt(x - nx, z - nz));
      b.sag = Math.max(0, Math.min(b.sag, (a.rope + (b.rope - a.rope) * t - HANGS - CLEAR - snow) / (4 * t * (1 - t))));
    }
  }
  return { name, seats, posts, length: far };
}

/** Where the rope is, s metres from the bottom: x, height, z, and the level direction uphill. */
export function ropeAt({ posts, length }, s, out = {}) {
  const at = Math.min(length, Math.max(0, s));
  let k = 1;
  while (k < posts.length - 1 && posts[k].at < at) k++;
  const [a, b] = [posts[k - 1], posts[k]];
  const span = b.at - a.at || 1;
  const t = (at - a.at) / span;
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.y = a.rope + (b.rope - a.rope) * t - b.sag * 4 * t * (1 - t);
  out.past = Math.min(at - a.at, b.at - at); // metres from the nearer tower
  out.dx = (b.x - a.x) / span;
  out.dz = (b.z - a.z) / span;
  return out;
}

/** Where a chair is after `gone` metres round the loop: up on the right-hand side, round the top, and down. */
export function chairAt(lift, gone, out = {}) {
  const turn = Math.PI * GAUGE;
  const loop = 2 * (lift.length + turn);
  const s = ((gone % loop) + loop) % loop;
  const up = s < lift.length + turn;
  const along = up ? s : s - lift.length - turn;
  const round = Math.max(0, along - lift.length) / GAUGE; // radians round the end wheel
  ropeAt(lift, up ? along : lift.length - along, out);
  const [sin, cos] = [Math.sin(round), Math.cos(round)];
  const way = up ? 1 : -1;
  const [fx, fz] = [out.dx * way, out.dz * way]; // the way it is going
  // Right of the way it goes, then swinging round to the other side.
  out.x += (-fz * cos + fx * sin) * GAUGE;
  out.z += (fx * cos + fz * sin) * GAUGE;
  out.yaw = Math.atan2(fx, -fz) - round;
  out.up = up && along < lift.length; // riders get off as the chair reaches the top wheel, under the housing
  return out;
}

/** How far a chair swings, in radians. p: from chairAt(). Set rocking by each tower's wheels, then settling; the wind keeps it from ever hanging still. */
const swingOf = (p, start, seconds) => (0.016 + 0.05 * Math.exp(-p.past / 14)) * Math.sin(seconds * 1.85 + start * 1.7);

/** Where the hips of someone `side` metres from the middle of a chair are. */
const seated = (p, swing, side, out) => {
  const [sin, cos] = [Math.sin(p.yaw), Math.cos(p.yaw)];
  const back = -0.02 - 2.87 * Math.sin(swing);
  out[0] = p.x + side * cos - back * sin;
  out[1] = p.y - 2.87 * Math.cos(swing);
  out[2] = p.z + side * sin + back * cos;
  out[3] = p.yaw;
  return out;
};

/** Lifts to ride from (x, z): their bottoms within `reach` metres, the ones that lead back to `start` first. */
export function liftsFrom(lifts, [x, z], reach, start) {
  const from = ({ posts: [p] }) => Math.hypot(p.x - x, p.z - z);
  const leads = ({ posts }) => (Math.hypot(posts.at(-1).x - start[0], posts.at(-1).z - start[1]) < WALK ? 0 : 1);
  return lifts.filter((l) => from(l) < reach).sort((a, b) => leads(a) - leads(b) || from(a) - from(b)).slice(0, 2);
}

/** Runs to ski from the top of a lift, nearest first. Where none starts close by, the two nearest. */
export function runsFrom(lift, runs) {
  const top = lift.posts.at(-1);
  const by = runs.map((run) => ({ run, away: Math.hypot(run.line[0][0] - top.x, run.line[0][1] - top.z) })).sort((a, b) => a.away - b.away);
  const near = by.filter((r) => r.away < WALK).slice(0, 6);
  return (near.length ? near : by.slice(0, 2)).map((r) => r.run);
}

const chair = (seats) => {
  const s = new Shape();
  const wide = seats * 0.52;
  s.bar([0, 0.05, 0], [0, -2.1, 0.35], 0.035, STEEL, 5);
  s.box([0, 0, 0], [0.12, 0.12, 0.5], PAINT);
  s.bar([-wide / 2, -2.1, 0.35], [wide / 2, -2.1, 0.35], 0.03, STEEL, 5);
  for (const x of [-wide / 2, wide / 2]) s.bar([x, -2.1, 0.35], [x, -2.95, 0.1], 0.028, STEEL, 5).bar([x, -2.95, 0.1], [x, -2.95, -0.4], 0.028, STEEL, 5);
  s.box([0, -2.95, -0.12], [wide, 0.07, 0.48], PAD).box([0, -2.6, 0.16], [wide, 0.5, 0.06], PAD);
  return s;
};

/**
 * A seated skier, hips at the origin, facing -z. The jacket's colour comes from the rider's own number. whole: false
 * for only what one sees of oneself.
 */
const rider = (whole = true) => {
  const [jacket, trousers, dark] = [[1, 1, 1, 1], [0.05, 0.055, 0.07], [0.03, 0.03, 0.035]];
  const s = new Shape();
  if (whole) {
    s.cloth([
      [[-0.05, 0.06, 0.05], [-0.07, 0.48, 0.07], 0.15, 0.135], [[0.05, 0.06, 0.05], [0.07, 0.48, 0.07], 0.15, 0.135], [[0, 0.5, 0.07], [0, 0.62, 0.05], 0.12, 0.085],
      ...[-1, 1].flatMap((x) => [[[x * 0.1, 0.52, 0.07], [x * 0.19, 0.52, 0.07], 0.09, 0.08], [[x * 0.19, 0.52, 0.07], [x * 0.24, 0.27, -0.02], 0.08, 0.06], [[x * 0.24, 0.27, -0.02], [x * 0.23, 0.2, -0.22], 0.06, 0.05]]),
    ], jacket, { hem: -0.02, melt: 0.06, cell: 0.045 });
    s.ball([0, 0.77, 0.04], 0.132, dark, [0.96, 0.98, 1.08], 12);
    s.ball([0, 0.71, 0.02], 0.1, [0.38, 0.23, 0.16], [0.92, 1.15, 1], 10).ball([0, 0.745, -0.034], 0.094, [0.28, 0.13, 0.03], [0.98, 0.45, 0.8], 12); // a face, and goggles
  }
  s.cloth([-0.1, 0.1].flatMap((x) => [[[x, 0.05, 0.02], [x, 0.03, -0.42], 0.088, 0.078], [[x, 0.03, -0.42], [x, -0.4, -0.46], 0.075, 0.075]]), trousers, { hem: -0.42, melt: 0.03, cell: 0.045 });
  for (const x of [-0.1, 0.1]) {
    s.box([x, -0.47, -0.5], [0.1, 0.12, 0.28], dark).box([x, -0.54, -0.55], [0.08, 0.02, 1.6], [0.35, 0.09, 0.06]);
    if (whole) s.ball([x * 2.3, 0.19, -0.24], 0.052, dark, [1, 1, 1], 10);
  }
  return s;
};
const BLUE_JACKET = 0.152; // the rider's own
export const JACKETS = [[0.42, 0.05, 0.04], [0.03, 0.14, 0.38], [0.5, 0.3, 0.03], [0.04, 0.22, 0.2], [0.05, 0.05, 0.06], [0.45, 0.42, 0.38], [0.25, 0.05, 0.22]];

/** The jacket colour for an owner's number from 0 to 1. */
export const jacketOf = (own) => {
  const pick = (k) => (k === JACKETS.length - 1 ? vec3(...JACKETS[k]) : select(own.lessThan((k + 1) / JACKETS.length), vec3(...JACKETS[k]), pick(k + 1)));
  return pick(0);
};

/** Boxes that stand in for the towers in the trees' shadow map. */
export const liftShades = (lifts) => lifts.flatMap(({ posts }) =>
  posts.slice(1, -1).map(({ x, z, ground, tall }) => ({ x, y: ground, z, angle: 0, long: 0.9, wide: 0.9, eave: tall - 0.1, ridge: tall })));

export class Lifts {
  constructor(list, heightAt) {
    this.lifts = list.map((l) => stringLift(l, heightAt));
    this.chairs = this.lifts.flatMap((lift) => {
      const loop = 2 * (lift.length + Math.PI * GAUGE);
      const count = Math.round(loop / APART);
      return Array.from({ length: count }, (_, i) => ({ lift, loop, start: (i * loop) / count }));
    });
    // Invented: about six seats in ten are taken on the way up. Nobody rides down.
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const c of this.chairs) c.riders = Array.from({ length: c.lift.seats }, (_, k) => ({ side: (k - (c.lift.seats - 1) / 2) * 0.52, own: random(), here: random() < 0.6 })).filter((r) => r.here);
  }

  /** Take a seat on the chair that has just come round the bottom of a lift. seconds: as for move(). */
  board(lift, seconds) {
    const gone = (c) => (c.start + seconds * SPEED) % c.loop;
    const chair = this.chairs.filter((c) => c.lift === lift).reduce((a, b) => (gone(b) < gone(a) ? b : a));
    // The outside seat, with nothing between it and the view.
    this.aboard = { chair, side: ((lift.seats - 1) / 2) * 0.52, seat: [0, 0, 0, 0], outside: false }; // outside: seen from elsewhere
    return this.aboard;
  }

  /** Where the rider on board is: metres up the lift, and the hips' place and heading in `seat`. */
  ridden(seconds) {
    const { chair, side, seat } = this.aboard;
    const p = chairAt(chair.lift, chair.start + seconds * SPEED);
    seated(p, swingOf(p, chair.start, seconds), side, seat);
    return { seat, gone: (chair.start + seconds * SPEED) % chair.loop };
  }

  /** stations: from findStations(). */
  build(light, stations) {
    const group = new THREE.Group();
    const still = (shape, name) => {
      const g = shape.geometry(THREE.BufferGeometry);
      const mesh = new THREE.Mesh(g, painted(name, { place: positionGeometry, facing: normalLocal, colour: varying(attribute('paint', 'vec4'), `v${name}Paint`).rgb, clear: 0.8 }, light));
      mesh.frustumCulled = false;
      group.add(mesh);
    };
    const frame = new Shape();
    for (const { posts } of this.lifts)
      posts.forEach((p, i) => {
        const [a, b] = [posts[Math.max(0, i - 1)], posts[Math.min(posts.length - 1, i + 1)]];
        const long = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [dx, dz] = [(b.x - a.x) / long, (b.z - a.z) / long];
        /** metres along the lift, up from the snow, and to the right, as a place in the scene. */
        const at = (along, up, right) => [p.x + dx * along - dz * right, p.ground + up, p.z + dz * along + dx * right];
        const turn = new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz));
        const top = p.tall - DROP;
        if (i && i < posts.length - 1) {
          frame.bar(at(0, -1.5, 0), at(0, p.tall, 0), 0.42, STEEL, 10, 0.3);
          frame.box(at(0, p.tall - 0.12, 0), [GAUGE * 2 + 0.5, 0.35, 0.4], STEEL, turn);
          for (const side of [-GAUGE, GAUGE]) {
            frame.box(at(0, top + 0.02, side), [0.16, 0.3, 2.6], PAINT, turn);
            frame.box(at(0, p.tall + 0.2, side), [0.7, 0.05, 2.8], STEEL, turn);
          }
          frame.box(at(0, 1.1, 0), [1.1, 2.4, 1.1], [0.42, 0.13, 0.03], turn); // the pad skiers bounce off
        }
      });
    // Each station: a long housing on two legs, where chairs let go of the rope, with snow on top.
    for (const { x, y, z, angle, long, wide } of stations) {
      const turn = new THREE.Matrix4().makeRotationY(-angle);
      const part = (along, up, size, colour) => frame.box([x + Math.cos(angle) * along, y + up, z + Math.sin(angle) * along], size, colour, turn);
      part(0, 4.65, [long, 1.7, wide], PAINT);
      part(0, 4.3, [long + 0.06, 0.35, wide + 0.06], PALE);
      part(0, 5.75, [long - 0.3, 0.5, wide - 0.3], WHITE);
      for (const along of [-long * 0.27, long * 0.27]) part(along, -1.5, [1.1, 11, 1.1], STEEL);
    }
    still(frame, 'Tower');
    group.add(this.ropes(light));

    // Chairs and riders: one entry each, moved every frame.
    const moving = (shape, count, name, tinted) => {
      const g = shape.geometry();
      const place = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const own = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('place', place);
      g.setAttribute('own', own);
      g.instanceCount = count;
      const at = attribute('place', 'vec4');
      const [s, c] = [at.w.sin(), at.w.cos()];
      // A chair hangs from its grip, which is the origin, so it swings about it. Its own number is how far.
      const hung = (v) => {
        if (tinted) return v;
        const a = attribute('own', 'float');
        return vec3(v.x, v.y.mul(a.cos()).sub(v.z.mul(a.sin())), v.y.mul(a.sin()).add(v.z.mul(a.cos())));
      };
      const turned = (v) => vec3(v.x.mul(c).sub(v.z.mul(s)), v.y, v.x.mul(s).add(v.z.mul(c)));
      const paint = varying(attribute('paint', 'vec4'), `v${name}Paint`);
      const colour = tinted ? mix(paint.rgb, varying(jacketOf(attribute('own', 'float')), `v${name}Jacket`), paint.w) : paint.rgb;
      const mesh = new THREE.Mesh(g, painted(name, { place: turned(hung(positionGeometry)).add(at.xyz), facing: turned(hung(normalLocal)), colour, settles: 0.4 }, light));
      mesh.frustumCulled = false;
      group.add(mesh);
      return { mesh, place, own };
    };
    this.sets = [...new Set(this.lifts.map((l) => l.seats))].map((seats) => {
      const chairs = this.chairs.filter((c) => c.lift.seats === seats);
      return { chairs, ...moving(chair(seats), chairs.length, `Chair${seats}`, false) };
    });
    this.riders = moving(rider(), this.chairs.reduce((n, c) => n + c.riders.length, 1), 'Rider', true);
    this.legs = moving(rider(false), 1, 'Legs', true);
    this.legs.own.array[0] = BLUE_JACKET;
    this.move(0);
    return group;
  }

  /** The hauling ropes: ribbons that face the camera and never get thinner than a pixel, only fainter. */
  ropes({ throughAir, curve, around, sunlight }) {
    const [position, ahead, side, index] = [[], [], [], []];
    for (const lift of this.lifts)
      for (const right of [-GAUGE, GAUGE]) {
        // A point every 8 m or less, and one at every tower, where the rope is highest.
        const stops = lift.posts.flatMap(({ at }, i) => {
          if (!i) return [0];
          const from = lift.posts[i - 1].at;
          const cuts = Math.max(1, Math.ceil((at - from) / 8));
          return Array.from({ length: cuts }, (_, k) => from + ((at - from) * (k + 1)) / cuts);
        });
        stops.forEach((s, i) => {
          const r = ropeAt(lift, s);
          const [low, high] = [Math.max(0, s - 0.5), Math.min(lift.length, s + 0.5)];
          const climb = (ropeAt(lift, high).y - ropeAt(lift, low).y) / (high - low);
          for (const edge of [-1, 1]) {
            position.push(r.x - r.dz * right, r.y, r.z + r.dx * right);
            ahead.push(r.dx, climb, r.dz);
            side.push(edge);
          }
          const k = position.length / 3 - 4;
          if (i) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        });
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('ahead', new THREE.Float32BufferAttribute(ahead, 3));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(side, 1));
    g.setIndex(index);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false });
    const away = positionGeometry.sub(cameraPosition);
    const distance = away.length();
    const half = float(0.025);
    const least = distance.div(screenSize.y).mul(0.75); // about three quarters of a pixel each way
    const width = max(half, least);
    const out = normalize(cross(attribute('ahead', 'vec3'), away)).mul(width).mul(attribute('edge', 'float'));
    const level = positionGeometry.xz.sub(cameraPosition.xz);
    m.positionNode = positionGeometry.add(out).sub(vec3(0, dot(level, level).mul(curve), 0));
    const point = varying(m.positionNode, 'vRope');
    const strength = varying(half.div(width), 'vRopeStrength');
    m.colorNode = Fn(() => vec4(throughAir(around(vec3(0, 1, 0)).max(0).add(sunlight.mul(0.5)).mul(0.08 / Math.PI), point), strength))();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    return mesh;
  }

  /** How loud the nearest tower's wheels are at a spot, 0 to 1. */
  loudness({ x, z }) {
    let near = Infinity;
    for (const { posts } of this.lifts) for (const p of posts) near = Math.min(near, (p.x - x) ** 2 + (p.z - z) ** 2);
    return Math.exp(-Math.sqrt(near) / 24);
  }

  /** Put every chair where it is `seconds` after the start. eye, optional: riders too far from it to see on a picture `tall` pixels high are left out. */
  move(seconds, eye, tall = 1000) {
    const p = {};
    const spot = [0, 0, 0, 0];
    let r = 0;
    if (!this.sets) return; // not made yet
    const { riders, aboard } = this;
    for (const { chairs, place, own: swings } of this.sets) {
      chairs.forEach((c, i) => {
        chairAt(c.lift, c.start + seconds * SPEED, p);
        place.array.set([p.x, p.y, p.z, p.yaw], i * 4);
        const swing = swingOf(p, c.start, seconds);
        swings.array[i] = swing;
        if (!p.up) return;
        const away = eye ? Math.sqrt((p.x - eye.x) ** 2 + (p.z - eye.z) ** 2) : 0;
        const mine = aboard?.chair === c ? aboard : null;
        if (mine) {
          seated(p, swing, mine.side, spot);
          this.legs.place.array.set(spot);
          this.legs.place.needsUpdate = true;
          if (mine.outside) {
            riders.place.array.set(spot, r * 4);
            riders.own.array[r++] = BLUE_JACKET;
          }
        }
        for (const { side, own } of c.riders) {
          if (mine && Math.abs(side - mine.side) < 0.1) continue; // that seat is taken
          if (away > sightOf(tall, own)) continue;
          riders.place.array.set(seated(p, swing, side, spot), r * 4);
          riders.own.array[r++] = own;
        }
      });
      place.needsUpdate = swings.needsUpdate = true;
    }
    this.legs.mesh.visible = Boolean(aboard && !aboard.outside);
    riders.mesh.geometry.instanceCount = r;
    riders.place.needsUpdate = riders.own.needsUpdate = true;
  }
}
