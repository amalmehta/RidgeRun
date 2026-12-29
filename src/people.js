// What people look like: skiers, snowboarders and those standing about, and the clothes they wear. All invented.
import * as THREE from 'three/webgpu';
import { attribute, clamp, float, fract, normalLocal, positionGeometry, select, smoothstep, varying, vec3 } from 'three/tsl';
import { jacketOf } from './lifts.js';
import { Shape } from './painted.js';

const TROUSERS = [[0.05, 0.055, 0.07], [0.12, 0.1, 0.075], [0.03, 0.06, 0.13], [0.2, 0.2, 0.2], [0.06, 0.09, 0.06]];
const HELMETS = [[0.03, 0.03, 0.035], [0.55, 0.55, 0.54], [0.05, 0.14, 0.3], [0.34, 0.05, 0.04], [0.09, 0.1, 0.11]];
// The number after a colour says whose it really is: 1 jacket, 2 trousers, 3 helmet, 4 skis or board, 5 skin.
const [JACKET, LEGS, HELMET, BASE, SKIN] = [1, 2, 3, 4, 5].map((whose) => [1, 1, 1, whose]);
const BOARDS = [[0.4, 0.09, 0.05], [0.05, 0.05, 0.06], [0.05, 0.2, 0.42], [0.5, 0.48, 0.44], [0.1, 0.3, 0.16], [0.5, 0.3, 0.04]];
const SKINS = [[0.5, 0.31, 0.22], [0.38, 0.22, 0.14], [0.22, 0.11, 0.06], [0.1, 0.05, 0.03]];
const [DARK, LIPS, LENS] = [[0.03, 0.03, 0.035], [0.27, 0.07, 0.06], [0.28, 0.13, 0.03]];

const head = (s, z = -0.15) => {
  s.bar([0, 1.37, z + 0.045], [0, 1.485, z + 0.005], 0.105, JACKET, 12, 0.088); // a collar, up to the chin
  s.ball([0, 1.555, z], 0.1, SKIN, [0.92, 1.15, 1]).ball([0, 1.62, z + 0.014], 0.132, HELMET, [0.96, 0.95, 1.1]);
  // A nose and a mouth, in what the goggles leave free.
  s.bar([0, 1.575, z - 0.09], [0, 1.535, z - 0.118], 0.012, SKIN, 6, 0.018).ball([0, 1.532, z - 0.106], 0.019, SKIN, [1.15, 0.75, 1]);
  s.ball([0, 1.497, z - 0.082], 0.024, LIPS, [1.15, 0.3, 0.55]);
  // Goggles wrap round the face, with a dark frame behind the lens and a strap round the helmet.
  s.ball([0, 1.585, z - 0.052], 0.1, DARK, [1.02, 0.52, 0.78]).ball([0, 1.587, z - 0.064], 0.092, LENS, [0.98, 0.45, 0.8]);
  s.bar([0, 1.585, z + 0.014], [0, 1.617, z + 0.014], 0.1345, DARK, 14);
};
const body = (s) => {
  // Hips, waist, chest and shoulders, each blending into the next.
  s.ball([0, 0.9, 0.05], 0.16, LEGS, [1.05, 0.75, 0.85]).bar([0, 0.9, 0.07], [0, 1.12, -0.01], 0.185, JACKET, 10, 0.165);
  s.bar([0, 1.12, -0.01], [0, 1.34, -0.09], 0.165, JACKET, 10, 0.195).ball([0, 1.35, -0.095], 0.195, JACKET, [1.18, 0.55, 0.88]);
  s.bar([0, 0.86, 0.075], [0, 0.9, 0.07], 0.196, JACKET, 10, 0.187);
};
const arm = (s, way, elbow, hand) => {
  const shoulder = [way * 0.21, 1.36, -0.09];
  s.ball(shoulder, 0.082, JACKET).bar(shoulder, elbow, 0.074, JACKET, 8, 0.058).ball(elbow, 0.058, JACKET).bar(elbow, hand, 0.057, JACKET, 8, 0.044);
  s.ball(hand, 0.056, DARK, [0.9, 1, 1.25]);
};
const leg = (s, hip, knee, ankle, toe) => {
  s.bar(hip, knee, 0.122, LEGS, 9, 0.092).ball(knee, 0.094, LEGS).bar(knee, ankle, 0.093, LEGS, 9, 0.1);
  // A boot: a cuff up the shin, and a foot.
  s.bar([ankle[0], ankle[1] + 0.05, ankle[2]], [ankle[0] + toe[0] * 0.1, 0.13, ankle[2] + toe[1] * 0.1], 0.078, DARK, 8, 0.072);
  s.box([ankle[0] + toe[0] * 0.05, 0.095, ankle[2] + toe[1] * 0.05], [0.11, 0.09, 0.3], DARK, new THREE.Matrix4().makeRotationY(Math.atan2(-toe[0], -toe[1])));
};

