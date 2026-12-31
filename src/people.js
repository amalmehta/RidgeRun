// What people look like: skiers, snowboarders and those standing about, and the clothes they wear. All invented.
import * as THREE from 'three/webgpu';
import { attribute, clamp, float, fract, mix, normalLocal, positionGeometry, select, smoothstep, varying, vec2, vec3 } from 'three/tsl';
import { jacketOf } from './lifts.js';
import { outside } from './cloth.js';
import { Shape, ofThing, onePerScene, painted } from './painted.js';

const TROUSERS = [[0.05, 0.055, 0.07], [0.12, 0.1, 0.075], [0.03, 0.06, 0.13], [0.2, 0.2, 0.2], [0.06, 0.09, 0.06]];
const HELMETS = [[0.03, 0.03, 0.035], [0.55, 0.55, 0.54], [0.05, 0.14, 0.3], [0.34, 0.05, 0.04], [0.09, 0.1, 0.11]];
// The number after a colour says whose it really is: 1 jacket, 2 trousers, 3 helmet, 4 skis or board, 5 skin.
const [JACKET, LEGS, HELMET, BASE, SKIN] = [1, 2, 3, 4, 5].map((whose) => [1, 1, 1, whose]);
// Up to 0.4 more says how far down an arm something is, from the shoulder to the hand, so that arms can move by themselves.
const along = (colour, arm) => [...colour.slice(0, 3), (colour[3] ?? 0) + 0.4 * arm];
const BOARDS = [[0.4, 0.09, 0.05], [0.05, 0.05, 0.06], [0.05, 0.2, 0.42], [0.5, 0.48, 0.44], [0.1, 0.3, 0.16], [0.5, 0.3, 0.04]];
const SKINS = [[0.5, 0.31, 0.22], [0.38, 0.22, 0.14], [0.22, 0.11, 0.06], [0.1, 0.05, 0.03]];
const [DARK, LIPS, LENS] = [[0.03, 0.03, 0.035], [0.27, 0.07, 0.06], [0.28, 0.13, 0.03]];

