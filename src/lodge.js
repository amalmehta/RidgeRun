// The buildings close to the run, drawn as timber lodges. Outlines and directions are mapped; the pitched
// roofs, windows, doors, chimneys and colours are invented.
import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, attribute, cameraPosition, clamp, dFdx, dFdy, dot, float, floor, fract, max, min, mix, normalize, positionGeometry, reflect, select,
  sin, smoothstep, varying, vec2, vec3,
} from 'three/tsl';
import { lowestUnder } from './town.js';

const NEARBY = 300; // metres outside the lidar area within which a building is still drawn as a lodge
const PITCH = 0.62; // rise of the roof per metre across
const EAVES = 0.7; // metres the roof reaches past the walls
const SNOW_DEPTH = 0.4; // metres on the roof
const DEEPER = 0.3; // metres added while it snows
const [WALL, WOOD, WHITE, STONE] = [0, 1, 2, 3];
const TIMBER = [[0.17, 0.095, 0.05], [0.25, 0.15, 0.085], [0.13, 0.1, 0.075], [0.2, 0.075, 0.045]];
const ROCK = [0.2, 0.19, 0.175];
const TRIM = [0.36, 0.31, 0.24];

/** Which buildings are lodges, with everything needed to build them and to cast their shadows. */
export function findLodges(b, near, heightAt) {
  const lodges = [];
  for (let i = 0; i < b.count; i++) {
    if (near.inset(b.x[i], b.z[i]) < -NEARBY) continue;
    const y = heightAt(b.x[i], b.z[i]);
    // The roof runs along the longer side.
    const across = b.wide[i] > b.long[i];
    const [long, wide] = across ? [b.wide[i], b.long[i]] : [b.long[i], b.wide[i]];
    const rise = Math.min((wide / 2) * PITCH, b.tall[i] * 0.45);
    lodges.push({
      number: i, x: b.x[i], y, z: b.z[i], angle: b.angle[i] + (across ? Math.PI / 2 : 0), long, wide,
      eave: b.tall[i] - rise, ridge: b.tall[i], deep: y - lowestUnder(b, i, heightAt) + 1, own: (i * 0.61803) % 1,
    });
  }
  return lodges;
}

/**
 * How high above the ground at its middle a lodge's shade reaches, at a spot (x, z) in its own axes. (tx, tz)
 * points level toward the sun; `climb` is the tangent of the sun's height. -Infinity is full sun.
 * Mirrored in the shader below.
 */
export function lodgeShade({ long, wide, eave, ridge }, x, z, tx, tz, climb) {
  const roof = (s) => ridge - ((ridge - eave) * Math.abs(z + tz * s)) / (wide / 2) - s * climb;
  const gate = (p, t, half) => [(-half - p) / t, (half - p) / t].sort((a, b) => a - b);
  const [a, b] = [gate(x, tx || 1e-6, long / 2), gate(z, tz || 1e-6, wide / 2)];
  const from = Math.max(a[0], b[0], 0);
  const to = Math.min(a[1], b[1]);
  if (from > to) return -Infinity;
  // Along the ray to the sun the roof is two straight lines, so its highest point is at an end or the ridge.
  return Math.max(roof(from), roof(to), roof(Math.min(to, Math.max(from, -z / (tz || 1e-6)))));
}

