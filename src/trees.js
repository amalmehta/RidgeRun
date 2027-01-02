// Draws the forest: four kinds of tree, copied to every place a tree stands, in full close by and as pictures further off.
// The shapes are invented; each tree's height, width and place are measured.
// Every tree's numbers stay on the graphics card in one texture. A frame only says which of them to draw.
import * as THREE from 'three/webgpu';
import {
  Discard, Fn, If, abs, atan, attribute, cameraPosition, cameraProjectionMatrix, clamp, dot, float, floor, fract, instanceIndex, int, ivec2, max, min, mix, normalize, sin,
  positionGeometry, select, smoothstep, texture, textureLoad, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { KINDS, SEGMENTS, sprayTexture, treeShape } from './foliage.js';
import { BLOCK, DEAD, DEAD_SHADE, SHADE_CELL, SHADE_TOP } from './forest.js';
import { shadeLodges } from './lodge.js';

const NEEDLES = [0.034, 0.046, 0.024]; // approximate share of light a dark conifer reflects; olive rather than green, as in photographs of the ridge
const PINE = [0.041, 0.05, 0.023]; // a little yellower
// How see-through a branch is only decides how many of a pixel's samples it covers. Kept in the picture too, it would darken the edges later.
const SOLID = {
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
};
const FROST = 1; // how white the tips of the needles are, at most. Set by eye.
// Far off, tips and gaps run together and all of a tree is a little see-through. Frosted for that, whole hillsides turned grey and sparkled.
const FROSTED = { from: 60, to: 420, left: 0.22 }; // metres over which that wears off, and how much stays
const USUAL = Math.tan((26 * Math.PI) / 180); // the usual view is 52° from top to bottom; zoomed in, what is far off looks nearer
const BARK = [0.07, 0.05, 0.036];
const GREY = [0.17, 0.155, 0.14]; // weathered dead wood
// Trees closer than this are drawn branch by branch. Further off, each is a board that always faces the camera, with a
// picture of the same tree on it, taken once at the start.
const CLOSE = 42; // metres
const STRAIGHT = 18; // metres; from here on branches are straight, with half the corners: how they bend would be a pixel or two
const FADE = 0.3; // over this last share of that distance, one turns into the other
const ROOM = 8000; // close trees of each kind, at most
const VIEWS = 8; // pictures of each kind, from all round
const [SIDE, LOW, HIGH] = [1.1, -0.1, 1.03]; // what a picture spans: radii to each side, and heights from the foot
const TRUNK = 0.09; // how thick a trunk can be, against its crown's radius; what is further out is branches
const TILT = Math.tan(0.16) * 0.22; // the pictures are taken from a little above
// Far off, where a tree is a pixel or two wide, each one drawn stands for several and is wider to match.
const THIN = [
  { from: 1400, one: 2, wider: 1.4 },
  { from: 2600, one: 4, wider: 1.9 },
];
// The choice of trees is kept until the camera has moved or turned this far, and made for a view wider by more than that.
const MOVED = 4; // metres
const TURNED = 0.05; // radians
const [GAPS, LEAKS] = [1.3, 0.5]; // metres from one gap in the branches to the next, in a tree's shadow, and how much of the shadow goes there
const WIDER = 10; // degrees
const PART = 6000; // trees handled per frame while a new choice is made
const ROW = 1024; // trees per row of the texture; each takes two texels: x, y, z, height; then radius, a number of its own, kind
const THINNED = 4; // a tree is listed as its number times this, plus how far it is thinned

/** The shadows of the trees and buildings, as a map over the near ground. Empty, so full sun, until Trees.update() draws it. */
const SMOOTH = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 };
const TRADES = 1; // seconds in which one shadow map takes over from the other
export class Shade {
  constructor(near) {
    this.near = near;
    this.width = Math.ceil((near.width - 1) / SHADE_CELL);
    this.height = Math.ceil((near.height - 1) / SHADE_CELL);
    // The sun as the shadow map needs it: the level direction toward it, and how far it climbs per metre.
    this.sunward = uniform(new THREE.Vector2());
    this.climb = uniform(1);
    this.aim = { sunward: uniform(new THREE.Vector2()), climb: uniform(1) }; // the same for the map being drawn
    this.drawn = uniform(0);
    // For every half metre of snow: how deep in tree shadow it is, and how high above it the shade reaches.
    // A branch below that height is shaded too, so one map serves the snow and the trees.
    // While the sun moves there is a second map: one is drawn a slice at a time as the other shows, and then they trade places.
    this.targets = [this.target(), null];
    const nothing = new THREE.DataTexture(new Uint8Array(2), 1, 1, THREE.RGFormat, THREE.UnsignedByteType);
    Object.assign(nothing, SMOOTH, { needsUpdate: true }); // whatever takes its place is read the way this one was
    this.maps = [texture(this.targets[0].texture), texture(nothing)];
    this.second = uniform(0); // how much of the second map shows
    this.front = 0;
  }