const head = (s, z = -0.15) => {
  s.bar([0, 1.37, z + 0.045], [0, 1.49, z + 0.005], 0.112, JACKET, 16, 0.088); // a collar, up to the chin
  s.ball([0, 1.555, z], 0.1, SKIN, [0.92, 1.15, 1], 14).ball([0, 1.62, z + 0.014], 0.132, HELMET, [0.96, 0.95, 1.1], 18);
  // A nose and a mouth, in what the goggles leave free.
  s.bar([0, 1.575, z - 0.09], [0, 1.535, z - 0.118], 0.012, SKIN, 6, 0.018).ball([0, 1.532, z - 0.106], 0.019, SKIN, [1.15, 0.75, 1]);
  s.ball([0, 1.497, z - 0.082], 0.024, LIPS, [1.15, 0.3, 0.55]);
  // Goggles wrap round the face, with a dark frame behind the lens and a strap round the helmet.
  s.ball([0, 1.585, z - 0.052], 0.1, DARK, [1.02, 0.52, 0.78], 16).ball([0, 1.587, z - 0.064], 0.092, LENS, [0.98, 0.45, 0.8], 16);
  s.bar([0, 1.585, z + 0.014], [0, 1.617, z + 0.014], 0.1345, DARK, 18);
};
/** A jacket, from the hem to the shoulders and down both sleeves in one piece, and the gloves. arms: [elbow, hand] for each side. */
const jacket = (s, arms) => {
  const limbs = [
    [[-0.055, 0.72, 0.075], [-0.035, 1.12, -0.01], 0.172, 0.135], [[0.055, 0.72, 0.075], [0.035, 1.12, -0.01], 0.172, 0.135], // hips to waist
    [[-0.035, 1.12, -0.01], [-0.075, 1.29, -0.075], 0.135, 0.145], [[0.035, 1.12, -0.01], [0.075, 1.29, -0.075], 0.135, 0.145], // to the chest
    [[0, 1.32, -0.09], [0, 1.42, -0.11], 0.11, 0.09],
  ];
  const trunk = [...limbs];
  const sleeves = arms.map(([way, elbow, hand]) => {
    const shoulder = [way * 0.185, 1.345, -0.09];
    trunk.push([[way * 0.1, 1.345, -0.09], shoulder, 0.092, 0.084]);
    s.ball(hand, 0.056, along(DARK, 1), [0.9, 1, 1.25], 10);
    return [[shoulder, elbow, 0.084, 0.064], [elbow, hand, 0.064, 0.05]];
  });
  const part = (p, [a, b]) => {
    const u = b.map((v, k) => v - a[k]);
    return Math.min(1, Math.max(0, u.reduce((sum, v, k) => sum + v * (p[k] - a[k]), 0) / u.reduce((sum, v) => sum + v * v, 0)));
  };
  const colour = (...p) => {
    const [upper, lower] = sleeves[Math.sign(p[0]) === arms[0][0] ? 0 : 1];
    const [body, arm, fore] = [trunk, [upper, lower], [lower]].map((limbs) => outside(limbs, 0.001, ...p));
    const down = fore <= outside([upper], 0.001, ...p) ? 0.5 + part(p, lower) / 2 : part(p, upper) / 2;
    return along(JACKET, down * Math.min(1, Math.max(0, (body - arm) / 0.05)));
  };
  s.cloth([...trunk, ...sleeves.flat()], colour, { hem: 0.82, melt: 0.06, cell: 0.048 });
};
/** Trousers in one piece, and boots. legs: [hip, knee, ankle, toe] each. */
const trousers = (s, legs) => {
  s.cloth(legs.flatMap(([hip, knee, ankle]) => [[hip, knee, 0.108, 0.088], [knee, ankle, 0.088, 0.098]]), LEGS, { hem: 0.235, melt: 0.035, cell: 0.048 });
  for (const [, , ankle, toe] of legs) {
    // A boot: a cuff up the shin, and a foot, round at the toe.
    const [along, turn] = [Math.hypot(...toe), new THREE.Matrix4().makeRotationY(Math.atan2(-toe[0], -toe[1]))];
    const [tx, tz] = [toe[0] / along, toe[1] / along];
    s.bar([ankle[0], ankle[1] + 0.05, ankle[2]], [ankle[0] + tx * 0.03, 0.1, ankle[2] + tz * 0.03], 0.078, DARK, 12, 0.068);
    s.box([ankle[0] + tx * 0.02, 0.085, ankle[2] + tz * 0.02], [0.105, 0.07, 0.24], DARK, turn);
    s.bar([ankle[0] + tx * 0.02, 0.105, ankle[2] + tz * 0.02], [ankle[0] + tx * 0.14, 0.095, ankle[2] + tz * 0.14], 0.055, DARK, 10, 0.045);
    s.bar([ankle[0] + tx * 0.14, 0.05, ankle[2] + tz * 0.14], [ankle[0] + tx * 0.14, 0.12, ankle[2] + tz * 0.14], 0.053, DARK, 12, 0.045);
  }
};

/** A skier, 1.75 m tall, feet at the origin, facing -z, knees bent. skis: false for someone standing at ease, their skis and poles left outside. */
export const figure = (skis = true) => (made[skis] ??= sewn(skis));
const made = {}; // the same few people stand in for everyone
const sewn = (skis) => {
  const s = new Shape();
  trousers(s, [-0.14, 0.14].map((x) => (skis ? [[x * 0.72, 0.84, 0.055], [x, 0.55, -0.15], [x, 0.27, 0.03], [0, -1]] : [[x * 0.68, 0.84, 0.04], [x * 0.85, 0.56, 0.0], [x, 0.27, 0.05], [x * 2, -1]])));
  for (const x of [-0.14, 0.14]) {
    if (skis) {
      s.box([x, 0.03, -0.05], [0.082, 0.022, 1.6], BASE).box([x, 0.055, -0.92], [0.078, 0.018, 0.18], BASE, new THREE.Matrix4().makeRotationX(0.35));
      s.box([x, 0.06, 0.02], [0.07, 0.035, 0.36], DARK);
    }
  }
  // At ease one arm hangs, and one is raised in talk.
  jacket(s, [-1, 1].map((x) => (skis ? [x, [x * 0.33, 1.12, -0.17], [x * 0.3, 1.04, -0.44]] : [x, [x * 0.32, 1.1, -0.07], x < 0 ? [x * 0.31, 0.88, -0.24] : [x * 0.24, 1.12, -0.36]])));
  head(s);
  for (const x of [-1, 1]) {
    if (skis) s.bar([x * 0.3, 1.12, -0.46], [x * 0.41, 0.3, 0.32], 0.011, (_, y) => along(DARK, y > 0.7 ? 1 : 0), 5).bar([x * 0.4, 0.36, 0.27], [x * 0.402, 0.35, 0.28], 0.045, DARK, 8);
  }
  // Standing at ease, the back is straight.
  if (!skis) for (let i = 0; i < s.position.length; i += 3) s.position[i + 2] += Math.max(0, s.position[i + 1] - 0.9) * 0.3;
  return s;
};

