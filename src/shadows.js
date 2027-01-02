// Moving things' shadows, each worked out from how its owner is standing, as the sun, or a lamp at night, would see them. A body is thirteen
// rounded sticks here, which is enough: legs, back, head, arms, and skis or a board. A snow groomer is two.
import { listOf, sent } from './painted.js';
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, clamp, dFdx, dFdy, dot, float, max, mix, positionGeometry, sin, smoothstep, varying, vec2, vec3, vec4 } from 'three/tsl';
import { stand } from './people.js';

const [CUTS, ACROSS] = [12, 4]; // pieces along and across the strip a shadow is drawn on, to follow the snow
const LONGEST = 17; // metres; near sunset they would be longer
const SEEN = [220, 320]; // metres from the eye at which they fade away
const ON_DECK = [2.2, 3.4]; // metres along at which one on a level floor fades, as the floor ends somewhere
const LABELS = ['place', 'stance', 'style', 'more'];
const [BY_LAMP, EACH] = [40, 2]; // the most shadows that lamps cast at once, and the most of one person
const FROM_LAMP = 11; // metres; the longest a lamp casts
const [CLOSE, REACH] = [1.6, 45]; // metres from a lamp, along the ground, within and beyond which it casts none
/** How much darker the screen's own colours get, 0 to 1, where a share of the light is taken away. They aren't amounts of light: half the light shows as about three quarters as bright. */
const taken = (share) => share.oneMinus().max(0).pow(1 / 2.2).oneMinus();
const FAINT = 0.06; // a lamp's strength over the distance squared at which its light is too weak to cast one

// Where the joints are before they bend, for a skier, a snowboarder and someone standing without skis. As people.js has them.
const both = (x, y, z) => [[x, y, z], [-x, y, z]];
const SKIER = [...both(0.1, 0.88, 0.08), ...both(0.14, 0.55, -0.15), ...both(0.14, 0.12, 0.02), [0, 0.95, 0.05], [0, 1.33, -0.09], [0, 1.6, -0.15], ...both(0.21, 1.35, -0.09), ...both(0.32, 1.1, -0.22), ...both(0.3, 1.04, -0.44), [0.14, 0.03, -0.9], [0.14, 0.03, 0.7], [-0.14, 0.03, -0.9], [-0.14, 0.03, 0.7]];
const RIDER = [[0.02, 0.88, -0.1], [0.02, 0.88, 0.1], [-0.13, 0.56, -0.24], [-0.13, 0.56, 0.24], [0.02, 0.12, -0.25], [0.02, 0.12, 0.25], [0.04, 0.95, 0], [-0.08, 1.33, -0.02], [-0.03, 1.6, -0.05], [-0.02, 1.35, -0.23], [-0.15, 1.35, 0.17], [0.02, 1.18, -0.46], [-0.23, 1.16, 0.37], [-0.01, 1.04, -0.66], [-0.34, 1, 0.52], [0, 0.03, -0.75], [0, 0.03, 0.75], [0, 0.03, -0.75], [0, 0.03, 0.75]];
const GUEST = [...both(0.1, 0.88, 0.05), ...both(0.12, 0.55, 0), ...both(0.14, 0.12, 0.04), [0, 0.95, 0.05], [0, 1.33, 0.03], [0, 1.6, 0.05], ...both(0.21, 1.35, 0.03), ...both(0.32, 1.1, -0.01), [0.24, 1.12, -0.3], [-0.31, 0.88, -0.24], ...Array(4).fill([0, 0.5, 0.03])];
/** Two joints and how thick the stick between them is, in metres. */
const STICKS = [[0, 2, 0.11], [1, 3, 0.11], [2, 4, 0.095], [3, 5, 0.095], [6, 7, 0.185], [7, 8, 0.11], [8, 8, 0.135], [9, 11, 0.068], [10, 12, 0.068], [11, 13, 0.055], [12, 14, 0.055], [15, 16, 0.045], [17, 18, 0.045]];