/** A skier, 1.75 m tall, feet at the origin, facing -z, knees bent. skis: false for someone standing at ease, their skis and poles left outside. */
export const figure = (skis = true) => {
  const s = new Shape();
  for (const x of [-0.14, 0.14]) {
    if (skis) {
      s.box([x, 0.03, -0.05], [0.082, 0.022, 1.6], BASE).box([x, 0.055, -0.92], [0.078, 0.018, 0.18], BASE, new THREE.Matrix4().makeRotationX(0.35));
      s.box([x, 0.06, 0.02], [0.07, 0.035, 0.36], DARK);
    }
    if (skis) leg(s, [x * 0.72, 0.9, 0.08], [x, 0.55, -0.15], [x, 0.27, 0.03], [0, -1]);
    else leg(s, [x * 0.68, 0.92, 0.05], [x * 0.85, 0.56, 0.0], [x, 0.27, 0.05], [x * 2, -1]);
  }
  body(s);
  head(s);
  for (const x of [-1, 1]) {
    if (skis) arm(s, x, [x * 0.33, 1.12, -0.17], [x * 0.3, 1.04, -0.44]);
    else arm(s, x, [x * 0.32, 1.1, -0.07], x < 0 ? [x * 0.31, 0.88, -0.24] : [x * 0.24, 1.12, -0.36]); // one arm hangs, one is raised in talk
    if (skis) s.bar([x * 0.3, 1.12, -0.46], [x * 0.41, 0.3, 0.32], 0.011, DARK, 5).bar([x * 0.4, 0.36, 0.27], [x * 0.402, 0.35, 0.28], 0.045, DARK, 8);
  }
  // Standing at ease, the back is straight.
  if (!skis) for (let i = 0; i < s.position.length; i += 3) s.position[i + 2] += Math.max(0, s.position[i + 1] - 0.9) * 0.3;
  return s;
};

/** A snowboarder: the same size and place, standing across a board that points along -z, looking down the hill. */
export const boarder = () => {
  const s = new Shape();
  s.box([0, 0.03, 0], [0.26, 0.022, 1.2], BASE);
  for (const way of [-1, 1]) s.box([0, 0.055, way * 0.66], [0.235, 0.02, 0.2], BASE, new THREE.Matrix4().makeRotationX(way * -0.3));
  // Turned side on: what was across is now along the board.
  leg(s, [0.02, 0.88, -0.1], [-0.13, 0.56, -0.24], [0.02, 0.27, -0.25], [-1, -0.3]);
  leg(s, [0.02, 0.88, 0.1], [-0.13, 0.56, 0.24], [0.02, 0.27, 0.25], [-1, 0.15]);
  const top = new Shape();
  body(top);
  arm(top, 1, [0.44, 1.18, -0.12], [0.62, 1.04, -0.22]);
  arm(top, -1, [-0.42, 1.16, -0.1], [-0.6, 1.0, -0.16]);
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

/**
 * A figure standing in the scene, ready for painted(). at: x, y, z, heading. stance: slope ahead, lean, own number,
 * height. style and grab: as for bend().
 */
export const standing = (name, at, stance, style, grab = float(0)) => {
  const { place, facing } = posed(style, grab);
  return { place: stood(place.mul(stance.w), stance, at.w).add(at.xyz).add(liftOf(stance)), facing: stood(facing, stance, at.w), colour: clothes(name, stance.z), settles: 0.25 };
};

/** Where a spot on the figure ends up, from the feet. For the shadows. */
export const stand = (v, stance, style, heading, grab) => stood(bend(v, style, grab).mul(stance.w), stance, heading).add(liftOf(stance));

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
 * down to the skis, 0 to 1. v: a spot on the figure.
 */
const bend = (v, style, grab) => {
  const [crouch, wedge, twist, swing] = [style.x, style.y, style.z, style.w];
  const above = smoothstep(0.3, 0.95, v.y);
  const chest = smoothstep(0.95, 1.3, v.y);
  const low = smoothstep(0.75, 0.1, v.y);
  const side = clamp(v.x.mul(14), -1, 1);
  // Knees bend and the back comes forward; ski tails go out for a wedge.
  const bent = vec3(
    v.x.add(side.mul(wedge).mul(low).mul(v.z.add(1.1))),
    v.y.sub(above.mul(crouch).mul(0.24)).sub(chest.mul(crouch).mul(0.17)),
    v.z.sub(above.mul(crouch).mul(0.05)).sub(chest.mul(crouch).mul(v.y.min(1.45).sub(0.95)).mul(0.9)).add(smoothstep(0.32, 0.55, v.y).mul(smoothstep(0.9, 0.6, v.y)).mul(crouch).mul(-0.2)),
  );
  const arms = smoothstep(0.24, 0.32, v.x.abs()).mul(smoothstep(0.55, 0.9, v.y));
  const reach = smoothstep(0.24, 0.3, v.x).mul(smoothstep(1.38, 1.08, v.y)).mul(smoothstep(0.2, 0.3, v.y)).mul(grab);
  const swung = vec3(-0.1, -0.36, 0.3).mul(reach).add(vec3(bent.x, bent.y.add(arms.mul(side).mul(swing).mul(0.1)), bent.z.sub(arms.mul(side).mul(swing).mul(0.16))));
  return twisted(swung, chest.mul(twist), -0.05);
};

/** Turned about an upright line z metres back from the middle. */
const twisted = (p, by, z) => {
  const a = by.negate();
  return vec3(p.x.mul(a.cos()).sub(p.z.sub(z).mul(a.sin())), p.y, p.x.mul(a.sin()).add(p.z.sub(z).mul(a.cos())).add(z));
};

const posed = (style, grab) => ({
  place: bend(positionGeometry, style, grab),
  facing: twisted(normalLocal, smoothstep(0.95, 1.3, positionGeometry.y).mul(style.z), 0),
});