/** A snowboarder: the same size and place, standing across a board that points along -z, looking down the hill. */
export const boarder = () => {
  const s = new Shape();
  s.box([0, 0.03, 0], [0.26, 0.022, 1.2], BASE);
  for (const way of [-1, 1]) s.box([0, 0.043, way * 0.63], [0.255, 0.02, 0.1], BASE, new THREE.Matrix4().makeRotationX(way * -0.25)).ball([0, 0.058, way * 0.675], 0.128, BASE, [1, 0.1, 0.85], 14);
  // Turned side on: what was across is now along the board.
  trousers(s, [[[0.0, 0.83, -0.1], [-0.13, 0.56, -0.24], [0.02, 0.27, -0.25], [-1, -0.3]], [[0.0, 0.83, 0.1], [-0.13, 0.56, 0.24], [0.02, 0.27, 0.25], [-1, 0.15]]]);
  const top = new Shape();
  jacket(top, [[1, [0.44, 1.18, -0.12], [0.62, 1.04, -0.22]], [-1, [-0.42, 1.16, -0.1], [-0.6, 1.0, -0.16]]]);
  const [c, si] = [Math.cos(1.25), Math.sin(1.25)];
  const spin = (list) => {
    for (let i = 0; i < list.length; i += 3) [list[i], list[i + 2]] = [list[i] * c + list[i + 2] * si, list[i + 2] * c - list[i] * si];
  };
  spin(top.position);
  spin(top.normal);
  for (const name of ['position', 'normal', 'paint']) for (const v of top[name]) s[name].push(v);
  head(s, -0.05);
  return s;
};

/** Colours for a figure: its own paint, or the clothes that go with its owner's number from 0 to 1. */
export const clothes = (name, own) => {
  const paint = varying(attribute('paint', 'vec4'), `v${name}Paint`);
  const from = (list, at) => {
    const pick = (k) => (k === list.length - 1 ? vec3(...list[k]) : select(at.lessThan((k + 1) / list.length), vec3(...list[k]), pick(k + 1)));
    return pick(0);
  };
  const jacket = varying(jacketOf(own), `v${name}Jacket`);
  const legs = varying(from(TROUSERS, fract(own.mul(17.3))), `v${name}Legs`);
  const helmet = varying(from(HELMETS, fract(own.mul(41.7))), `v${name}Helmet`);
  const board = varying(from(BOARDS, fract(own.mul(73.1))), `v${name}Board`);
  const skin = varying(from(SKINS, fract(own.mul(29.7))), `v${name}Skin`);
  const worn = select(paint.w.lessThan(3.5), helmet, select(paint.w.lessThan(4.5), board, skin));
  return select(paint.w.lessThan(0.5), paint.rgb, select(paint.w.lessThan(1.5), jacket, select(paint.w.lessThan(2.5), legs, worn)));
};

/** How far down an arm a corner is, from 0 at the shoulder to 1 at the hand. */
export const downArm = () => fract(attribute('paint', 'vec4').w.add(0.01)).sub(0.01).div(0.4).max(0);

