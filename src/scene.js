// The 3D scene: snow-covered ground, lake, sky and haze, lit by one sun and the light of the sky.
import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, acos, attribute, cameraPosition, clamp, dFdx, dFdy, dot, exp, float, floor, fract, int, ivec2, max, min, mix,
  normalize, positionGeometry, positionWorldDirection, pow, sin, smoothstep, sqrt, texture, textureLoad, uniform,
  uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { BELT, BELT_FADE, COVER_STEP } from './cover.js';
import { GRID, MORPH_START, Quadtree } from './lod.js';
import { EXTINCTION, HAZE_HEIGHT, RAYLEIGH_HEIGHT, SKY_HEIGHT, SKY_WIDTH, softLight } from './sky.js';
import { FEATHER } from './terrain-data.js';
import { Trees } from './trees.js';

const SNOW = [0.92, 0.93, 0.95]; // approximate share of red, green and blue light clean snow reflects
const FOREST = [0.075, 0.095, 0.078]; // approximate: dark needles with some snow, averaged
const DEEP_WATER = [0.004, 0.03, 0.075]; // approximate: deep, very clear water seen from above
const EXPOSURE = 4.9; // set by eye so sunlit snow is bright but keeps its shape
const EARTH_CURVE = 1 / (2 * 6371000 * 1.15); // drop per square metre of distance, with refraction
const MAX_SQUARES = 1500;
export const FIELD_OF_VIEW = 52;