  target() {
    return new THREE.RenderTarget(this.width, this.height, {
      format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, ...SMOOTH,
    });
  }

  /** What the maps hold at `uv`; way: how to read one. */
  read(uv, way = (map) => map) {
    return Fn(() => {
      const value = way(this.maps[0].sample(uv)).toVar();
      If(this.second.greaterThan(0), () => {
        value.assign(mix(value, way(this.maps[1].sample(uv)), this.second));
      });
      return value;
    })();
  }

  setSun(sun) {
    this.aimAt(sun);
    this.sunward.value.copy(this.aim.sunward.value);
    this.climb.value = this.aim.climb.value;
    this.showing = sun;
    this.part = null;
    this.second.value = this.front;
  }

  /** Done with trading places: the front map alone, for whichever sun was aimed at last. It has to be drawn afresh. */
  settle() {
    if (this.part) this.setSun(this.part.sun);
  }

  aimAt({ altitude, azimuth }) {
    this.aim.sunward.value.set(Math.sin(azimuth), -Math.cos(azimuth));
    this.aim.climb.value = Math.tan(altitude);
  }

  /** Call once a picture while the sun moves: draws the next map bit by bit, then lets it take over. sun: where it is now, or null to begin no other map. draw(target, part, parts) draws one slice. */
  follow(sun, dt, parts, draw) {
    const { sunward, climb, aim } = this;
    if (!this.part) {
      if (!sun) return;
      this.aimAt(sun);
      this.part = { sun, done: 0, shown: 0, from: sunward.value.clone(), climb: climb.value };
    }
    const { part, front } = this;
    const back = 1 - front;
    if (part.done < parts) {
      if (!this.targets[back]) this.maps[back].value = (this.targets[back] = this.target()).texture;
      draw(this.targets[back], part.done++, parts);
      return;
    }
    part.shown = Math.min(1, part.shown + dt / TRADES);
    this.second.value = back ? part.shown : 1 - part.shown;
    sunward.value.lerpVectors(part.from, aim.sunward.value, part.shown).normalize();
    climb.value = part.climb + (aim.climb.value - part.climb) * part.shown;
    if (part.shown === 1) [this.front, this.part, this.showing] = [back, null, part.sun];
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
    return this.read(uv, (map) => map.level(0)).g.mul(SHADE_TOP).mul(this.known(uv));
  }

  /** For the snow: x is how much sun gets past the trees, y how much of the sky does. */
  onSnow(xz) {
    const uv = this.shadeUv(xz);
    const crowd = this.read(uv, (map) => map.level(4)).r;
    // Fades out at the map's edge, where its smaller copies would smear shadows across the land beyond.
    const known = this.known(uv).mul(this.drawn);
    return vec2(smoothstep(0, 1, this.read(uv).r).mul(0.94), crowd.mul(0.5)).mul(known).oneMinus();
  }
}