/** How far folds in the cloth tip its surface, per pixel. blown: two slow turns that make them run, in radians. */
export const folds = (name, blown = vec2(0)) => {
  const p = varying(positionGeometry, `v${name}Spot`);
  const w = attribute('paint', 'vec4').w;
  // Deepest where cloth bunches: over the boots, behind the knees, above the hem and at the elbows.
  const bunched = smoothstep(0.16, 0.02, positionGeometry.y.sub(0.33).abs()).add(smoothstep(0.12, 0.02, positionGeometry.y.sub(0.6).abs()).mul(0.6)).add(smoothstep(0.2, 0.05, positionGeometry.y.sub(1.02).abs()).mul(0.8));
  const by = varying(vec3(blown, select(w.greaterThan(0.5).and(w.lessThan(2.5)), bunched.mul(0.3).add(0.15), float(0))), `v${name}Folds`);
  // Slanting folds, crossed by others and bent by a slow wave, so that none runs straight round.
  const bent = p.x.mul(23).add(p.z.mul(17)).add(p.y.mul(9)).add(by.x.mul(0.5)).sin().mul(2.2);
  const a = p.y.mul(41).add(p.x.mul(26)).add(bent).add(by.x).sin();
  const b = p.y.mul(27).sub(p.x.mul(34)).add(p.z.mul(29)).sub(bent.mul(0.6)).add(by.y).sin();
  return a.mul(0.6).add(b.mul(0.5)).mul(by.z);
};

/**
 * A figure standing in the scene, ready for painted(). at: x, y, z, heading. stance: slope ahead, lean, own number,
 * height. style and grab: as for bend().
 */
export const standing = (name, at, stance, style, grab = float(0)) => {
  // Cloth flutters as its wearer moves over the ground, and faster the faster they go.
  const blown = at.xz.mul(2.4);
  const { place, facing } = posed(style, grab, blown);
  return { crease: folds(name, blown), place: stood(place.mul(stance.w), stance, at.w).add(at.xyz).add(liftOf(stance)), facing: stood(facing, stance, at.w), colour: clothes(name, stance.z), settles: 0.25 };
};

/** Where a spot on the figure ends up, from the feet. arm: how far down an arm it is. For the shadows. */
export const stand = (v, stance, style, heading, grab, arm) => stood(bend(v, style, grab, arm).mul(stance.w), stance, heading).add(liftOf(stance));

const liftOf = (stance) => vec3(0, stance.y.abs().mul(0.15).add(0.045), 0); // leaning over, the outer ski would sink in

/** Leans something over, tips it along the slope and turns it to its heading. */
const stood = (v, stance, heading) => {
  const roll = vec3(v.x.mul(stance.y.cos()).add(v.y.mul(stance.y.sin())), v.y.mul(stance.y.cos()).sub(v.x.mul(stance.y.sin())), v.z);
  const tip = vec3(roll.x, roll.y.mul(stance.x.cos()).sub(roll.z.mul(stance.x.sin())), roll.y.mul(stance.x.sin()).add(roll.z.mul(stance.x.cos())));
  return vec3(tip.x.mul(heading.cos()).sub(tip.z.mul(heading.sin())), tip.y, tip.x.mul(heading.sin()).add(tip.z.mul(heading.cos())));
};

/**
 * Bends a figure to how its owner is skiing. style: how low they crouch, how wide a wedge the skis make, how far the
 * shoulders stay facing down the hill as the skis turn, and how far the arms swing. grab: how far one hand has come
 * down to the skis, 0 to 1. v: a spot on the figure. arm: how far down an arm it is; left out, that is guessed from v.
 */