function heightTexture(tier) {
  const t = new THREE.DataTexture(tier.heights, tier.width, tier.height, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Slope in x and z for every cell. Slopes average correctly in smaller copies; normals would not. */
function slopeTexture(tier) {
  const { width: w, height: h, heights, cell } = tier;
  const half = THREE.DataUtils.toHalfFloat;
  const data = new Uint16Array(w * h * 2);
  for (let j = 0, k = 0; j < h; j++) {
    const up = j ? w : 0;
    const down = j < h - 1 ? w : 0;
    for (let i = 0; i < w; i++, k++) {
      const left = i ? 1 : 0;
      const right = i < w - 1 ? 1 : 0;
      data[k * 2] = half((heights[k + right] - heights[k - left]) / ((left + right) * cell));
      data[k * 2 + 1] = half((heights[k + down] - heights[k - up]) / (((up + down) / w) * cell));
    }
  }
  return filtered(new THREE.DataTexture(data, w, h, THREE.RGFormat, THREE.HalfFloatType));
}

function filtered(t) {
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Invented: a repeating patch of tiny bumps for the snow surface, stored as slopes. */
function grainTexture() {
  const n = 256;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const height = new Float32Array(n * n);
  for (let cells = 8, strength = 1; cells <= 128; cells *= 2, strength *= 0.55) {
    const lattice = Float32Array.from({ length: cells * cells }, random);
    const at = (i, j) => lattice[(j % cells) * cells + (i % cells)];
    const ease = (t) => t * t * (3 - 2 * t);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const u = (i * cells) / n;
        const v = (j * cells) / n;
        const a = Math.floor(u);
        const b = Math.floor(v);
        const x = ease(u - a);
        const y = ease(v - b);
        height[j * n + i] +=
          strength * ((at(a, b) * (1 - x) + at(a + 1, b) * x) * (1 - y) + (at(a, b + 1) * (1 - x) + at(a + 1, b + 1) * x) * y);
      }
  }
  const data = new Uint16Array(n * n * 2);
  let square = 0;
  const slopes = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      slopes[k * 2] = height[j * n + ((i + 1) % n)] - height[j * n + ((i + n - 1) % n)];
      slopes[k * 2 + 1] = height[((j + 1) % n) * n + i] - height[((j + n - 1) % n) * n + i];
      square += slopes[k * 2] ** 2 + slopes[k * 2 + 1] ** 2;
    }
  const scale = 1 / Math.sqrt(square / (n * n)); // typical steepness 1, so strengths below are real slopes
  slopes.forEach((s, k) => (data[k] = THREE.DataUtils.toHalfFloat(s * scale)));
  const t = filtered(new THREE.DataTexture(data, n, n, THREE.RGFormat, THREE.HalfFloatType));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class RidgeScene {
  constructor(canvas, terrain, sky, forest) {
    this.canvas = canvas;
    this.terrain = terrain;
    this.sky = sky;
    this.trees = new Trees(forest);
    this.camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.25, 90000);
    this.camera.rotation.order = 'YXZ';
    this.grain = uniform(1);
    this.pixelRatio = 1;
  }

  async start() {
    const older = new URLSearchParams(location.search).has('webgl'); // ?webgl tries the fallback on purpose
    const adapter = older ? null : await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
    this.renderer = new THREE.WebGPURenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      forceWebGL: !adapter,
      reversedDepthBuffer: Boolean(adapter), // keeps a 90 km view free of flicker
      logarithmicDepthBuffer: !adapter,
    });
    await this.renderer.init();
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    this.renderer.setClearColor(0xbfd3e6);
    this.build();
    this.resize();
    await this.renderer.compileAsync(this.scene, this.camera);
  }

  get backend() {
    return this.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  }

  build() {
    const { meta, tiers } = this.terrain;
    this.scene = new THREE.Scene();

    const { altitude, azimuth } = meta.sun;
    const { sky } = this;
    const soft = softLight(sky, altitude, azimuth, SNOW);
    const halves = Uint16Array.from(sky.pixels, (v) => THREE.DataUtils.toHalfFloat(v));
    const skyTexture = new THREE.DataTexture(halves, SKY_WIDTH, SKY_HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
    skyTexture.minFilter = skyTexture.magFilter = THREE.LinearFilter;
    skyTexture.needsUpdate = true;

    const flatSun = vec2(Math.sin(azimuth), -Math.cos(azimuth));
    const toSun = vec3(Math.sin(azimuth) * Math.cos(altitude), Math.sin(altitude), -Math.cos(azimuth) * Math.cos(altitude));
    const sunlight = vec3(...sky.sun);

    const skyColour = Fn(([direction, elevation]) => {
      const level = normalize(direction.xz.add(vec2(1e-6, 0)));
      const across = acos(clamp(dot(level, flatSun), -1, 1)).div(Math.PI);
      const up = sqrt(max(elevation, 0).div(Math.PI / 2));
      const size = vec2(SKY_WIDTH, SKY_HEIGHT);
      return texture(skyTexture, vec2(across, up).mul(size.sub(1)).add(0.5).div(size)).level(0).rgb;
    });

    /** Air between the eye and a far point: dims it, and adds the horizon's own light. */
    const throughAir = Fn(([colour, point]) => {
      const ray = point.sub(cameraPosition);
      const distance = ray.length();
      const middle = max(point.y.add(cameraPosition.y).mul(0.5), 0);
      const amount = vec3(...EXTINCTION.rayleigh)
        .mul(exp(middle.div(-RAYLEIGH_HEIGHT)))
        .add(exp(middle.div(-HAZE_HEIGHT)).mul(EXTINCTION.haze));
      const survives = exp(amount.mul(distance).negate());
      return colour.mul(survives).add(skyColour(ray, float(0.03)).mul(survives.oneMinus()));
    });

    this.scene.backgroundNode = Fn(() => {
      const d = normalize(positionWorldDirection);
      const disc = smoothstep(Math.cos(0.0056), Math.cos(0.0044), dot(d, toSun));
      return vec4(skyColour(d, d.y.clamp(-1, 1).asin()).add(sunlight.mul(disc).mul(60)), 1);
    })();

    // Which tier covers a point, and how strongly: fine data fades into coarse over its last metres.
    const info = tiers.map((t) => ({
      origin: vec2(t.x, t.z),
      size: vec2(t.width, t.height),
      cell: t.cell,
      heights: heightTexture(t),
      slopes: slopeTexture(t),
      light: filtered(new THREE.DataTexture(t.light, t.lightWidth, t.lightHeight, THREE.RGFormat, THREE.UnsignedByteType)),
      lightSize: vec2(t.lightWidth, t.lightHeight),
      lightCell: t.lightCell,
      end: vec2(t.maxX, t.maxZ),
    }));
    const cover = (tier, xz, feather) => {
      const inset = min(xz.sub(tier.origin), tier.end.sub(xz));
      return smoothstep(0, feather, min(inset.x, inset.y));
    };
    /** Reads only the tiers that show at this point. `read(tier, out)` fills the variable `out`. */
    const blendTiers = (xz, start, read) => {
      const [near, mid, far] = info;
      const out = start.toVar();
      const layer = start.toVar();
      const wNear = cover(near, xz, FEATHER.near).toVar();
      const wMid = cover(mid, xz, FEATHER.mid).toVar();
      If(wNear.lessThan(1), () => {
        If(wMid.lessThan(1), () => read(far, out));
        If(wMid.greaterThan(0), () => {
          read(mid, layer);
          out.assign(mix(out, layer, wMid));
        });
      });
      If(wNear.greaterThan(0), () => {
        read(near, layer);
        out.assign(mix(out, layer, wNear));
      });
      return out;
    };

    const heightIn = (tier, xz) => {
      const p = clamp(xz.sub(tier.origin).div(tier.cell), vec2(0), tier.size.sub(1.001));
      const i = floor(p);
      const f = fract(p);
      const at = (x, y) => textureLoad(tier.heights, ivec2(int(i.x.add(x)), int(i.y.add(y)))).r;
      return mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y);
    };
    const groundHeight = Fn(([xz]) => blendTiers(xz, float(0), (tier, out) => out.assign(heightIn(tier, xz))));

    // ---- Ground ----
    const square = attribute('square', 'vec4'); // x, z, size, reach
    const cell = square.z.div(GRID);
    const morph = (at, reach) =>
      clamp(at.sub(cameraPosition.xz).length().sub(reach.mul(MORPH_START)).div(reach.mul(1 - MORPH_START)), 0, 1);
    const groundPoint = Fn(() => {
      // The two slides explained in lod.js.
      const k = positionGeometry.xz.toVar();
      const place = (g) => square.xy.add(g.mul(cell));
      const before = place(k).toVar();
      k.subAssign(k.mod(2).mul(morph(before, square.w)));
      If(before.sub(cameraPosition.xz).length().greaterThanEqual(square.w), () => {
        const coarse = floor(k.div(2).add(0.5)).toVar();
        k.assign(coarse.sub(coarse.mod(2).mul(morph(place(k), square.w.mul(2)))).mul(2));
      });
      const xz = place(k).toVar();
      const away = xz.sub(cameraPosition.xz);
      return vec3(xz.x, groundHeight(xz).sub(dot(away, away).mul(EARTH_CURVE)), xz.y);
    });

    const shapes = new THREE.InstancedBufferGeometry();
    const flat = new Float32Array((GRID + 1) ** 2 * 3);
    for (let j = 0, k = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++, k += 3) flat.set([i, 0, j], k);
    const index = [];
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const a = j * (GRID + 1) + i;
        const c = a + GRID + 1;
        // Alternate the diagonal so sliding vertices never fold a triangle over.
        if ((i + j) % 2) index.push(a, c, a + 1, a + 1, c, c + 1);
        else index.push(a, c, c + 1, a, c + 1, a + 1);
      }
    shapes.setAttribute('position', new THREE.BufferAttribute(flat, 3));
    shapes.setIndex(index);
    this.squares = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SQUARES * 4), 4);
    this.squares.setUsage(THREE.DynamicDrawUsage);
    shapes.setAttribute('square', this.squares);

    const snow = new THREE.MeshBasicNodeMaterial();
    snow.positionNode = groundPoint();
    const point = varying(snow.positionNode, 'vGround');
    const grainMap = grainTexture();
    const { steps } = this.trees.forest.cover;
    const coverMap = filtered(new THREE.DataTexture(steps, tiers[2].width, tiers[2].height, THREE.RedFormat, THREE.UnsignedByteType));
    const softColours = uniformArray(soft.coefficients.map((c) => new THREE.Vector3(...c)), 'vec3');
    /** Soft light from the sky and the snow around, on a surface facing `n`. */
    const around = (n) => {
      const [x, y, z] = [n.x, n.y, n.z];
      const c = (i) => softColours.element(i);
      return c(0).mul(0.282095)
        .add(c(1).mul(y.mul(0.488603))).add(c(2).mul(z.mul(0.488603))).add(c(3).mul(x.mul(0.488603)))
        .add(c(4).mul(x.mul(y).mul(1.092548))).add(c(5).mul(y.mul(z).mul(1.092548)))
        .add(c(6).mul(z.mul(z).mul(3).sub(1).mul(0.315392))).add(c(7).mul(x.mul(z).mul(1.092548)))
        .add(c(8).mul(x.mul(x).sub(y.mul(y)).mul(0.546274)));
    };

    snow.colorNode = Fn(() => {
      const xz = point.xz;
      const uvOf = (tier) => xz.sub(tier.origin).div(tier.cell).add(0.5).div(tier.size);
      const lightUv = (tier) => xz.sub(tier.origin).div(tier.lightCell).add(0.5).div(tier.lightSize);
      // How far one pixel reaches across the ground, worked out before branching as the hardware requires.
      const across = dFdx(xz).toVar();
      const down = dFdy(xz).toVar();
      const both = blendTiers(xz, vec4(0), (tier, out) => {
        const slopeStep = tier.size.mul(tier.cell);
        const lightStep = tier.lightSize.mul(tier.lightCell);
        out.assign(vec4(
          texture(tier.slopes, uvOf(tier)).grad(across.div(slopeStep), down.div(slopeStep)).rg,
          texture(tier.light, lightUv(tier)).grad(across.div(lightStep), down.div(lightStep)).rg,
        ));
      });
      const slope = both.xy.toVar();
      const light = both.zw.mul(this.trees.onSnow(xz)).toVar();
      const ray = point.sub(cameraPosition);
      const distance = ray.length().toVar();

      // Invented surface detail. The texture's smaller copies fade it out with distance.
      const turned = vec2(xz.x.mul(0.8).sub(xz.y.mul(0.6)), xz.x.mul(0.6).add(xz.y.mul(0.8)));
      const bumps = texture(grainMap, xz.div(1.9)).rg.mul(0.055).add(texture(grainMap, turned.div(13)).rg.mul(0.03));
      slope.addAssign(bumps.mul(this.grain));

      const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();
      const direct = sunlight.mul(max(dot(n, toSun), 0)).mul(light.x);
      // Hollows lose sky but gain light from the snow around them.
      const open = light.y.div(light.y.oneMinus().mul(0.93).oneMinus());
      const lit = vec3(...SNOW).mul(direct.add(max(around(n), 0).mul(open))).div(Math.PI).toVar();

      // Invented sparkle: a few crystals per square metre happen to mirror the sun at the eye.
      const place = xz.div(0.045);
      const crystal = floor(place);
      const dice = (a, b, m) => fract(sin(dot(crystal.mod(977), vec2(a, b))).mul(m));
      const facing = normalize(vec3(dice(12.99, 78.23, 4375.85).sub(0.5), 0.6, dice(39.35, 11.14, 2843.17).sub(0.5)));
      const mirror = normalize(toSun.sub(ray.div(distance)));
      const centre = vec2(dice(26.65, 36.12, 5331.7), dice(63.7, 10.87, 3911.3)).mul(0.7).add(0.15);
      // Never thinner than a pixel, or distant crystals would flicker.
      const radius = max(float(0.05), distance.mul(0.02));
      const speck = smoothstep(radius, radius.mul(0.3), fract(place).sub(centre).length()).mul(float(0.0025).div(radius.mul(radius)));
      const glint = pow(max(dot(facing, mirror), 0), 500).mul(speck).mul(smoothstep(14, 4, distance));
      lit.addAssign(sunlight.mul(min(glint, 1).mul(0.14)).mul(light.x).mul(this.grain));

      // ---- Forest beyond the single trees: seen from afar, crowns cover more of the ground the lower you look.
      const beyond = max(max(info[0].origin.sub(xz), xz.sub(info[0].end)), 0);
      const past = max(beyond.x, beyond.y).toVar();
      If(past.greaterThan(0), () => {
        const read = (map, uv, scale) => texture(map, uv).grad(across.div(scale), down.div(scale));
        const patchy = read(grainMap, xz.div(1500), 1500).r.mul(0.35).add(read(grainMap, turned.div(420), 420).g.mul(0.35)).toVar();
        const far = info[2];
        const percent = read(coverMap, uvOf(far), far.size.mul(far.cell)).r.mul(255 * COVER_STEP).mul(patchy.add(1).max(0.1)).toVar();
        const branches = min(percent.div(5), 1).mul(percent.mul(0.0095).add(0.15)).min(0.95).toVar();
        const single = smoothstep(BELT, BELT - BELT_FADE, past);
        // Among planted trees, the snow between them lies partly in their shade.
        lit.mulAssign(branches.mul(0.75).mul(smoothstep(0, 60, past)).oneMinus());
        const level = max(dot(n, ray.div(distance).negate()), 0.04).toVar();
        const slant = level.mul(level).oneMinus().max(0).sqrt().div(level).min(4);
        const hidden = pow(branches.oneMinus(), slant.mul(1.5).add(1)).oneMinus().mul(single.oneMinus());
        const crowns = vec3(...FOREST)
          .mul(sunlight.mul(light.x).mul(max(dot(n, toSun), 0).mul(0.5).add(0.2)).add(around(n).max(0).mul(open).mul(0.6)))
          .mul(patchy.mul(1.3).add(1).max(0.5)).div(Math.PI);
        lit.assign(mix(lit, crowns, hidden));
      });

      return throughAir(lit, point);
    })();

    this.ground = new THREE.Mesh(shapes, snow);
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);

    // ---- Trees ----
    const lightAt = (xz) => {
      const read = (tier) => texture(tier.light, xz.sub(tier.origin).div(tier.lightCell).add(0.5).div(tier.lightSize)).level(0).rg;
      return mix(read(info[1]), read(info[0]), cover(info[0], xz, FEATHER.near));
    };
    this.scene.add(this.trees.build({ toSun, sunlight, around, throughAir, lightAt, groundHeight, snow: SNOW, curve: EARTH_CURVE }));

    const far = tiers[2];
    const bounds = { minX: far.x, maxX: far.maxX, minZ: far.z, maxZ: far.maxZ };
    this.tree = new Quadtree(bounds, (x, z) => this.terrain.heightAt(x, z));

    // ---- Lake: a flat plane. The ground beneath is sunk, so the real shoreline cuts it. ----
    const { level, minX, maxX, minZ, maxZ } = meta.lake;
    const plane = new THREE.PlaneGeometry(maxX - minX + 400, maxZ - minZ + 400, 48, 72).rotateX(-Math.PI / 2);
    plane.translate((minX + maxX) / 2, level, (minZ + maxZ) / 2);
    const water = new THREE.MeshBasicNodeMaterial();
    const away = positionGeometry.xz.sub(cameraPosition.xz);
    water.positionNode = vec3(positionGeometry.x, positionGeometry.y.sub(dot(away, away).mul(EARTH_CURVE)), positionGeometry.z);
    const surface = varying(water.positionNode, 'vWater');
    water.colorNode = Fn(() => {
      const ray = normalize(surface.sub(cameraPosition));
      // Small waves tilt the surface, so from far off it mirrors sky well above the horizon.
      const facing = max(abs(ray.y), 0.12);
      const mirror = pow(facing.oneMinus(), 5).mul(0.98).add(0.02);
      const overhead = skyColour(ray, facing.asin().add(0.25));
      const body = vec3(...DEEP_WATER).mul(sunlight.mul(Math.sin(altitude)).add(vec3(...soft.flat)));
      return throughAir(mix(body, overhead, mirror), surface);
    })();
    this.lake = new THREE.Mesh(plane, water);
    this.lake.frustumCulled = false;
    this.scene.add(this.lake);

    this.frustum = new THREE.Frustum();
    this.box = new THREE.Box3();
    this.matrix = new THREE.Matrix4();
  }

  resize() {
    const width = this.canvas.clientWidth || innerWidth;
    const height = this.canvas.clientHeight || innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Draw close squares first, so the card can skip shading the snow they hide. */
  nearestFirst(count, { x, z }) {
    const list = this.squares.array;
    const rows = [];
    for (let i = 0; i < count; i++) {
      const row = list.slice(i * 4, i * 4 + 4);
      row.away = Math.hypot(row[0] + row[2] / 2 - x, row[1] + row[2] / 2 - z);
      rows.push(row);
    }
    rows.sort((a, b) => a.away - b.away).forEach((row, i) => list.set(row, i * 4));
  }

  /** pose: x, y, z, yaw (clockwise from north), pitch, roll in radians. */
  render(pose) {
    const { camera, frustum, box } = this;
    camera.position.set(pose.x, pose.y, pose.z);
    camera.rotation.set(pose.pitch, -pose.yaw, -pose.roll);
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth);
    const count = this.tree.select(pose.x, pose.z, this.squares.array, (x, z, size, lo, hi) => {
      const far = Math.hypot(x + size / 2 - pose.x, z + size / 2 - pose.z) + size;
      box.min.set(x, lo - far * far * EARTH_CURVE, z);
      box.max.set(x + size, hi, z + size);
      return frustum.intersectsBox(box);
    });
    this.count = count;
    this.nearestFirst(count, pose);
    this.trees.follow(camera);
    this.ground.geometry.instanceCount = count;
    this.squares.needsUpdate = true;
    this.renderer.render(this.scene, camera);
  }
}