export class Trees {
  /** shade: the map to draw their shadows in. lodges: what else casts one. reach: how far off trees are drawn in full, against the usual. fine: pictures with more pixels. early: trees built before, to take the shapes and pictures from. */
  constructor(forest, shade, lodges, reach = 1, fine = true, early = null) {
    this.early = early;
    this.close = uniform(CLOSE * reach);
    this.fine = fine;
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
    this.close.value = CLOSE * reach;
    this.chosen = this.next = null;
  }

  /** For the shaders: tree number `i` as [x, y, z, height] and [radius, a number of its own, kind]. */
  read(i) {
    const at = ivec2(i.mod(ROW).mul(2), i.div(ROW));
    return [textureLoad(this.list, at), textureLoad(this.list, at.add(ivec2(1, 0)))];
  }

  /** Get the graphics card ready to draw the shadow map. */
  async readyShade(renderer) {
    renderer.setRenderTarget(this.shade.targets[0]);
    const ready = renderer.compileAsync(this.shadeScene, new THREE.OrthographicCamera()); // it lists what to do before it first waits
    renderer.setRenderTarget(null);
    await ready;
  }

  /** Call after forest.clear(): redraws the shadows without the trees that were left out. */
  update(renderer) {
    const { forest, numbers } = this;
    let k = 3;
    for (const t of [forest, forest.belt])
      for (let i = 0; i < t.count; i++, k += 8) {
        numbers[k] = t.hidden[i] ? 0 : t.tall[i];
        numbers[k + 1] = t.hidden[i] ? 0 : t.wide[i];
      }
    this.list.needsUpdate = true;
    this.shade.settle(); // what was drawn of another map had the trees as they were
    this.drawShade(renderer, this.shade.targets[this.shade.front]);
  }

  /** Draw the shadows in `target`, all of them or one slice of as many as `parts`. */
  drawShade(renderer, target, part = 0, parts = 1) {
    const { shadeScene, shadows } = this;
    const each = Math.ceil(this.forest.count / parts);
    const last = part === parts - 1;
    shadows.from.value = part * each;
    shadows.geometry.instanceCount = Math.max(0, Math.min(each, this.forest.count - part * each));
    if (shadows.lodges) shadows.lodges.visible = last;
    target.texture.mipmapsAutoUpdate = last;
    const colour = renderer.getClearColor(new THREE.Color());
    const { autoClear } = renderer;
    renderer.autoClear = !part;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.render(shadeScene, new THREE.OrthographicCamera());
    renderer.setRenderTarget(null);
    renderer.setClearColor(colour, 1);
    renderer.autoClear = autoClear;
  }

