// Moving things' shadows, each worked out from how its owner is standing, as the sun would see them. A body is thirteen
// rounded sticks here, which is enough: legs, back, head, arms, and skis or a board. A snow groomer is two.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, clamp, dFdx, dFdy, dot, float, max, mix, positionGeometry, sin, smoothstep, varying, vec2, vec3, vec4 } from 'three/tsl';
import { stand } from './people.js';

const [CUTS, ACROSS] = [12, 4]; // pieces along and across the strip a shadow is drawn on, to follow the snow
const LONGEST = 17; // metres; near sunset they would be longer
const SEEN = [220, 320]; // metres from the eye at which they fade away
const ON_DECK = [2.2, 3.4]; // metres along at which one on a level floor fades, as the floor ends somewhere
const LABELS = ['place', 'stance', 'style', 'more'];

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
 * can reach up and to each side. level: 1 when it stands on a flat floor rather than the snow.
 */
export function shadowStrip(name, { at, joints, sticks, tall, wide, level = float(0) }, { toSun, around, throughAir, lightAt, groundHeight, shade, snow, curve, clearness, night }, Kind = THREE.InstancedBufferGeometry) {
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
  const sunward = shade.sunward;
  const up = vec3(sunward.x.mul(toSun.y).negate(), toSun.xz.length(), sunward.y.mul(toSun.y).negate());
  const view = (p) => vec2(p.x.mul(sunward.y).sub(p.z.mul(sunward.x)), dot(p, up));

  const climb = max(shade.climb, 0.02);
  const raised = max(at.y.sub(groundHeight(at.xz)), 0).mul(level.oneMinus());
  const start = float(wide).mul(0.9);
  const long = clamp(float(tall).div(climb), 1.2, LONGEST).add(start.mul(2));
  // From the air it falls further off, and further still where the snow drops away.
  const off = raised.div(climb).min(LONGEST * 2);
  const down = positionGeometry.z.mul(long.add(off.mul(1.4))).sub(start).add(off.mul(0.5));
  const xz = at.xz.add(vec2(sunward.y, sunward.x.negate()).mul(positionGeometry.x.mul(wide))).sub(sunward.mul(down));
  const flat = xz.sub(cameraPosition.xz);
  const far = flat.length();
  const y = mix(groundHeight(xz), at.y, level);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false });
  m.positionNode = vec3(xz.x, y.add(0.04).add(far.mul(0.002)).sub(dot(flat, flat).mul(curve)), xz.y);
  const point = varying(m.positionNode, `v${name}Point`);
  const shown = smoothstep(SEEN[1], SEEN[0], far).mul(clearness).mul(smoothstep(0, 0.05, toSun.y)).mul(mix(1, smoothstep(ON_DECK[1], ON_DECK[0], down), level));
  const light = varying(vec3(lightAt(at.xz), shown), `v${name}Light`);
  // Two corners' worth in each, as a card passes only so many.
  const list = [vec3(xz.x, y, xz.y).sub(at), ...joints].map(view);
  const packed = Array.from({ length: Math.ceil(list.length / 2) }, (_, k) => varying(vec4(list[k * 2], list[k * 2 + 1] ?? vec2(0)), `v${name}Joint${k}`));
  const get = (k) => (k % 2 ? packed[k >> 1].zw : packed[k >> 1].xy);
  m.colorNode = Fn(() => {
    const spot = get(0).toVar();
    const pixel = dFdx(spot).length().add(dFdy(spot).length()).mul(0.5);
    const soft = max(pixel, 0.022).toVar();
    const dark = float(0).toVar();
    for (const [a, b, r] of sticks) {
      const [from, along] = [spot.sub(get(a + 1)).toVar(), get(b + 1).sub(get(a + 1)).toVar()];
      const t = a === b ? float(0) : clamp(dot(from, along).div(max(dot(along, along), 1e-5)), 0, 1);
      dark.assign(max(dark, smoothstep(soft.add(r), soft.negate().add(r), from.sub(along.mul(t)).length())));
    }
    const lit = shade.onSnow(point.xz).x.mul(light.x); // no second shadow where a tree's already falls
    const ambient = vec3(...snow).mul(max(around(vec3(0, 1, 0)), 0).mul(light.y).add(night.lampsOn(point, vec3(0, 1, 0)))).div(Math.PI);
    return vec4(throughAir(ambient, point), dark.mul(lit).mul(0.86).mul(light.z));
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
    Object.assign(this, { count, used: 0 });
  }

  build(light) {
    // place, stance and style as standing() has them; and more: 1 for a board, 1 for someone on a level floor, how far they reach for a grab, 1 for someone without skis.
    const [at, stance, style, more] = LABELS.map((label) => attribute(label, 'vec4'));
    const joints = SKIER.map((p, k) => {
      const spot = mix(mix(vec3(...p), vec3(...RIDER[k]), more.x), vec3(...GUEST[k]), more.w);
      // On foot, the legs swing instead of the arms alone.
      const stride = k > 1 && k < 6 ? style.w.mul(p[0] > 0 ? 1 : -1).mul(more.w).mul(0.88 - p[1]).mul(0.55) : float(0);
      return stand(spot.add(vec3(0, 0, stride)), stance, style, at.w, more.z, float(k < 11 || k > 14 ? 0 : k < 13 ? 0.5 : 1));
    });
    this.mesh = shadowStrip('Shadow', { at: at.xyz, joints, sticks: STICKS, tall: 2, wide: sin(stance.y).abs().mul(1.1).add(1.2), level: more.y }, light);
    const g = this.mesh.geometry;
    for (const label of LABELS) g.setAttribute(label, new THREE.InstancedBufferAttribute(new Float32Array(this.count * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    return this.mesh;
  }

  clear() {
    this.used = 0;
  }

  /** place, stance, style: what standing() is given for them. */
  put(place, stance, style, { board = false, level = false, grab = 0, bare = false } = {}) {
    if (this.used >= this.count) return;
    const { attributes } = this.mesh.geometry;
    [place, stance, style, [board ? 1 : 0, level ? 1 : 0, grab, bare ? 1 : 0]].forEach((values, k) => attributes[LABELS[k]].array.set(values, this.used * 4));
    this.used++;
  }

  show() {
    const { geometry } = this.mesh;
    geometry.instanceCount = this.used;
    for (const label of LABELS) geometry.attributes[label].needsUpdate = true;
  }
}
