// Draws the forest: one tree shape at three levels of detail, copied to every place a tree stands.
// The shape is invented (a narrow mountain conifer); its height, width and place are measured.
import * as THREE from 'three/webgpu';
import {
  Discard, Fn, abs, attribute, cameraPosition, dot, float, floor, fract, frontFacing, max, min, mix, mx_noise_float, normalize,
  positionGeometry, select, sin, smoothstep, texture, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { BLOCK, SHADE_CELL, SHADE_TOP } from './forest.js';

const NEEDLES = [0.026, 0.046, 0.024]; // approximate share of light a dark conifer reflects
const BARK = [0.07, 0.05, 0.036];
const CROWN_BASE = 0.07; // share of the height that is bare trunk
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
const STRIDE = 6; // x, y, z, height, radius, a number of its own

/** One tree, 1 unit tall and 1 unit in radius: a stack of drooping, ragged skirts of branches. */
function shape({ tiers, points, trunk }) {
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
  const crown = 1 - CROWN_BASE;
  for (let t = 0; t < tiers; t++) {
    const low = CROWN_BASE + (crown * t) / tiers;
    const high = Math.min(1, low + (crown / tiers) * (tiers > 3 ? 2.1 : 1.35));
    const width = Math.pow(1 - t / tiers, 0.85);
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
      const long = k % 2 ? 0.62 + random() * 0.12 : 0.88 + random() * 0.24;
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
  for (let k = 0; k < trunk; k++) {
    const a = (2 * Math.PI * k) / trunk;
    const n = [Math.sin(a), 0, Math.cos(a)];
    const foot = add([n[0] * 0.09, -0.06, n[2] * 0.09], n, 0, 0, 1); // starts below the snow, for steep ground
    add([n[0] * 0.05, 0.5, n[2] * 0.05], n, 0, 0, 1);
    const next = foot - 2 * k + 2 * ((k + 1) % trunk);
    index.push(foot, next, foot + 1, next, next + 1, foot + 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(index);
  g.instanceCount = 0;
  return g;
}

export class Trees {
  constructor(forest) {
    this.forest = forest;
    // For every half metre of snow: how deep in tree shadow it is, and how high above it the shade reaches.
    // A branch below that height is shaded too, so one map serves the snow and the trees.
    this.shadeTarget = new THREE.RenderTarget(forest.shadeWidth, forest.shadeHeight, {
      format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4,
    });
    this.shade = this.shadeTarget.texture;
    // The lidar's trees first, then the planted belt.
    const { belt } = forest;
    this.count = forest.count + belt.count;
    this.source = new Float32Array(this.count * STRIDE);
    const copy = (t, at) => {
      for (let i = 0, k = at * STRIDE; i < t.count; i++, k += STRIDE) {
        this.source[k] = t.x[i];
        this.source[k + 1] = t.y[i];
        this.source[k + 2] = t.z[i];
        this.source[k + 3] = t.tall[i];
        this.source[k + 4] = t.wide[i];
        this.source[k + 5] = (i * 0.61803) % 1;
      }
    };
    copy(forest, 0);
    copy(belt, forest.count);
    this.blocks = [...forest.blocks, ...forest.beltBlocks.map((b) => ({ ...b, start: b.start + forest.count, end: b.end + forest.count }))];
    this.thin = THIN.map(({ one }) => {
      let end = 0;
      const spans = this.blocks.map((b) => [end, (end += Math.ceil((b.end - b.start) / one))]);
      return { spans, source: new Float32Array(end * STRIDE) };
    });
    this.box = new THREE.Box3();
    this.wide = new THREE.PerspectiveCamera();
    this.frustum = new THREE.Frustum();
  }

  thinOut() {
    this.thin.forEach(({ spans, source }, level) => {
      const { one, wider } = THIN[level];
      for (let i = 0; i < this.blocks.length; i++) {
        let to = spans[i][0] * STRIDE;
        for (let k = this.blocks[i].start; k < this.blocks[i].end; k += one, to += STRIDE) {
          for (let m = 0; m < STRIDE; m++) source[to + m] = this.source[k * STRIDE + m];
          source[to + 4] *= wider;
        }
      }
    });
  }

  /** Call after forest.clear(): redraws the shadows without the trees that were left out. */
  update(renderer) {
    const { forest, source, shadeScene } = this;
    let k = 3;
    for (const t of [forest, forest.belt])
      for (let i = 0; i < t.count; i++, k += STRIDE) {
        source[k] = t.hidden[i] ? 0 : t.tall[i];
        source[k + 1] = t.hidden[i] ? 0 : t.wide[i];
      }
    this.thinOut();
    this.casters.needsUpdate = true;
    this.chosen = null;
    const colour = renderer.getClearColor(new THREE.Color());
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.shadeTarget);
    renderer.render(shadeScene, new THREE.OrthographicCamera());
    renderer.setRenderTarget(null);
    renderer.setClearColor(colour, 1);
  }

  /** One rectangle per tree, laid along its shadow; where shadows overlap, the higher shade is kept. */
  buildShade(groundHeight) {
    const { forest } = this;
    const { altitude, azimuth } = forest.sun;
    const climb = Math.tan(altitude);
    const away = [-Math.sin(azimuth), Math.cos(azimuth)];
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.instanceCount = forest.count;
    this.casters = new THREE.InstancedInterleavedBuffer(this.source.subarray(0, forest.count * STRIDE), STRIDE);
    g.setAttribute('place', new THREE.InterleavedBufferAttribute(this.casters, 4, 0));
    g.setAttribute('build', new THREE.InterleavedBufferAttribute(this.casters, 2, 4));
    const place = attribute('place', 'vec4');
    const wide = attribute('build', 'vec2').x;
    const m = new THREE.MeshBasicNodeMaterial({
      side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const long = min(place.w.mul(1.8 / climb), 110); // longer than on the flat, for ground that falls away
    const spot = vec2(positionGeometry.x.mul(wide), mix(wide.negate(), long, positionGeometry.y));
    const xz = place.xz.add(vec2(away[1], -away[0]).mul(spot.x)).add(vec2(...away).mul(spot.y));
    const uv = this.shadeUv(xz);
    m.vertexNode = vec4(uv.x.mul(2).sub(1), uv.y.mul(2).oneMinus(), 0, 1);
    const vSpot = varying(spot, 'vSpot');
    const vXz = varying(xz, 'vXz');
    const vTree = varying(vec3(place.w, max(wide, 0.01), place.y), 'vCaster');
    m.fragmentNode = Fn(() => {
      // shadeTop() in forest.js.
      const steep = vTree.x.div(vTree.y);
      const lean = min(float(climb).div(steep), 0.99);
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
  }

  shadeUv(xz) {
    const { near, shadeWidth, shadeHeight } = this.forest;
    return xz.sub(vec2(near.x, near.z)).div(vec2(shadeWidth, shadeHeight).mul(SHADE_CELL));
  }

  /** 1 over the lidar area, fading to 0 at its edge: the shade map covers nothing beyond. */
  known(uv) {
    const inset = min(uv, uv.oneMinus());
    return smoothstep(0, 0.012, min(inset.x, inset.y));
  }

  /** For the snow: x is how much sun gets past the trees, y how much of the sky does. */
  onSnow(xz) {
    const uv = this.shadeUv(xz);
    const crowd = texture(this.shade, uv).level(4).r;
    // Fades out at the map's edge, where its smaller copies would smear shadows across the land beyond.
    const known = this.known(uv);
    return vec2(smoothstep(0, 1, texture(this.shade, uv).r).mul(0.94), crowd.mul(0.5)).mul(known).oneMinus();
  }

  /** light: the scene's shared shading pieces. Returns what to add to the scene. */
  build({ toSun, sunlight, around, throughAir, lightAt, groundHeight, snow, curve }) {
    this.buildShade(groundHeight);
    const group = new THREE.Group();
    this.levels = DETAIL.map((detail) => {
      const geometry = shape(detail);
      const data = new THREE.InstancedInterleavedBuffer(new Float32Array(Math.min(this.count, detail.room ?? Infinity) * STRIDE), STRIDE);
      // Not marked dynamic: Three.js would send all of it again every frame, changed or not.
      // Two attributes share this buffer. Three.js forgets the changed range after sending the first and would
      // then send all 13 MB for the second, so the range is kept here until choose() replaces it.
      data.clearUpdateRanges = () => {};
      geometry.setAttribute('place', new THREE.InterleavedBufferAttribute(data, 4, 0));
      geometry.setAttribute('build', new THREE.InterleavedBufferAttribute(data, 2, 4));

      const place = attribute('place', 'vec4');
      const build = attribute('build', 'vec2');
      const reachOut = varying(build.x, 'vWide');
      const part = attribute('part', 'vec3');
      const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      const turned = (v) => {
        const a = build.y.mul(6.283);
        const [s, c] = [a.sin(), a.cos()];
        return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
      };
      material.positionNode = Fn(() => {
        const p = turned(positionGeometry).mul(vec3(build.x, place.w, build.x)).add(place.xyz).toVar();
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
          .mul(under.oneMinus()).mul(0.85);
        const green = vec3(...NEEDLES).mul(own.mul(0.6).add(0.7)).mul(rough.mul(0.8).add(0.6));
        const colour = mix(mix(green, vec3(...snow), white), vec3(...BARK), branch.z);

        // Shaded if the forest's shadow at this spot reaches higher than this branch.
        const uv = this.shadeUv(point.xz);
        const mapped = this.known(uv);
        const reach = texture(this.shade, uv).level(0).g.mul(SHADE_TOP).mul(mapped);
        const sun = smoothstep(0.6, 2.6, reach.sub(above)).mul(0.93).oneMinus()
          .mul(mix(up.mul(0.6).add(0.4), float(1), mapped)); // beyond it, neighbours shade the lower branches
        const towards = max(dot(n, toSun).mul(0.8).add(0.2), 0).mul(under.mul(0.75).oneMinus());
        // Deep inside the crown, and low among neighbours, less of the sky shows.
        const open = branch.x.mul(0.6).add(0.4).mul(up.mul(0.5).add(0.5)).mul(under.mul(0.5).oneMinus());
        const lit = colour.mul(sunlight.mul(towards).mul(sun).mul(flatLight.x).add(max(around(n), 0).mul(open).mul(flatLight.y))).div(Math.PI);
        return throughAir(lit, point);
      })();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      group.add(mesh);
      return { ...detail, geometry, data };
    });
    return group;
  }

  /** Refresh the trees to draw, if the view has changed enough to matter. */
  follow(camera) {
    const { position: p, rotation: r } = camera;
    const now = [p.x, p.y, p.z, r.x, r.y, r.z, camera.aspect];
    const was = this.chosen;
    if (was && Math.hypot(now[0] - was[0], now[1] - was[1], now[2] - was[2]) < MOVED && now[6] === was[6] &&
      Math.abs(Math.sin((now[4] - was[4]) / 2)) * 2 + Math.abs(now[3] - was[3]) + Math.abs(now[5] - was[5]) < TURNED) return;
    this.chosen = now;
    const { wide } = this;
    wide.copy(camera, false);
    wide.fov += WIDER;
    wide.updateProjectionMatrix();
    wide.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(wide.projectionMatrix.clone().multiply(wide.matrixWorldInverse), wide.coordinateSystem, wide.reversedDepth);
    this.choose(p, this.frustum);
  }

  /** Share the trees in view out among the levels of detail. */
  choose({ x, z }, frustum) {
    const { source, levels, box } = this;
    const arrays = levels.map((l) => l.data.array);
    const used = levels.map(() => 0);
    const spots = [];
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      box.min.set(b.x - 10, b.low - 6, b.z - 10);
      box.max.set(b.x + BLOCK + 10, b.high + 4, b.z + BLOCK + 10);
      if (!frustum.intersectsBox(box)) continue;
      const dx = Math.max(b.x - x, 0, x - b.x - BLOCK);
      const dz = Math.max(b.z - z, 0, z - b.z - BLOCK);
      spots.push([Math.hypot(dx, dz), b, i]);
    }
    spots.sort((a, b) => a[0] - b[0]);
    const last = levels.length - 1;
    for (const [closest, b, index] of spots) {
      const thin = THIN.findLastIndex((t) => closest > t.from);
      if (thin >= 0) {
        const [start, end] = this.thin[thin].spans[index];
        levels[last].data.array.set(this.thin[thin].source.subarray(start * STRIDE, end * STRIDE), used[last] * STRIDE);
        used[last] += end - start;
        continue;
      }
      const furthest = closest + BLOCK * 1.5;
      const nearLevel = levels.findIndex((l) => closest < l.until * 1.15);
      const farLevel = levels.findIndex((l) => furthest < l.until * 0.85);
      const count = b.end - b.start;
      if (nearLevel === farLevel && used[nearLevel] + count <= levels[nearLevel].data.count) {
        levels[nearLevel].data.array.set(source.subarray(b.start * STRIDE, b.end * STRIDE), used[nearLevel] * STRIDE);
        used[nearLevel] += count;
        continue;
      }
      for (let i = b.start; i < b.end; i++) {
        const k = i * STRIDE;
        // Each tree changes over at its own distance, so no line sweeps through the forest.
        const away = Math.hypot(source[k] - x, source[k + 2] - z) * (0.87 + source[k + 5] * 0.26);
        let level = 0;
        while (away >= levels[level].until) level++;
        while (level < last && used[level] >= levels[level].data.count) level++; // a full level spills into the next
        const to = arrays[level];
        const at = used[level]++ * STRIDE;
        for (let m = 0; m < STRIDE; m++) to[at + m] = source[k + m];
      }
    }
    levels.forEach((l, i) => {
      l.geometry.instanceCount = used[i];
      l.data.updateRanges.length = 0;
      l.data.addUpdateRange(0, used[i] * STRIDE);
      l.data.needsUpdate = true;
    });
    this.drawn = used;
  }
}
