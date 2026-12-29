// South Lake Tahoe and Stateline, seen from the mountain: a plain box for every mapped building, and the
// main roads and streets as a picture laid on the ground (tools/build_town.py).
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, dot, fract, max, mix, normalLocal, positionGeometry, select, smoothstep, varying, vec3,
} from 'three/tsl';
import { gunzip } from './terrain-data.js';

const STEP = 0.5; // metres; as in tools/build_town.py
const SUNK = 2; // metres each box goes below the lowest ground under it, as far-off ground is drawn coarsely
const ROAD_CELL = 8; // metres per dot of the road picture
const TOWER = 15; // metres; taller buildings get hotel colours and rows of windows
const HOUSES = [[0.16, 0.11, 0.075], [0.24, 0.2, 0.15], [0.12, 0.13, 0.12], [0.33, 0.3, 0.26]]; // invented wall colours
const HOTEL = [0.42, 0.38, 0.33];

export function unpackTown(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [left, top] = [view.getInt32(0, true), view.getInt32(4, true)];
  const [n, roadCount, points] = [8, 12, 16].map((k) => view.getUint32(k, true));
  if (bytes.length !== 20 + n * 8 + points * 4 + roadCount * 3) throw new Error('Town file is the wrong size');
  let at = 20;
  const wide = (count, start, step) => {
    const out = Float32Array.from({ length: count }, (_, i) => start + view.getUint16(at + i * 2, true) * step);
    at += count * 2;
    return out;
  };
  const small = (count, step) => Float32Array.from(bytes.subarray(at, (at += count)), (v) => v * step);
  const x = wide(n, left, STEP);
  const z = wide(n, top, STEP);
  const px = wide(points, left, STEP);
  const pz = wide(points, top, STEP);
  const lengths = wide(roadCount, 0, 1);
  const buildings = { count: n, x, z, long: small(n, 1), wide: small(n, 1), angle: small(n, Math.PI / 255), tall: small(n, 0.5) };
  const widths = small(roadCount, 1);
  let from = 0;
  const roads = Array.from(lengths, (count, r) => {
    const line = Array.from({ length: count }, (_, i) => [px[from + i], pz[from + i]]);
    from += count;
    return { width: widths[r], line };
  });
  return { left, top, buildings, roads };
}

export async function loadTown(url) {
  return unpackTown(await gunzip(url));
}

/** The roads as a grey picture, white where the ground is road. */
export function drawRoads({ left, top, roads }) {
  let [right, bottom] = [left, top];
  for (const { line } of roads)
    for (const [x, z] of line) [right, bottom] = [Math.max(right, x), Math.max(bottom, z)];
  const width = Math.ceil((right - left) / ROAD_CELL) + 4;
  const height = Math.ceil((bottom - top) / ROAD_CELL) + 4;
  const origin = [left - 2 * ROAD_CELL, top - 2 * ROAD_CELL];
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.strokeStyle = '#fff';
  pen.lineJoin = pen.lineCap = 'round';
  for (const { width: w, line } of roads) {
    pen.lineWidth = w / ROAD_CELL;
    pen.beginPath();
    for (const [x, z] of line) pen.lineTo((x - origin[0]) / ROAD_CELL, (z - origin[1]) / ROAD_CELL);
    pen.stroke();
  }
  const rgba = pen.getImageData(0, 0, width, height).data;
  return { picture: Uint8Array.from({ length: width * height }, (_, i) => rgba[i * 4 + 3]), width, height, origin, size: [width * ROAD_CELL, height * ROAD_CELL] };
}

/** The lowest ground at the middle, corners and sides of building i. */
export function lowestUnder(b, i, heightAt) {
  const [c, s] = [Math.cos(b.angle[i]), Math.sin(b.angle[i])];
  let low = Infinity;
  for (const u of [-0.5, 0, 0.5])
    for (const v of [-0.5, 0, 0.5]) {
      const [p, q] = [u * b.long[i], v * b.wide[i]];
      low = Math.min(low, heightAt(b.x[i] + p * c - q * s, b.z[i] + p * s + q * c));
    }
  return low;
}

/** Every building but the lodges, in one draw. light: the scene's shared shading pieces. */
export function buildTown({ buildings: b }, lodges, heightAt, { toSun, sunlight, around, throughAir, lightAt, snow, curve }) {
  const g = new THREE.InstancedBufferGeometry();
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  for (const name of ['position', 'normal']) g.setAttribute(name, box.getAttribute(name));
  g.setIndex(box.index);
  const drawn = new Set(lodges.map((l) => l.number));
  const others = Array.from({ length: b.count }, (_, i) => i).filter((i) => !drawn.has(i));
  g.instanceCount = others.length;
  const place = new Float32Array(others.length * 4);
  const size = new Float32Array(others.length * 4);
  const depth = new Float32Array(others.length);
  others.forEach((i, k) => {
    const ground = heightAt(b.x[i], b.z[i]);
    place.set([b.x[i], ground, b.z[i], b.angle[i]], k * 4);
    depth[k] = ground - lowestUnder(b, i, heightAt) + SUNK;
    size.set([b.long[i], b.tall[i], b.wide[i], (i * 0.61803) % 1], k * 4);
  });
  g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
  g.setAttribute('size', new THREE.InstancedBufferAttribute(size, 4));
  g.setAttribute('depth', new THREE.InstancedBufferAttribute(depth, 1));
  const deep = attribute('depth', 'float');
  const at = attribute('place', 'vec4');
  const by = attribute('size', 'vec4');
  const [s, c] = [at.w.sin(), at.w.cos()];
  const turned = (v) => vec3(v.x.mul(c).sub(v.z.mul(s)), v.y, v.x.mul(s).add(v.z.mul(c)));
  const m = new THREE.MeshBasicNodeMaterial();
  m.positionNode = Fn(() => {
    const up = positionGeometry.y.mul(by.y.add(deep)).sub(deep);
    const p = turned(vec3(positionGeometry.x.mul(by.x), up, positionGeometry.z.mul(by.z))).add(at.xyz).toVar();
    const away = p.xz.sub(cameraPosition.xz);
    p.y.subAssign(dot(away, away).mul(curve));
    return p;
  })();
  const point = varying(m.positionNode, 'vTown');
  const facing = varying(turned(normalLocal), 'vTownFacing');
  const flatLight = varying(lightAt(at.xz), 'vTownLight');
  const tall = varying(by.y, 'vTownTall');
  const own = varying(by.w, 'vTownOwn');
  const above = varying(positionGeometry.y.mul(by.y.add(deep)).sub(deep), 'vTownAbove');
  m.colorNode = Fn(() => {
    const roof = smoothstep(0.5, 0.9, facing.y);
    const pick = (k) => select(own.lessThan((k + 1) / HOUSES.length), vec3(...HOUSES[k]), k < HOUSES.length - 1 ? pick(k + 1) : vec3(...HOUSES[k]));
    const floors = smoothstep(0.35, 0.5, fract(above.div(3.3))).mul(0.45).oneMinus();
    const walls = select(tall.greaterThan(TOWER), vec3(...HOTEL).mul(floors), pick(0));
    const colour = mix(walls, vec3(...snow).mul(0.92), roof);
    const lit = colour.mul(sunlight.mul(max(dot(facing, toSun), 0)).mul(flatLight.x).add(max(around(facing), 0).mul(flatLight.y))).div(Math.PI);
    return throughAir(lit, point);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}