/** Corners, directions and surface notes for every lodge, in scene metres. */
export function shapeLodges(lodges) {
  const position = [];
  const normal = [];
  const surface = []; // what it is made of; metres along the wall; metres up; metres between windows
  const about = []; // storey height, eave height, half the wall if it has the door, and a number of its own
  for (const lodge of lodges) {
    const { long, wide, eave, ridge, deep, own } = lodge;
    const [c, s] = [Math.cos(lodge.angle), Math.sin(lodge.angle)];
    const storey = eave / Math.max(1, Math.round(eave / 3));
    /** A flat face with corners in order round it. `out` is any direction leaving the building. `rises` says which corners go up as snow settles. */
    const face = (corners, kind, out, wall, rises) => {
      const [p, q, r] = corners.map((v) => new THREE.Vector3(...v));
      const n = q.clone().sub(p).cross(r.clone().sub(p)).normalize();
      const list = n.dot(new THREE.Vector3(...out)) < 0 ? (n.negate(), [...corners].reverse()) : corners;
      for (let k = 2; k < list.length; k++)
        for (const [x, y, z] of [list[0], list[k - 1], list[k]]) {
          position.push(lodge.x + x * c - z * s, lodge.y + y, lodge.z + x * s + z * c);
          normal.push(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
          surface.push(kind, wall ? wall.along(x, z) : 0, y, wall?.gap ?? (rises?.(y, z) ? 1 : 0));
          about.push(storey, eave, wall?.door ?? 0, own);
        }
    };
    /** A bar along x whose end has these [z, y] corners. */
    const bar = (end, from, to, kind) => {
      // The first two corners are the lower ones; only snow's upper side rises.
      const top = end.slice(2);
      const rises = kind === WHITE ? (y, z) => top.some((p) => p[0] === z && p[1] === y) : null;
      const [mz, my] = [0, 1].map((k) => end.reduce((sum, p) => sum + p[k], 0) / end.length);
      end.forEach(([z, y], k) => {
        const [z2, y2] = end[(k + 1) % end.length];
        face([[from, y, z], [to, y, z], [to, y2, z2], [from, y2, z2]], kind, [0, (y + y2) / 2 - my, (z + z2) / 2 - mz], null, rises);
      });
      for (const [x, way] of [[from, -1], [to, 1]]) face(end.map(([z, y]) => [x, y, z]), kind, [way, 0, 0], null, rises);
    };
    const [l, w] = [long / 2, wide / 2];
    const windows = (size) => size / Math.max(1, Math.floor((size - 1) / 3));
    for (const way of [-1, 1]) {
      face([[-l, -deep, w * way], [l, -deep, w * way], [l, eave, w * way], [-l, eave, w * way]], WALL, [0, 0, way], { along: (x) => x + l, gap: windows(long) });
      face([[l * way, -deep, -w], [l * way, -deep, w], [l * way, eave, w], [l * way, ridge, 0], [l * way, eave, -w]], WALL, [way, 0, 0],
        { along: (_, z) => z + w, gap: windows(wide), door: way === 1 ? w : 0 });
      const fall = (ridge - eave) / w;
      const slope = (reach, low, high) => [[0, ridge + low], [reach * way, ridge - reach * fall + low], [reach * way, ridge - reach * fall + high], [0, ridge + high]];
      bar(slope(w + EAVES, 0, 0.18), -l - 0.5, l + 0.5, WOOD);
      bar(slope(w + EAVES - 0.08, 0.18, 0.18 + SNOW_DEPTH), -l - 0.42, l + 0.42, WHITE);
    }
    const [x, z] = [l * 0.55, w * 0.3];
    const square = (half, low, high) => [[z - half, low], [z + half, low], [z + half, high], [z - half, high]];
    bar(square(0.45, eave, ridge + 1.1), x - 0.45, x + 0.45, STONE);
    bar(square(0.52, ridge + 1.1, ridge + 1.35), x - 0.52, x + 0.52, WHITE);
  }
  return { position, normal, surface, about };
}

/** light: the scene's shared shading pieces, with the trees' shadow map. */
export function buildLodges(lodges, { toSun, sunlight, around, throughAir, lightAt, skyColour, groundHeight, shade, snow, curve, settled, night }) {
  const g = new THREE.BufferGeometry();
  for (const [name, list] of Object.entries(shapeLodges(lodges))) g.setAttribute(name, new THREE.Float32BufferAttribute(list, name === 'position' || name === 'normal' ? 3 : 4));
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const away = positionGeometry.xz.sub(cameraPosition.xz);
  const made = varying(attribute('surface', 'vec4'), 'vLodgeMade');
  const type = attribute('surface', 'vec4');
  const risen = select(abs(type.x.sub(WHITE)).lessThan(0.5), type.w.mul(settled).mul(DEEPER), float(0));
  m.positionNode = vec3(positionGeometry.x, positionGeometry.y.add(risen).sub(dot(away, away).mul(curve)), positionGeometry.z);
  const point = varying(m.positionNode, 'vLodge');
  const place = varying(positionGeometry, 'vLodgePlace');
  const facing = varying(attribute('normal', 'vec3'), 'vLodgeFacing');
  const about = varying(attribute('about', 'vec4'), 'vLodgeAbout');
  const flatLight = varying(lightAt(positionGeometry.xz, positionGeometry.y), 'vLodgeLight');
  m.colorNode = Fn(() => {
    const n = normalize(facing).toVar();
    const [kind, along, up, gap] = [made.x, made.y, made.z, made.w];
    const [storey, eave, door, own] = [about.x, about.y, about.z, about.w];
    const pixel = max(max(abs(dFdx(along)).add(abs(dFdy(along))), abs(dFdx(up)).add(abs(dFdy(up)))), 0.004).toVar();
    /** 1 inside a rectangle of these half sizes, softened by a pixel. */
    const within = (x, y, halfX, halfY) =>
      smoothstep(pixel, pixel.negate(), abs(x).sub(halfX)).mul(smoothstep(pixel, pixel.negate(), abs(y).sub(halfY)));
    const pick = (k) => (k === TIMBER.length - 1 ? vec3(...TIMBER[k]) : select(own.lessThan((k + 1) / TIMBER.length), vec3(...TIMBER[k]), pick(k + 1)));
    const colour = select(kind.greaterThan(2.5), vec3(...ROCK), select(kind.greaterThan(1.5), vec3(...snow), pick(0).mul(0.7))).toVar();
    const glass = float(0).toVar();
    const lamplit = float(0).toVar(); // how brightly the room behind it is lit
    If(kind.lessThan(0.5), () => {
      const plank = up.div(0.24);
      const groove = smoothstep(0.12, 0.02, abs(fract(plank).sub(0.5)).oneMinus().sub(0.5)).mul(smoothstep(0.16, 0.05, pixel));
      const shade = fract(sin(floor(plank).mul(12.99).add(own.mul(91))).mul(4375.85)).sub(0.5).mul(0.3).mul(smoothstep(0.24, 0.08, pixel));
      const stones = fract(sin(floor(vec2(along.div(0.7).add(floor(up.div(0.4)).mul(0.5)), up.div(0.4))).dot(vec2(12.99, 78.23))).mul(4375.85)).sub(0.5).mul(0.5).mul(smoothstep(0.5, 0.15, pixel));
      colour.assign(mix(pick(0).mul(shade.add(1)).mul(groove.mul(0.55).oneMinus()), vec3(...ROCK).mul(stones.add(1)), smoothstep(0.5, 0.45, up)));
      const across = fract(along.div(gap)).sub(0.5).mul(gap).toVar();
      const level = up.sub(floor(up.div(storey)).mul(storey)).sub(storey.mul(0.56)).toVar();
      const rows = select(up.greaterThan(0).and(up.lessThan(eave)), float(1), float(0)).toVar();
      const fromDoor = along.sub(door);
      const entry = select(door.greaterThan(0).and(up.lessThan(max(storey, 2.6))), float(1), float(0)).toVar();
      rows.mulAssign(select(entry.greaterThan(0).and(abs(floor(along.div(gap)).add(0.5).mul(gap).sub(door)).lessThan(2)), float(0), float(1)));
      colour.assign(mix(colour, vec3(...TRIM), within(across, level, float(0.78), float(0.78)).mul(rows)));
      const bars = within(across, level, float(0.035), float(0.7)).max(within(across, level, float(0.7), float(0.03)));
      glass.assign(within(across, level, float(0.66), float(0.66)).mul(rows).mul(bars.mul(smoothstep(0.1, 0.03, pixel)).oneMinus()));
      const room = vec2(floor(along.div(gap)), floor(up.div(storey))).add(own.mul(77)).toVar();
      lamplit.assign(fract(sin(dot(room, vec2(12.99, 78.23))).mul(4375.85)).sub(0.25).mul(1.6).clamp(0, 1).mul(smoothstep(-0.9, 0.6, level).mul(0.45).add(0.55)));
      colour.assign(mix(colour, vec3(...TRIM), within(fromDoor, up.sub(1.15), float(1.05), float(1.15)).mul(entry)));
      colour.assign(mix(colour, pick(0).mul(0.45), within(fromDoor, up.sub(1.1), float(0.9), float(1.05)).mul(entry)));
    });
    // Close under the eaves, less of the sky shows.
    const tucked = select(kind.lessThan(0.5), smoothstep(-0.3, 1.8, eave.sub(up)).mul(0.45).add(0.55), float(1));
    // The shade map has one height per spot, so a wall reads the snow just in front of it, not its own roof.
    const spot = place.xz.add(n.xz.mul(select(kind.lessThan(0.5), float(0.8), float(0)))).toVar();
    const uv = shade.shadeUv(spot);
    const reach = shade.shadeHeight(uv).toVar();
    const sun = smoothstep(0.35, 1.3, reach.sub(place.y.sub(groundHeight(spot)))).mul(0.94).oneMinus();
    const lit = colour.mul(sunlight.mul(max(dot(n, toSun), 0)).mul(flatLight.x).mul(sun)
      .add(max(around(n), 0).mul(flatLight.y).mul(tucked)).add(night.lampsOn(place, n, 1))).div(Math.PI).toVar();
    If(glass.greaterThan(0), () => {
      const ray = normalize(point.sub(cameraPosition));
      const back = reflect(ray, n);
      const mirrored = skyColour(back, clamp(back.y, 0.03, 1).asin()).mul(0.32);
      lit.assign(mix(lit, mirrored.add(0.004).add(vec3(1.5, 0.92, 0.42).mul(lamplit).mul(night.lamp)), glass));
    });
    return throughAir(lit, point);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

/** Draws each lodge's shadow into the trees' shadow map. light: that map's own pieces. */
export function shadeLodges(lodges, { shadeUv, groundHeight, level, climb, pack, stored, material }) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  g.instanceCount = lodges.length;
  const list = (name, size, of) => g.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(lodges.flatMap(of)), size));
  list('stands', 4, (o) => [o.x, o.y, o.z, o.angle]);
  list('build', 4, (o) => [o.long, o.wide, o.eave, o.ridge]);
  const stands = attribute('stands', 'vec4');
  const build = attribute('build', 'vec4');
  const half = build.xy.length().mul(0.5);
  const long = half.add(min(build.w.mul(3).div(climb), 220)); // longer than on the flat, for ground that falls away
  const xz = stands.xz.add(vec2(level.y, level.x.negate()).mul(positionGeometry.x.mul(half)))
    .sub(level.mul(mix(half.negate(), long, positionGeometry.y)));
  const uv = shadeUv(xz);
  material.vertexNode = pack(uv);
  const spot = varying(xz, 'vLodgeSpot');
  const at = varying(stands, 'vLodgeStands');
  const size = varying(build, 'vLodgeBuild');
  material.fragmentNode = Fn(() => {
    // lodgeShade() above.
    const [c, s] = [at.w.cos(), at.w.sin()];
    const turned = (v) => vec2(v.x.mul(c).add(v.y.mul(s)), v.y.mul(c).sub(v.x.mul(s)));
    const p = turned(spot.sub(at.xz)).toVar();
    const raw = turned(level).toVar();
    const t = vec2(select(abs(raw.x).lessThan(1e-4), float(1e-4), raw.x), select(abs(raw.y).lessThan(1e-4), float(1e-4), raw.y)).toVar();
    const box = size.xy.mul(0.5);
    const [a, b] = [box.negate().sub(p).div(t), box.sub(p).div(t)];
    const [first, second] = [min(a, b), max(a, b)];
    const from = max(max(first.x, first.y), 0).toVar();
    const to = min(second.x, second.y).toVar();
    const roof = (d) => size.w.sub(size.w.sub(size.z).mul(abs(p.y.add(t.y.mul(d)))).div(box.y)).sub(d.mul(climb));
    const top = max(max(roof(from), roof(to)), roof(clamp(p.y.negate().div(t.y), from, max(from, to))));
    return stored(select(from.greaterThan(to), float(0), max(top.add(at.y).sub(groundHeight(spot)), 0)));
  })();
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}