const bend = (v, style, grab, arm = null) => {
  const [crouch, wedge, twist, swing] = [style.x, style.y, style.z, style.w];
  const above = smoothstep(0.3, 0.95, v.y);
  // Arms go where the shoulders go.
  const held = arm ? smoothstep(0, 0.4, arm) : float(0);
  const chest = mix(smoothstep(0.95, 1.3, v.y), 1, held);
  const low = smoothstep(0.75, 0.1, v.y);
  const side = clamp(v.x.mul(14), -1, 1);
  // Knees bend and the back comes forward; ski tails go out for a wedge.
  const bent = vec3(
    v.x.add(side.mul(wedge).mul(low).mul(v.z.add(1.1))),
    v.y.sub(above.mul(crouch).mul(0.24)).sub(chest.mul(crouch).mul(0.17)),
    v.z.sub(above.mul(crouch).mul(0.05)).sub(chest.mul(crouch).mul(mix(v.y.min(1.45), 1.3, held).sub(0.95)).mul(0.9)).add(smoothstep(0.32, 0.55, v.y).mul(smoothstep(0.9, 0.6, v.y)).mul(crouch).mul(-0.2)),
  );
  const arms = arm ? smoothstep(0, 0.8, arm) : smoothstep(0.24, 0.32, v.x.abs()).mul(smoothstep(0.55, 0.9, v.y));
  const reach = arm ? arm.mul(smoothstep(0, 0.05, v.x)).mul(grab) : smoothstep(0.24, 0.3, v.x).mul(smoothstep(1.38, 1.08, v.y)).mul(smoothstep(0.2, 0.3, v.y)).mul(grab);
  const swung = vec3(-0.1, -0.36, 0.3).mul(reach).add(vec3(bent.x, bent.y.add(arms.mul(side).mul(swing).mul(0.1)), bent.z.sub(arms.mul(side).mul(swing).mul(0.16))));
  return twisted(swung, chest.mul(twist), -0.05);
};

/** Turned about an upright line z metres back from the middle. */
const twisted = (p, by, z) => {
  const a = by.negate();
  return vec3(p.x.mul(a.cos()).sub(p.z.sub(z).mul(a.sin())), p.y, p.x.mul(a.sin()).add(p.z.sub(z).mul(a.cos())).add(z));
};

const posed = (style, grab, blown) => {
  const [v, n, w] = [positionGeometry, normalLocal, attribute('paint', 'vec4').w];
  const loose = smoothstep(1.1, 0.84, v.y).mul(smoothstep(-0.05, 0.15, v.z).mul(0.7).add(0.3)); // the hem, most of all behind
  const sleeve = downArm().mul(0.5);
  const flaps = select(w.greaterThan(0.5).and(w.lessThan(1.5)), loose.max(sleeve), select(w.greaterThan(1.5).and(w.lessThan(2.5)), smoothstep(0.7, 0.4, v.y).mul(0.35), float(0)));
  const wave = v.y.mul(16).add(v.x.mul(9)).add(blown.x).sin().add(v.y.mul(11).sub(v.x.mul(14)).add(blown.y).sin());
  // Bent forward, the back faces further up and the chest further down.
  const bowed = n.z.mul(smoothstep(0.95, 1.12, v.y)).mul(style.x).mul(0.9);
  return {
    place: bend(v.add(n.mul(flaps).mul(wave).mul(0.011)), style, grab, downArm()),
    facing: twisted(vec3(n.x, n.y.add(bowed), n.z), mix(smoothstep(0.95, 1.3, v.y), 1, smoothstep(0, 0.4, downArm())).mul(style.z), 0),
  };
};

/** The material of everyone on skis or a board. A mesh brings their place, stance and style, and in its userData how far they have reached for a grab. */
const person = onePerScene((light) => painted('Person', standing('Person', attribute('place', 'vec4'), attribute('stance', 'vec4'), attribute('style', 'vec4'), ofThing('grab', 0)), light));

/** Room for `most` people of one shape, to be moved every frame with putPerson(). */
export function people(shape, most, light) {
  const g = shape.geometry();
  for (const label of ['place', 'stance', 'style']) g.setAttribute(label, new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = most;
  const mesh = new THREE.Mesh(g, person(light));
  mesh.frustumCulled = false;
  return mesh;
}

/** Put a body in the at-th place of what people() made. body: {place, stance, style}, four numbers each. */
export function putPerson({ geometry }, at, body) {
  for (const [label, values] of Object.entries(body)) {
    geometry.attributes[label].array.set(values, at * 4);
    geometry.attributes[label].needsUpdate = true;
  }
}