/**
 * A strip of snow on the far side of something from the sun, dark where its sticks stop the light.
 * at: where it stands. joints: the ends of its sticks from there, in metres. sticks: as STICKS. tall and wide: metres it
 * can reach up and to each side. level: 1 when it stands on a flat floor rather than the snow. lamp, optional: number of the
 * lamp in night.js that casts it instead of the sun.
 */
export function shadowStrip(name, { at, joints, sticks, tall, wide, level = float(0), lamp = null }, { toSun, around, throughAir, lightAt, groundHeight, shade, snow, curve, clearness, night, sunlight }, Kind = THREE.InstancedBufferGeometry) {
  const g = new Kind();
  const [spots, index] = [[], []];
  for (let k = 0; k <= CUTS; k++)
    for (let a = 0; a <= ACROSS; a++) {
      const n = spots.length / 3;
      spots.push((a / ACROSS) * 2 - 1, 0, k / CUTS);
      if (k && a) index.push(n - ACROSS - 2, n - ACROSS - 1, n - 1, n - ACROSS - 1, n, n - 1);
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(spots, 3));
  g.setIndex(index);

  // The sun's own view: how far across it something is, and how far up.
  const light0 = lamp && night.at.element(lamp);
  const toLamp = lamp && light0.xz.sub(at.xz);
  const lampFar = lamp && max(toLamp.length(), 0.5);
  const sunward = lamp ? toLamp.div(lampFar) : shade.sunward;
  const up = vec3(sunward.x.mul(toSun.y).negate(), toSun.xz.length(), sunward.y.mul(toSun.y).negate());
  // A lamp is close by, so its view has perspective: here as if on an upright sheet of glass where the thing stands.
  const through = (v, ahead, far) => vec2(v.x.mul(ahead.y).sub(v.z.mul(ahead.x)), v.y).mul(far).div(max(dot(v.xz, ahead).negate(), 0.2));
  const view = (p) => (lamp ? through(p.add(at).sub(light0.xyz), sunward, lampFar) : vec2(p.x.mul(sunward.y).sub(p.z.mul(sunward.x)), dot(p, up)));

  // How steeply the light comes over the top of it.
  const climb = lamp ? max(light0.y.sub(at.y).sub(tall).div(lampFar), 0.02) : max(shade.climb, 0.02);
  const raised = max(at.y.sub(groundHeight(at.xz)), 0).mul(level.oneMinus());
  const start = float(wide).mul(0.9);
  const long = clamp(float(tall).div(climb), 1.2, lamp ? FROM_LAMP : LONGEST).add(start.mul(2));
  // From the air it falls further off, and further still where the snow drops away.
  const off = raised.div(climb).min(LONGEST * 2);
  const down = positionGeometry.z.mul(long.add(off.mul(1.4))).sub(start).add(off.mul(0.5));
  const xz = at.xz.add(vec2(sunward.y, sunward.x.negate()).mul(positionGeometry.x.mul(lamp ? max(down.div(lampFar), 0).add(1).mul(wide) : wide))).sub(sunward.mul(down));
  const flat = xz.sub(cameraPosition.xz);
  const far = flat.length();
  const y = mix(groundHeight(xz), at.y, level);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false });
  m.positionNode = vec3(xz.x, y.add(0.04).add(far.mul(0.002)).sub(dot(flat, flat).mul(curve)), xz.y);
  const point = varying(m.positionNode, `v${name}Point`);
  const shown = smoothstep(SEEN[1], SEEN[0], far).mul(lamp ? smoothstep(FROM_LAMP, FROM_LAMP * 0.6, down).mul(night.on) : clearness.mul(smoothstep(0, 0.05, toSun.y))).mul(mix(1, smoothstep(ON_DECK[1], ON_DECK[0], down), level));
  const light = varying(vec4(lightAt(at.xz, at.y), shown, level), `v${name}Light`);
  // Two corners' worth in each, as a card passes only so many.
  const list = [lamp ? sunward : view(vec3(xz.x, y, xz.y).sub(at)), ...joints.map(view)];
  const shines = lamp && varying(vec4(light0.xyz, lampFar), `v${name}Lamp`);
  const beams = lamp && varying(night.way.element(lamp), `v${name}Beam`);
  const strong = lamp && varying(vec2(light0.w, lamp), `v${name}Strong`); // and which lamp
  const packed = Array.from({ length: Math.ceil(list.length / 2) }, (_, k) => varying(vec4(list[k * 2], list[k * 2 + 1] ?? vec2(0)), `v${name}Joint${k}`));
  const get = (k) => (k % 2 ? packed[k >> 1].zw : packed[k >> 1].xy);
  m.colorNode = Fn(() => {
    // Seen in perspective, it can't be worked out at the corners and shared out between them.
    const spot = (lamp ? through(point.sub(shines.xyz), get(0), shines.w) : get(0)).toVar();
    const pixel = dFdx(spot).length().add(dFdy(spot).length()).mul(0.5);
    const soft = max(pixel, 0.022).toVar();
    const dark = float(0).toVar();
    for (const [a, b, r] of sticks) {
      const [from, along] = [spot.sub(get(a + 1)).toVar(), get(b + 1).sub(get(a + 1)).toVar()];
      const t = a === b ? float(0) : clamp(dot(from, along).div(max(dot(along, along), 1e-5)), 0, 1);
      dark.assign(max(dark, smoothstep(soft.add(r), soft.negate().add(r), from.sub(along.mul(t)).length())));
    }
    if (lamp) {
      // It takes away this lamp's share of the light there, whatever it falls on: snow or a wooden deck.
      const flat = vec3(0, 1, 0);
      const its = night.lampOn(vec4(shines.xyz, strong.x), beams, point, flat).y.mul(night.reaches(strong.y.add(0.5).floor(), vec4(shines.xyz, strong.x), beams, point, float(0.4))).toVar();
      const rest = sunlight.mul(max(toSun.y, 0)).mul(light.x).mul(shade.onSnow(point.xz).x).add(max(around(flat), 0).mul(light.y)).add(night.lampsOn(point, flat)).y;
      return vec4(0, 0, 0, taken(dark.mul(light.z).mul(its.div(max(rest, 1e-6))).min(1).mul(0.9)));
    }
    const lit = shade.onSnow(point.xz).x.mul(light.x); // no second shadow where a tree's already falls
    const ambient = vec3(...snow).mul(max(around(vec3(0, 1, 0)), 0).mul(light.y).add(night.lampsOn(point, vec3(0, 1, 0)))).div(Math.PI);
    // A deck isn't white, so there the sun's share of the light is taken away instead.
    const direct = sunlight.y.mul(max(toSun.y, 0));
    const share = direct.div(max(direct.add(max(around(vec3(0, 1, 0)), 0).y.mul(light.y)).add(night.lampsOn(point, vec3(0, 1, 0)).y), 1e-6));
    const much = dark.mul(lit).mul(light.z);
    return vec4(mix(throughAir(ambient, point), vec3(0), light.w), mix(much.mul(0.86), taken(much.mul(share).mul(0.95)), light.w));
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

/** Everyone's shadows, drawn in one go. Each picture: clear(), put() for each person, then show(). */
export class Shadows {
  /** count: the most people. */
  constructor(count) {
    Object.assign(this, { count, used: 0, people: [] });
  }

  build(light) {
    this.mesh = this.strip('Shadow', this.count, light);
    return this.mesh;
  }

  /** The shadows that lamps cast, only seen at night. */
  buildLamps(light) {
    this.lampMesh = this.strip('LampShadow', BY_LAMP, light, attribute('lamp', 'float').toInt());
    this.lampMesh.geometry.setAttribute('lamp', listOf(BY_LAMP, 1));
    return this.lampMesh;
  }

  strip(name, count, light, lamp = null) {
    // place, stance and style as standing() has them; and more: 1 for a board, 1 for someone on a level floor, how far they reach for a grab, 1 for someone without skis.
    const [at, stance, style, more] = LABELS.map((label) => attribute(label, 'vec4'));
    const joints = SKIER.map((p, k) => {
      const spot = mix(mix(vec3(...p), vec3(...RIDER[k]), more.x), vec3(...GUEST[k]), more.w);
      // On foot, the legs swing instead of the arms alone.
      const stride = k > 1 && k < 6 ? style.w.mul(p[0] > 0 ? 1 : -1).mul(more.w).mul(0.88 - p[1]).mul(0.55) : float(0);
      return stand(spot.add(vec3(0, 0, stride)), stance, style, at.w, more.z, float(k < 11 || k > 14 ? 0 : k < 13 ? 0.5 : 1));
    });
    const mesh = shadowStrip(name, { at: at.xyz, joints, sticks: STICKS, tall: 2, wide: sin(stance.y).abs().mul(1.1).add(1.2), level: more.y, lamp }, light);
    const g = mesh.geometry;
    for (const label of LABELS) g.setAttribute(label, listOf(count, 4));
    g.instanceCount = 0;
    return mesh;
  }

  clear() {
    this.used = 0;
    this.people.length = 0;
  }

  /** place, stance, style: what standing() is given for them. own: whether it is the rider, whose own headlamp casts none of theirs. */
  put(place, stance, style, { board = false, level = false, grab = 0, bare = false, own = 0 } = {}) {
    if (this.used >= this.count) return;
    const { attributes } = this.mesh.geometry;
    [place, stance, style, [board ? 1 : 0, level ? 1 : 0, grab, bare ? 1 : 0]].forEach((values, k) => attributes[LABELS[k]].array.set(values, this.used * 4));
    this.people.push({ x: place[0], y: place[1], z: place[2], own: own === true, k: this.used });
    this.used++;
  }

  /** The lamps' own, for those standing in the light of one. lamps: from Night.lit. */
  byLamps(lamps) {
    const cast = [];
    for (const p of lamps.length ? this.people : []) {
      const near = [];
      for (const l of lamps) {
        const [x, y, z] = [p.x - l.x, p.y + 1 - l.y, p.z - l.z];
        const flat = Math.hypot(x, z);
        if ((p.own && l.head) || flat < CLOSE || flat > REACH || l.y < p.y + 0.6) continue;
        const far = Math.hypot(flat, y);
        if (l.way && (x * l.way[0] + y * l.way[1] + z * l.way[2]) / far < 0.68) continue;
        const bright = l.strong / (far * far + (l.way ? 60 : 0) + 5);
        if (bright > FAINT) near.push({ p, l, bright });
      }
      cast.push(...near.sort((a, b) => b.bright - a.bright).slice(0, EACH));
    }
    cast.sort((a, b) => b.bright - a.bright).length = Math.min(cast.length, BY_LAMP);
    const { geometry } = this.lampMesh;
    const from = this.mesh.geometry.attributes;
    cast.forEach(({ p, l }, i) => {
      for (const label of LABELS) geometry.attributes[label].array.set(from[label].array.subarray(p.k * 4, p.k * 4 + 4), i * 4);
      geometry.attributes.lamp.array[i] = l.k;
    });
    geometry.instanceCount = cast.length;
    this.lampMesh.visible = cast.length > 0;
    for (const label of [...LABELS, 'lamp']) sent(geometry.attributes[label], cast.length);
  }

  show() {
    const { geometry } = this.mesh;
    geometry.instanceCount = this.used;
    for (const label of LABELS) sent(geometry.attributes[label], this.used);
  }
}