  /** One rectangle per tree, laid along its shadow; where shadows overlap, the higher shade is kept. */
  buildShade(groundHeight) {
    const { forest } = this;
    const { climb, sunward } = this.shade.aim;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.instanceCount = forest.count;
    const from = uniform(0, 'int'); // the first tree of the slice
    this.shadows = { geometry: g, from };
    const [place, build] = this.read(int(instanceIndex).add(from));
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
    const vGap = varying(xz.div(GAPS).add(vec2(371, 917).mul(build.y)), 'vGap'); // each tree has gaps of its own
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
      // Here and there the sun finds a gap between the branches. Where shadows overlap, there are fewer.
      const [cell, part] = [floor(vGap).toVar(), smoothstep(0, 1, fract(vGap)).toVar()];
      const luck = (x, y) => fract(sin(cell.x.add(x).mul(127.1).add(cell.y.add(y).mul(311.7))).mul(43758.5453));
      const gap = mix(mix(luck(0, 0), luck(1, 0), part.x), mix(luck(0, 1), luck(1, 1), part.x), part.y);
      return vec4(min(above, 1).mul(smoothstep(0.5, 0.85, gap).mul(LEAKS).oneMinus()), min(above.div(SHADE_TOP), 1), 0, 1);
    })();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    this.shadeScene = new THREE.Scene().add(mesh);
    if (this.lodges.length) {
      const stored = (above) => vec4(min(above, 1), min(above.div(SHADE_TOP), 1), 0, 1);
      this.shadeScene.add(this.shadows.lodges = shadeLodges(this.lodges, { shadeUv: (at) => this.shade.shadeUv(at), groundHeight, level: sunward, climb, pack, stored, material: keepHighest() }));
    }
  }

  /** light: the scene's shared shading pieces. Returns what to add to the scene. */
  build(light) {
    this.buildShade(light.groundHeight);
    const group = new THREE.Group();
    if (this.early) Object.assign(this, { spray: this.early.spray, shapes: this.early.shapes, plain: this.early.plain, pictures: this.early.pictures });
    else {
      this.spray = sprayTexture();
      this.shapes = KINDS.map((kind) => treeShape(kind, this.fine ? SEGMENTS : 1, this.fine ? 0 : 1));
      this.plain = KINDS.map((kind) => treeShape(kind, 0, this.fine ? 0 : 1));
      this.buildPictures();
    }
    const put = (geometry, material, room) => {
      // Not marked dynamic: Three.js would send all of it again every frame, changed or not.
      const ids = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, room)), 1);
      geometry.setAttribute('tree', ids);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      group.add(mesh);
      return { mesh, ids, room, used: 0 };
    };
    const every = KINDS.map((_, kind) => this.kind.reduce((n, k) => n + (k === kind), 0));
    const full = this.fullMaterial(light);
    this.full = this.shapes.map((shape, k) => put(shape, full, Math.min(every[k], ROOM)));
    this.further = this.plain.map((shape, k) => put(shape, full, Math.min(every[k], ROOM)));
    const board = new THREE.InstancedBufferGeometry();
    board.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    board.setIndex([0, 1, 2, 1, 3, 2]);
    this.boards = put(board, this.boardMaterial(light), this.count);
    return group;
  }

  /** What shows at a spot on a tree drawn in full: how white it is, how light the needles, how open to the sky, whether it is bark, and which way it faces. toEye: toward whoever looks. */
  leaf(facing, flat, toEye, settled) {
    const part = varying(attribute('part', 'vec4'), 'vPart');
    const open = varying(attribute('deep', 'float'), 'vDeep');
    const bark = part.w;
    const spray = texture(this.spray, part.xy).toVar();
    const cover = max(bark, spray.a.mul(1.25)).min(1).toVar();
    const [needles, heap] = [spray.r.div(spray.a.max(0.02)), spray.g.div(spray.a.max(0.02))];
    const above = smoothstep(-0.06, 0.06, dot(flat, toEye)).toVar(); // 0 for the underside of a branch
    const luck = fract(part.z.mul(7.31));
    const white = smoothstep(0.42, 0.6, heap.mul(luck.mul(0.75).add(0.32)).add(settled.mul(0.4))).mul(above).mul(bark.oneMinus());
    return { cover, white, needles, open: open.mul(above.mul(0.55).add(0.45)), bark, n: normalize(facing) };
  }

  /** The pictures the boards show: every kind from all round, side by side. Two of each: what it is made of, and which way it faces. */
  buildPictures() {
    const [wide, tall] = this.fine ? [256, 512] : [96, 192];
    const target = () => new THREE.RenderTarget(wide * VIEWS, tall * KINDS.length, {
      type: THREE.UnsignedByteType, depthBuffer: true, samples: 4, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 2,
    });
    this.pictures = [target(), target()];
    this.taking = uniform(0); // which of the two is being taken
    const row = uniform(0).onObjectUpdate(({ object }) => object.userData.row);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const view = float(instanceIndex);
    const a = view.mul((2 * Math.PI) / VIEWS);
    const [s, c] = [a.sin(), a.cos()];
    const seen = (v) => vec3(v.x.mul(c).sub(v.z.mul(s)), v.y, v.x.mul(s).add(v.z.mul(c))); // right, up, toward the eye
    const p = seen(positionGeometry);
    const at = vec2(p.x.div(SIDE * 2).add(0.5).add(view).div(VIEWS), row.add(1).sub(p.y.sub(p.z.mul(TILT)).sub(LOW).div(HIGH - LOW)).div(KINDS.length));
    const within = varying(vec2(p.x, p.y.sub(p.z.mul(TILT)).sub(LOW).div(HIGH - LOW)), 'vWithin');
    const depth = p.z.mul(this.reversed ? 0.4 : -0.4).add(0.5);
    m.vertexNode = vec4(at.x.mul(2).sub(1), at.y.mul(2).oneMinus(), depth, 1);
    m.depthNode = varying(depth, 'vPictureDepth');
    m.fragmentNode = Fn(() => {
      const { cover, white, needles, open, bark, n } = this.leaf(varying(seen(attribute('normal', 'vec3')), 'vPictureFacing'), varying(seen(attribute('topside', 'vec3')), 'vPictureFlat'), normalize(vec3(0, 0.25, 1)), float(0));
      Discard(cover.lessThan(0.5).or(abs(within.x).greaterThan(SIDE)).or(abs(within.y.sub(0.5)).greaterThan(0.5))); // or it would show in the next picture
      return mix(vec4(white, needles, bark, 1), vec4(n.mul(0.5).add(0.5), open), this.taking);
    })();
    this.studio = new THREE.Scene();
    this.shapes.forEach((shape, k) => {
      const g = shape.clone();
      g.instanceCount = VIEWS;
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.userData.row = k;
      this.studio.add(mesh);
    });
  }

  /** Take them. Needed once, before the trees show. */
  async takePictures(renderer) {
    const camera = new THREE.OrthographicCamera();
    const into = (target, work) => {
      const colour = renderer.getClearColor(new THREE.Color());
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      const done = work();
      renderer.setRenderTarget(null);
      renderer.setClearColor(colour, 1);
      return done;
    };
    await into(this.pictures[0], () => renderer.compileAsync(this.studio, camera));
    this.pictures.forEach((target, k) => {
      this.taking.value = k;
      into(target, () => renderer.render(this.studio, camera));
      // Without WebGPU, Three.js makes the smaller copies before the picture itself has arrived.
      if (!renderer.backend.isWebGPUBackend) renderer.backend.generateMipmaps(target.texture);
    });
    for (const { geometry } of this.studio.children) geometry.dispose();
    this.studio = null;
  }

  /** What every tree needs to know of itself, worked out once per corner. */
  tree({ lightAt, airTo, sunward, climb }) {
    const listed = attribute('tree', 'float');
    const number = floor(listed.div(THINNED));
    const [place, raw] = this.read(int(number));
    const away = place.xz.sub(cameraPosition.xz);
    // Each tree changes over at its own distance, so no line sweeps through the forest.
    const distance = away.length().mul(raw.y.mul(0.26).add(0.87)).div(this.close);
    // The shade of what stands sunward: looked up just outside the crown, or a tree would stand in its own.
    const beside = raw.x.add(0.8);
    const uv = this.shade.shadeUv(place.xz.add(sunward.mul(beside)));
    const reach = this.shade.shadeHeight(uv).sub(climb.mul(beside));
    const about = varying(vec4(reach, raw.y, select(raw.z.equal(DEAD), float(1), float(0)), select(raw.z.equal(1), float(1), float(0))), 'vTreeAbout');
    return {
      place, raw, away, distance, thinned: listed.sub(number.mul(THINNED)), air: airTo(place.xyz, 'Tree'),
      shaded: about.x, own: about.y, dead: about.z, pine: about.w,
      flatLight: varying(lightAt(place.xz, place.y), 'vTreeLight'),
    };
  }

  /** The light a spot on a tree sends to the eye. above: metres over the foot. lamps: what falls on it from those at night. */
  lit({ white: lying, needles, open, bark, n, cover, frost = float(1) }, { own, dead, pine, shaded, flatLight, air }, above, lamps, { toSun, sunlight, around, snow }) {
    const white = max(lying, cover.min(1).oneMinus().mul(frost).mul(FROST)); // the thin tips are frosted
    const green = mix(vec3(...NEEDLES), vec3(...PINE), pine).mul(own.mul(0.5).add(0.75)).mul(needles.mul(1.5).add(0.25));
    const colour = mix(mix(green, vec3(...snow).mul(0.92), white), mix(vec3(...BARK), vec3(...GREY), dead), bark);
    const sun = smoothstep(-0.6, 2, shaded.sub(above)).mul(0.93).oneMinus();
    const towards = max(dot(n, toSun).mul(0.78).add(0.22), 0);
    const light = sunlight.mul(towards).mul(sun).mul(open.mul(0.7).add(0.3)).mul(flatLight.x).add(max(around(n), 0).mul(open).mul(flatLight.y)).add(lamps.mul(open.mul(0.6).add(0.4)));
    return air(colour.mul(light).div(Math.PI));
  }

  fullMaterial(light) {
    const { settled, curve } = light;
    const tree = this.tree({ ...light, sunward: this.shade.sunward, climb: this.shade.climb });
    const { place, raw, away, distance } = tree;
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, ...SOLID });
    const a = raw.y.mul(6.283);
    const [s, c] = [a.sin(), a.cos()];
    const turned = (v) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    // Branches part round someone skiing through them, or there would be nothing else to see. The trunk stays.
    const parted = min(raw.x, max(away.length().sub(0.5), 0.3));
    const reach = select(positionGeometry.xz.length().lessThan(TRUNK), raw.x, parted);
    const stands = select(distance.lessThan(1), 1, 0);
    material.positionNode = turned(positionGeometry).mul(vec3(reach, place.w.mul(this.grown), reach)).mul(stands).add(place.xyz).sub(vec3(0, dot(away, away).mul(curve), 0));
    const point = varying(material.positionNode, 'vTree');
    const above = varying(positionGeometry.y.mul(place.w), 'vAbove');
    const there = varying(smoothstep(1, 1 - FADE / 2, distance), 'vThere');
    const facing = varying(turned(attribute('normal', 'vec3')), 'vFacing');
    const flat = varying(turned(attribute('topside', 'vec3')), 'vFlat');
    const lamps = varying(light.night.lampsOn(material.positionNode, normalize(turned(attribute('normal', 'vec3'))), raw.x.mul(0.6).add(0.6)), 'vTreeLamps');
    material.colorNode = Fn(() => {
      const leaf = this.leaf(facing, flat, normalize(cameraPosition.sub(point)), settled);
      return vec4(this.lit(leaf, tree, above, lamps, light), leaf.cover.mul(there));
    })();
    return material;
  }

  boardMaterial(light) {
    const { settled, curve } = light;
    const tree = this.tree({ ...light, sunward: this.shade.sunward, climb: this.shade.climb });
    const { place, raw, away, distance, thinned } = tree;
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, ...SOLID });
    const wider = select(thinned.greaterThan(1.5), THIN[1].wider, select(thinned.greaterThan(0.5), THIN[0].wider, 1));
    const toward = away.negate().div(away.length().max(0.01));
    const right = vec2(toward.y, toward.x.negate());
    const stands = select(distance.greaterThan(1 - FADE), 1, 0);
    const [x, y] = [positionGeometry.x.mul(SIDE), mix(float(LOW), float(HIGH), positionGeometry.y)];
    const out = right.mul(x.mul(raw.x).mul(wider));
    material.positionNode = vec3(out.x, y.mul(place.w).mul(this.grown), out.y).mul(stands).add(place.xyz).sub(vec3(0, dot(away, away).mul(curve), 0));
    // Which two of the pictures it is seen between.
    const from = fract(atan(toward.x, toward.y).div(2 * Math.PI).sub(raw.y).add(2)).mul(VIEWS);
    const first = floor(from).mod(VIEWS);
    const spot = (view) => vec2(positionGeometry.x.mul(0.5).add(0.5).add(view).div(VIEWS), raw.z.add(1).sub(positionGeometry.y).div(KINDS.length));
    const [here, next] = [varying(spot(first), 'vHere'), varying(spot(first.add(1).mod(VIEWS)), 'vNext')];
    const share = varying(smoothstep(0.2, 0.8, fract(from)), 'vShare');
    const above = varying(y.mul(place.w), 'vBoardAbove');
    const there = varying(smoothstep(1 - FADE, 1 - FADE / 2, distance), 'vBoardThere');
    const up = varying(positionGeometry.y, 'vBoardUp');
    const frost = varying(mix(float(1), float(FROSTED.left), smoothstep(FROSTED.from, FROSTED.to, away.length().div(cameraProjectionMatrix.element(1).element(1).mul(USUAL)))), 'vBoardFrost');
    const look = varying(vec4(right, toward), 'vBoardLook');
    const lamps = varying(light.night.lampsOn(material.positionNode, vec3(toward.x, 0, toward.y), raw.x.mul(0.6).add(0.6)), 'vBoardLamps');
    material.colorNode = Fn(() => {
      const [made, faces] = this.pictures.map(({ texture: t }) => mix(texture(t, here), texture(t, next), share).toVar());
      // At its top edge, which the tree stays clear of, a picture catches the foot of the next one.
      const cover = made.a.mul(smoothstep(0.995, 0.98, up)).toVar();
      Discard(cover.lessThan(0.06));
      const of = made.rgb.div(made.a);
      const n = faces.rgb.div(made.a).mul(2).sub(1).toVar();
      const open = clamp(faces.a.div(made.a), 0, 1);
      const world = normalize(vec3(look.x.mul(n.x).add(look.z.mul(n.z)), n.y, look.y.mul(n.x).add(look.w.mul(n.z))));
      const leaf = { white: of.r.add(settled.mul(0.4).mul(open).mul(of.b.oneMinus())).min(1), needles: of.g, bark: of.b, open, n: world, cover: cover.mul(1.2), frost };
      return vec4(this.lit(leaf, tree, above, lamps, light), cover.mul(1.2).min(1).mul(there));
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

  /** Work out which trees in view are drawn in full and which as boards, stopping every PART trees. Nothing shows until the end. */
  *choose(x, z, frustum) {
    const { x: tx, z: tz, own, kind, full, further, boards, box } = this;
    for (const s of [...full, ...further, boards]) s.used = 0;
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
    // While one turns into the other a tree is listed as both, with room for how far the camera moves until the next choice.
    const spare = MOVED * 1.5;
    const [until, from] = [CLOSE * this.reach + spare, CLOSE * this.reach * (1 - FADE) - spare];
    const ids = boards.ids.array;
    yield;
    let handled = 0;
    for (const [closest, b] of spots) {
      if (handled > PART) {
        handled = 0;
        yield;
      }
      if (closest * 0.87 > until) {
        const thin = THIN.findLastIndex((t) => closest > t.from * this.reach) + 1;
        const step = thin ? THIN[thin - 1].one : 1;
        let { used } = boards;
        for (let i = b.start; i < b.end; i += step) ids[used++] = i * THINNED + thin;
        handled += (b.end - b.start) / step / 4; // no choice to make, so far quicker
        boards.used = used;
        continue;
      }
      handled += b.end - b.start;
      for (let i = b.start; i < b.end; i++) {
        const away = Math.hypot(tx[i] - x, tz[i] - z) * (0.87 + own[i] * 0.26); // as in tree()
        const set = (away < STRAIGHT * this.reach ? full : further)[kind[i]];
        if (away < until && set.used < set.room) set.ids.array[set.used++] = i * THINNED;
        if (away > from) ids[boards.used++] = i * THINNED;
      }
    }
    yield;
    for (const { mesh, ids: list, used } of [...full, ...further, boards]) {
      mesh.geometry.instanceCount = used;
      list.clearUpdateRanges();
      list.addUpdateRange(0, used);
      list.needsUpdate = true;
    }
    this.drawn = [full.map((s) => s.used), further.map((s) => s.used), boards.used];
  }
}
