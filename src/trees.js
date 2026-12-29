// Draws the forest: four kinds of tree at falling levels of detail, copied to every place a tree stands.
// The shapes are invented; each tree's height, width and place are measured.
// Every tree's numbers stay on the graphics card in one texture. A frame only says which of them to draw.
import * as THREE from 'three/webgpu';
import {
  Discard, Fn, abs, attribute, cameraPosition, dot, float, floor, fract, frontFacing, instanceIndex, int, ivec2, max, min, mix, mx_noise_float, normalize,
  positionGeometry, select, sin, smoothstep, texture, textureLoad, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { BLOCK, DEAD, DEAD_SHADE, SHADE_CELL, SHADE_TOP } from './forest.js';
import { shadeLodges } from './lodge.js';

const NEEDLES = [0.026, 0.046, 0.024]; // approximate share of light a dark conifer reflects
const PINE = [0.029, 0.047, 0.024]; // a little yellower
const BARK = [0.07, 0.05, 0.036];
const GREY = [0.17, 0.155, 0.14]; // weathered dead wood
// base: share of the height that is bare trunk. width: crown radius from its foot (0) to the top (1).
// ragged: how much branches differ in length. rings: rings of branches seen close up, against a fir's.
const KINDS = [
  { base: 0.07, width: (f) => (1 - f) ** 0.85, ragged: 1, rings: 1 }, // fir: an even cone
  { base: 0.2, width: (f) => Math.sqrt(1 - f * f) * Math.min(1, 0.55 + f * 1.8), ragged: 1.9, rings: 0.72 }, // pine: a high, round, open crown
  { base: 0.03, width: (f) => (1 - f) ** 0.5 * (1 - 0.18 * f), ragged: 1.3, rings: 1.1 }, // spire: a column with a pointed top
  { dead: true }, // bare trunk and broken branches
];
const DETAIL = [
  { until: 90, tiers: 24, points: 9, trunk: 6, needles: true, room: 20000 },
  { until: 320, tiers: 11, points: 6, trunk: 0, room: 80000 },
  { until: 900, tiers: 3, points: 3, trunk: 0, room: 250000 },
  { until: Infinity, tiers: 1, points: 2, trunk: 0 },
];
// Far off, where a tree is a pixel or two wide, each one drawn stands for several and is wider to match.
const THIN = [
  { from: 1400, one: 2, wider: 1.4 },
  { from: 2600, one: 4, wider: 1.9 },
];
// The choice of trees is kept until the camera has moved or turned this far, and made for a view wider by more than that.
const MOVED = 4; // metres
const TURNED = 0.05; // radians
const WIDER = 10; // degrees
const PART = 6000; // trees handled per frame while a new choice is made
const ROW = 1024; // trees per row of the texture; each takes two texels: x, y, z, height; then radius, a number of its own, kind
const THINNED = 4; // a tree is listed as its number times this, plus how far it is thinned

/** One tree, 1 unit tall and 1 unit in radius: a stack of drooping, ragged skirts of branches. */
function shape({ tiers: rings, points, trunk }, kind) {
  const tiers = kind.dead ? 0 : Math.max(1, Math.round(rings * (rings > 20 ? kind.rings : 1)));
  const position = [];
  const normal = [];
  const part = []; // how far out along the branch (0 to 1), which branch of the ring, and 1 for bark
  const index = [];
  const add = (p, n, out, which, bark) => {
    position.push(...p);
    normal.push(...n);
    part.push(out, which, bark);
    return position.length / 3 - 1;
  };
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const crown = 1 - kind.base;
  for (let t = 0; t < tiers; t++) {
    const low = kind.base + (crown * t) / tiers;
    const high = Math.min(1, low + (crown / tiers) * (tiers > 3 ? 2.1 : 1.35));
    const width = kind.width(t / tiers);
    const turn = random() * 6.28;
    const tip = add([0, t === tiers - 1 ? 1 : high, 0], [0, 1, 0], 0, 0, 0);
    const ring = [];
    for (let k = 0; k <= points * 2; k++) {
      if (k === points * 2) {
        // The ring closes on a copy of its first corner, so branch numbers can keep counting up.
        ring.push(add(position.slice(ring[0] * 3, ring[0] * 3 + 3), normal.slice(ring[0] * 3, ring[0] * 3 + 3), part[ring[0] * 3], points, 0));
        break;
      }
      const a = turn + (Math.PI * k) / points + (random() - 0.5) * (1.6 / points);
      const long = k % 2 ? 0.62 + random() * 0.12 : 1 + (random() - 0.5) * 0.24 * kind.ragged;
      const r = width * long;
      const y = low + (crown / tiers) * (k % 2 ? 0.45 : random() * 0.25 - 0.1);
      ring.push(add([Math.sin(a) * r, y, Math.cos(a) * r], [Math.sin(a) * 0.85, 0.53, Math.cos(a) * 0.85], long, k / 2, 0));
    }
    for (let k = 0; k < points * 2; k++) {
      // Each half-branch gets its own copy of the tip, so its branch number holds all the way in.
      const own = add(position.slice(tip * 3, tip * 3 + 3), [0, 1, 0], 0, (k + 0.5) / 2, 0);
      index.push(own, ring[k], ring[k + 1]);
    }
  }
  if (kind.dead) {
    trunk = Math.max(3, trunk);
    const branches = rings * 2;
    for (let k = 0; k < branches; k++) {
      const a = k * 2.4 + random();
      const up = 0.2 + (0.75 * k) / branches;
      const long = (1 - up * 0.75) * (0.35 + random() * 0.55);
      const [x, z] = [Math.sin(a), Math.cos(a)];
      const n = [x * 0.4, 0.9, z * 0.4];
      const at = (out, side, rise) => add([x * out + z * side, up + rise, z * out - x * side], n, 0, 0, 1);
      index.push(at(0, -0.045, 0), at(0, 0.045, 0), at(long, 0, random() * 0.08 - 0.03));
      index.push(at(0, 0, -0.006), at(0, 0, 0.008), at(long, 0, 0.02));
    }
  }
  for (let k = 0; k < trunk; k++) {
    const a = (2 * Math.PI * k) / trunk;
    const n = [Math.sin(a), 0, Math.cos(a)];
    const foot = add([n[0] * 0.09, -0.06, n[2] * 0.09], n, 0, 0, 1); // starts below the snow, for steep ground
    add(kind.dead ? [n[0] * 0.012, 1, n[2] * 0.012] : [n[0] * 0.05, 0.5, n[2] * 0.05], n, 0, 0, 1);
    const next = foot - 2 * k + 2 * ((k + 1) % trunk);
    index.push(foot, next, foot + 1, next, next + 1, foot + 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(index);
  return g;
}

/** The shadows of the trees and buildings, as a map over the near ground. Empty, so full sun, until Trees.update() draws it. */
export class Shade {
  constructor(near) {
    this.near = near;
    this.width = Math.ceil((near.width - 1) / SHADE_CELL);
    this.height = Math.ceil((near.height - 1) / SHADE_CELL);
    // The sun as the shadow map needs it: the level direction toward it, and how far it climbs per metre.
    this.sunward = uniform(new THREE.Vector2());
    this.climb = uniform(1);
    this.drawn = uniform(0);
    // For every half metre of snow: how deep in tree shadow it is, and how high above it the shade reaches.
    // A branch below that height is shaded too, so one map serves the snow and the trees.
    this.target = new THREE.RenderTarget(this.width, this.height, {
      format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4,
    });
    this.map = this.target.texture;
  }

  setSun({ altitude, azimuth }) {
    this.sunward.value.set(Math.sin(azimuth), -Math.cos(azimuth));
    this.climb.value = Math.tan(altitude);
  }

  shadeUv(xz) {
    return xz.sub(vec2(this.near.x, this.near.z)).div(vec2(this.width, this.height).mul(SHADE_CELL));
  }

  /** 1 over the lidar area, fading to 0 at its edge: the shade map covers nothing beyond. */
  known(uv) {
    const inset = min(uv, uv.oneMinus());
    return smoothstep(0, 0.012, min(inset.x, inset.y));
  }

  /** Metres above the snow that shade reaches; 0 beyond the lidar area. */
  shadeHeight(uv) {
    return texture(this.map, uv).level(0).g.mul(SHADE_TOP).mul(this.known(uv));
  }

  /** For the snow: x is how much sun gets past the trees, y how much of the sky does. */
  onSnow(xz) {
    const uv = this.shadeUv(xz);
    const crowd = texture(this.map, uv).level(4).r;
    // Fades out at the map's edge, where its smaller copies would smear shadows across the land beyond.
    const known = this.known(uv).mul(this.drawn);
    return vec2(smoothstep(0, 1, texture(this.map, uv).r).mul(0.94), crowd.mul(0.5)).mul(known).oneMinus();
  }
}

export class Trees {
  /** shade: the map to draw their shadows in. lodges: what else casts one. reach: how far each level of detail is used, against the usual. */
  constructor(forest, shade, lodges, reach = 1) {
    this.forest = forest;
    this.shade = shade;
    this.reach = reach;
    this.lodges = lodges;
    this.grown = uniform(1); // how tall the trees stand, of their full height
    // The lidar's trees first, then the planted belt.
    const { belt } = forest;
    this.count = forest.count + belt.count;
    const join = (Kind, of) => {
      const all = new Kind(this.count);
      all.set(forest[of]);
      if (belt.count) all.set(belt[of], forest.count);
      return all;
    };
    this.x = join(Float32Array, 'x');
    this.z = join(Float32Array, 'z');
    this.kind = join(Uint8Array, 'kind');
    this.own = Float32Array.from({ length: this.count }, (_, i) => (i * 0.61803) % 1);
    this.numbers = new Float32Array(ROW * 2 * Math.ceil(this.count / ROW) * 4);
    const tall = join(Float32Array, 'y');
    for (let i = 0, k = 0; i < this.count; i++, k += 8) {
      this.numbers[k] = this.x[i];
      this.numbers[k + 1] = tall[i];
      this.numbers[k + 2] = this.z[i];
      this.numbers[k + 5] = this.own[i];
      this.numbers[k + 6] = this.kind[i];
    }
    this.list = new THREE.DataTexture(this.numbers, ROW * 2, this.numbers.length / (ROW * 8), THREE.RGBAFormat, THREE.FloatType);
    this.blocks = [...forest.blocks, ...forest.beltBlocks.map((b) => ({ ...b, start: b.start + forest.count, end: b.end + forest.count }))];
    this.box = new THREE.Box3();
    this.wide = new THREE.PerspectiveCamera();
    this.frustum = new THREE.Frustum();
  }

  /** Draw detail closer in, or further out, from the next choice of trees on. */
  setReach(reach) {
    this.reach = reach;
    this.levels?.forEach((level, k) => (level.until = DETAIL[k].until * reach));
    this.chosen = this.next = null;
  }

  /** For the shaders: tree number `i` as [x, y, z, height] and [radius, a number of its own, kind]. */
  read(i) {
    const at = ivec2(i.mod(ROW).mul(2), i.div(ROW));
    return [textureLoad(this.list, at), textureLoad(this.list, at.add(ivec2(1, 0)))];
  }

  /** Call after forest.clear(): redraws the shadows without the trees that were left out. */
  update(renderer) {
    const { forest, numbers, shadeScene } = this;
    let k = 3;
    for (const t of [forest, forest.belt])
      for (let i = 0; i < t.count; i++, k += 8) {
        numbers[k] = t.hidden[i] ? 0 : t.tall[i];
        numbers[k + 1] = t.hidden[i] ? 0 : t.wide[i];
      }
    this.list.needsUpdate = true;
    const colour = renderer.getClearColor(new THREE.Color());
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.shade.target);
    renderer.render(shadeScene, new THREE.OrthographicCamera());
    renderer.setRenderTarget(null);
    renderer.setClearColor(colour, 1);
    this.shade.drawn.value = 1;
  }

  /** One rectangle per tree, laid along its shadow; where shadows overlap, the higher shade is kept. */
  buildShade(groundHeight) {
    const { forest } = this;
    const { climb, sunward } = this.shade;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.instanceCount = forest.count;
    const [place, build] = this.read(int(instanceIndex));
    const wide = build.x.mul(select(build.z.equal(DEAD), DEAD_SHADE, 1)); // bare branches shade little
    const keepHighest = () => new THREE.MeshBasicNodeMaterial({
      side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const m = keepHighest();
    const long = min(place.w.mul(1.8).div(climb), 220); // longer than on the flat, for ground that falls away
    const spot = vec2(positionGeometry.x.mul(wide), mix(wide.negate(), long, positionGeometry.y));
    const xz = place.xz.add(vec2(sunward.y.negate(), sunward.x).mul(spot.x)).sub(sunward.mul(spot.y));
    const uv = this.shade.shadeUv(xz);
    const pack = (at) => vec4(at.x.mul(2).sub(1), at.y.mul(2).oneMinus(), 0, 1);
    m.vertexNode = pack(uv);
    const vSpot = varying(spot, 'vSpot');
    const vXz = varying(xz, 'vXz');
    const vTree = varying(vec3(place.w, max(wide, 0.01), place.y), 'vCaster');
    m.fragmentNode = Fn(() => {
      // shadeTop() in forest.js.
      const steep = vTree.x.div(vTree.y);
      const lean = min(climb.div(steep), 0.99);
      const level = lean.mul(lean).oneMinus().sqrt();
      const side = abs(vSpot.x);
      const top = select(vSpot.y.mul(level).greaterThanEqual(lean.mul(side)),
        vTree.x.sub(steep.mul(level).mul(side)).sub(vSpot.y.mul(climb)), vTree.x.sub(steep.mul(vSpot.length())));
      const above = max(top.add(vTree.z).sub(groundHeight(vXz)), 0);
      return vec4(min(above, 1), min(above.div(SHADE_TOP), 1), 0, 1);
    })();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    this.shadeScene = new THREE.Scene().add(mesh);
    if (this.lodges.length) {
      const stored = (above) => vec4(min(above, 1), min(above.div(SHADE_TOP), 1), 0, 1);
      this.shadeScene.add(shadeLodges(this.lodges, { shadeUv: (at) => this.shade.shadeUv(at), groundHeight, level: sunward, climb, pack, stored, material: keepHighest() }));
    }
  }

  /** light: the scene's shared shading pieces. Returns what to add to the scene. */
  build({ toSun, sunlight, around, throughAir, lightAt, groundHeight, snow, curve, settled }) {
    this.buildShade(groundHeight);
    const group = new THREE.Group();
    const last = DETAIL.length - 1;
    const every = KINDS.map((_, kind) => this.kind.reduce((n, k) => n + (k === kind), 0));
    // From far off all kinds look alike, so the last level draws them with one shape.
    this.levels = DETAIL.map((detail, level) => {
      const material = this.material(detail, level === last, { toSun, sunlight, around, throughAir, lightAt, snow, curve, settled });
      const sets = (level === last ? KINDS.slice(0, 1) : KINDS).map((kind, k) => {
        const geometry = shape(detail, kind);
        const room = level === last ? this.count : Math.min(every[k], detail.room);
        // Not marked dynamic: Three.js would send all of it again every frame, changed or not.
        const ids = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, room)), 1);
        geometry.setAttribute('tree', ids);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        group.add(mesh);
        return { mesh, ids, room, used: 0 };
      });
      return { until: detail.until * this.reach, sets };
    });
    return group;
  }

  material(detail, mixed, { toSun, sunlight, around, throughAir, lightAt, snow, curve, settled }) {
    const listed = attribute('tree', 'float');
    const number = floor(listed.div(THINNED));
    const thinned = listed.sub(number.mul(THINNED));
    const [place, raw] = this.read(int(number));
    const dead = raw.z.equal(DEAD);
    const wider = select(thinned.greaterThan(1.5), THIN[1].wider, select(thinned.greaterThan(0.5), THIN[0].wider, 1));
    const build = vec2(raw.x.mul(wider).mul(mixed ? select(dead, 0.3, 1) : 1), raw.y);
    const reachOut = varying(build.x, 'vWide');
    const part = attribute('part', 'vec3');
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const turned = (v) => {
      const a = build.y.mul(6.283);
      const [s, c] = [a.sin(), a.cos()];
      return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    };
    material.positionNode = Fn(() => {
      // Branches part round someone skiing through them, or there would be nothing else to see. The trunk stays.
      const parted = min(build.x, max(place.xz.sub(cameraPosition.xz).length().sub(0.5), 0.3));
      const reach = select(part.z.greaterThan(0.5), build.x, parted);
      const p = turned(positionGeometry).mul(vec3(reach, place.w.mul(this.grown), reach)).add(place.xyz).toVar();
      const away = p.xz.sub(cameraPosition.xz);
      p.y.subAssign(dot(away, away).mul(curve));
      return p;
    })();
    const point = varying(material.positionNode, 'vTree');
    const up = varying(positionGeometry.y, 'vUp');
    const above = varying(positionGeometry.y.mul(place.w), 'vAbove');
    const facing = varying(turned(attribute('normal', 'vec3')), 'vFacing');
    const branch = varying(part, 'vBranch');
    const own = varying(build.y, 'vOwn');
    const bare = varying(select(dead, float(1), float(0)), 'vBare');
    const pine = varying(select(raw.z.equal(1), float(1), float(0)), 'vPine');
    const flatLight = varying(lightAt(place.xz), 'vTreeLight');

    material.colorNode = Fn(() => {
      const n = normalize(facing).toVar();
      const under = select(frontFacing, float(0), float(1));
      const distance = point.sub(cameraPosition).length();
      const settle = smoothstep(35, 85, distance); // detail fades to its average before it is smaller than a pixel
      const crest = abs(fract(branch.y).sub(0.5)).mul(2).toVar(); // 1 along the middle of a branch, 0 between two
      let rough = float(0.5);
      if (detail.needles) {
        const twig = abs(fract(branch.y.mul(5).add(own.mul(7))).sub(0.5)).mul(2);
        const needle = abs(fract(branch.x.mul(reachOut).mul(16).sub(twig.mul(1.4))).sub(0.5)).mul(2);
        const thin = branch.x.mul(0.95).sub(crest.mul(0.5)).sub(twig.mul(0.28)).add(needle.mul(0.16));
        Discard(thin.greaterThan(settle.mul(0.6).add(0.42)).and(branch.z.lessThan(0.5)));
        rough = mix(mx_noise_float(point.mul(3.1)).mul(0.7).add(mx_noise_float(point.mul(13)).mul(0.5)).add(0.5), float(0.5), settle).toVar();
      }
      // Snow lies along the tops of the branches, more of it toward the treetop.
      const lies = up.mul(0.24).add(crest.mul(0.3)).add(branch.x.oneMinus().mul(0.12));
      const dusted = smoothstep(0.62, 0.86, rough.add(lies).sub(0.12));
      // Further off, one roll of the dice per branch keeps the snow patchy without fine noise.
      const luck = fract(sin(floor(branch.y).mul(12.99).add(floor(up.mul(DETAIL[1].tiers)).mul(78.23)).add(own.mul(311.7))).mul(4375.85));
      const plain = smoothstep(0.3, 0.6, lies.add(luck.mul(0.5)).sub(0.25)).mul(0.62);
      const far = smoothstep(140, 380, distance);
      const white = mix(mix(dusted, plain, detail.needles ? settle : 1), up.mul(0.1).add(0.05), far)
        .add(settled.mul(mix(up.mul(0.35).add(0.35), float(0.12), far))).min(1)
        .mul(under.oneMinus()).mul(0.85);
      const green = mix(vec3(...NEEDLES), vec3(...PINE), pine).mul(own.mul(0.6).add(0.7)).mul(rough.mul(0.8).add(0.6));
      const colour = mix(mix(green, vec3(...snow), white), mix(vec3(...BARK), vec3(...GREY), bare), max(branch.z, bare));

      // Shaded if the forest's shadow at this spot reaches higher than this branch.
      const uv = this.shade.shadeUv(point.xz);
      const mapped = this.shade.known(uv);
      const reach = this.shade.shadeHeight(uv);
      const sun = smoothstep(0.6, 2.6, reach.sub(above)).mul(0.93).oneMinus()
        .mul(mix(up.mul(0.6).add(0.4), float(1), mapped)); // beyond it, neighbours shade the lower branches
      const towards = max(dot(n, toSun).mul(0.8).add(0.2), 0).mul(under.mul(0.75).oneMinus());
      // Deep inside the crown, and low among neighbours, less of the sky shows.
      const open = branch.x.mul(0.6).add(0.4).mul(up.mul(0.5).add(0.5)).mul(under.mul(0.5).oneMinus());
      const lit = colour.mul(sunlight.mul(towards).mul(sun).mul(flatLight.x).add(max(around(n), 0).mul(open).mul(flatLight.y))).div(Math.PI);
      return throughAir(lit, point);
    })();
    return material;
  }

  /**
   * Refresh the trees to draw, if the view has changed enough to matter. A new choice is started early, halfway
   * to the limit, and made a part per frame; if the view reaches the limit first, the rest is done at once.
   */
  follow(camera) {
    const { position: p, rotation: r } = camera;
    const now = [p.x, p.y, p.z, r.x, r.y, r.z, camera.aspect];
    /** How far the view has gone from an earlier one: 1 is the limit. */
    const strayed = (was) => (!was || now[6] !== was[6] ? Infinity : Math.max(
      Math.hypot(now[0] - was[0], now[1] - was[1], now[2] - was[2]) / MOVED,
      (Math.abs(Math.sin((now[4] - was[4]) / 2)) * 2 + Math.abs(now[3] - was[3]) + Math.abs(now[5] - was[5])) / TURNED,
    ));
    const begin = () => {
      const { wide } = this;
      wide.copy(camera, false);
      wide.zoom = 1; // a zoomed view changes too quickly to choose for
      wide.fov += WIDER;
      wide.updateProjectionMatrix();
      wide.updateMatrixWorld();
      this.frustum.setFromProjectionMatrix(wide.projectionMatrix.clone().multiply(wide.matrixWorldInverse), wide.coordinateSystem, wide.reversedDepth);
      this.next = { view: now, work: this.choose(now[0], now[2], this.frustum) };
    };
    const carryOn = () => {
      if (!this.next.work.next().done) return;
      this.chosen = this.next.view;
      this.next = null;
    };
    if (strayed(this.chosen) >= 1) {
      if (this.next && strayed(this.next.view) >= 1) this.next = null;
      if (!this.next) begin();
      while (this.next) carryOn();
    } else if (this.next) carryOn();
    else if (strayed(this.chosen) >= 0.5) begin();
  }

  /** Share the trees in view out among the levels of detail, stopping every PART trees. Nothing shows until the end. */
  *choose(x, z, frustum) {
    const { x: tx, z: tz, own, kind, levels, box } = this;
    for (const { sets } of levels) for (const s of sets) s.used = 0;
    const spots = [];
    for (const b of this.blocks) {
      box.min.set(b.x - 10, b.low - 6, b.z - 10);
      box.max.set(b.x + BLOCK + 10, b.high + 4, b.z + BLOCK + 10);
      if (!frustum.intersectsBox(box)) continue;
      const dx = Math.max(b.x - x, 0, x - b.x - BLOCK);
      const dz = Math.max(b.z - z, 0, z - b.z - BLOCK);
      spots.push([Math.hypot(dx, dz), b]);
    }
    spots.sort((a, b) => a[0] - b[0]);
    const last = levels.length - 1;
    const [distant] = levels[last].sets;
    yield;
    let handled = 0;
    for (const [closest, b] of spots) {
      if (handled > PART) {
        handled = 0;
        yield;
      }
      const thin = THIN.findLastIndex((t) => closest > t.from * this.reach) + 1;
      if (thin || closest > levels[last - 1].until * 1.15) {
        const step = thin ? THIN[thin - 1].one : 1;
        const ids = distant.ids.array;
        let { used } = distant;
        for (let i = b.start; i < b.end; i += step) ids[used++] = i * THINNED + thin;
        handled += (b.end - b.start) / step / 4; // no choice to make, so far quicker
        distant.used = used;
        continue;
      }
      handled += b.end - b.start;
      for (let i = b.start; i < b.end; i++) {
        // Each tree changes over at its own distance, so no line sweeps through the forest.
        const away = Math.hypot(tx[i] - x, tz[i] - z) * (0.87 + own[i] * 0.26);
        let level = 0;
        while (away >= levels[level].until) level++;
        let set;
        // A full level spills into the next.
        while ((set = level === last ? distant : levels[level].sets[kind[i]]) !== distant && set.used >= set.room) level++;
        set.ids.array[set.used++] = i * THINNED;
      }
    }
    yield;
    for (const { sets } of levels)
      for (const { mesh, ids, used } of sets) {
        mesh.geometry.instanceCount = used;
        ids.clearUpdateRanges();
        ids.addUpdateRange(0, used);
        ids.needsUpdate = true;
      }
    this.drawn = levels.map(({ sets }) => sets.map((s) => s.used));
  }
}
