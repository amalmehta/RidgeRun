// Small solid things made on the fly: boxes and round bars joined into one shape, and the paint they share.
import * as THREE from 'three/webgpu';
import { wrapped } from './cloth.js';
import { Fn, attribute, cameraPosition, dot, float, max, mix, normalLocal, normalize, positionGeometry, select, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';

/** Collects faces with a colour each. Curved sides get smooth normals. */
export class Shape {
  position = [];
  normal = [];
  paint = []; // red, green, blue; and a number for the shader, such as "colour me by owner"

  corner(p, n, [r, g, b, tag = 0]) {
    this.position.push(...p);
    this.normal.push(...n);
    this.paint.push(r, g, b, tag);
  }

  /** A box from its middle, its size, and optionally three axes to turn it by. */
  box(middle, size, colour, turn = new THREE.Matrix4()) {
    const g = new THREE.BoxGeometry(...size).toNonIndexed().applyMatrix4(turn).translate(...middle);
    return this.add(g, colour);
  }

  /** A round bar between two points, with a radius at each end. */
  bar(from, to, radius, colour, sides = 6, end = radius) {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    const g = new THREE.CylinderGeometry(end, radius, a.distanceTo(b), sides).toNonIndexed();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    return this.add(g.translate(...a.add(b).multiplyScalar(0.5)), colour);
  }

  ball(middle, radius, colour, squash = [1, 1, 1], sides = 8) {
    return this.add(new THREE.SphereGeometry(radius, sides, Math.ceil(sides * 0.7)).toNonIndexed().scale(...squash).translate(...middle), colour);
  }

  /** One piece of clothing round some limbs, as for wrapped(). colour: one, or worked out from where a corner is. */
  cloth(limbs, colour, how) {
    const { position: p, normal: n } = wrapped(limbs, how);
    const known = new Map(); // corners are shared by several faces
    const paint = (i) => {
      const key = p[i] + p[i + 1] * 7.1 + p[i + 2] * 53.3;
      if (!known.has(key)) known.set(key, colour(p[i], p[i + 1], p[i + 2]));
      return known.get(key);
    };
    for (let i = 0; i < p.length; i += 3) this.corner(p.slice(i, i + 3), n.slice(i, i + 3), typeof colour === 'function' ? paint(i) : colour);
    return this;
  }

  /** colour: one, or worked out from where a corner is. */
  add(g, colour) {
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let i = 0; i < p.count; i++) this.corner([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], typeof colour === 'function' ? colour(p.getX(i), p.getY(i), p.getZ(i)) : colour);
    return this;
  }

  geometry(Kind = THREE.InstancedBufferGeometry) {
    const g = new Kind();
    const { kept, index } = (this.packed ??= this.pack());
    for (const [name, size] of [['position', 3], ['normal', 3], ['paint', 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(kept[name], size));
    g.setIndex(index);
    return g;
  }

  pack() {
    // Corners that are the same in every way are kept, and worked out, once.
    const [seen, index, kept] = [new Map(), [], { position: [], normal: [], paint: [] }];
    for (let i = 0; i < this.position.length / 3; i++) {
      const [p, n, c] = [this.position.slice(i * 3, i * 3 + 3), this.normal.slice(i * 3, i * 3 + 3), this.paint.slice(i * 4, i * 4 + 4)];
      let key = 0;
      for (const list of [p, n, c]) for (const v of list) key = (key * 31.7 + v * 1000) % 1e9;
      if (!seen.has(key)) {
        seen.set(key, seen.size);
        kept.position.push(...p);
        kept.normal.push(...n);
        kept.paint.push(...c);
      }
      index.push(seen.get(key));
    }
    return { kept, index };
  }
}

/**
 * A material lit like the rest of the scene, with the trees' shadows on it. place: where each corner is in scene
 * metres; facing: which way it looks; colour: worked out per pixel. clear: for things that cast into the shadow map
 * themselves, how many metres in front of a wall to read it, so the wall isn't in its own shade. settles: how
 * white falling snow can turn its upper sides, 0 to 1. crease, optional: how far a fold tips the surface up or down, per pixel. glow, optional: light it gives off itself. light: the scene's shared shading pieces.
 */
export function painted(name, { place, facing, colour, clear = 0, settles = 1, crease = null, glow = null }, { toSun, sunlight, around, throughAir, lightAt, groundHeight, shade, curve, snow, settled, night }) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const away = place.xz.sub(cameraPosition.xz);
  m.positionNode = vec3(place.x, place.y.sub(dot(away, away).mul(curve)), place.z);
  const point = varying(m.positionNode, `v${name}`);
  const front = place.xz.add(facing.xz.mul(clear));
  const spot = varying(front, `v${name}Place`);
  const way = varying(facing, `v${name}Facing`);
  const flatLight = varying(lightAt(place.xz, place.y), `v${name}Light`);
  const above = varying(place.y.sub(groundHeight(front)), `v${name}Above`);
  const lamps = varying(night.lampsOn(place, normalize(facing)), `v${name}Lamps`);
  m.colorNode = Fn(() => {
    const n = crease ? normalize(normalize(way).add(vec3(0, crease.mul(smoothstep(16, 5, point.sub(cameraPosition).length())), 0))) : normalize(way);
    const reach = shade.shadeHeight(shade.shadeUv(spot));
    const sun = smoothstep(0.4, 1.6, reach.sub(above)).mul(0.94).oneMinus();
    const covered = settles ? mix(colour, vec3(...snow), smoothstep(0.45, 0.85, n.y).mul(settled).mul(settles)) : colour;
    const lit = covered.mul(sunlight.mul(max(dot(n, toSun), 0)).mul(flatLight.x).mul(sun).add(max(around(n), float(0)).mul(flatLight.y)).add(lamps)).div(Math.PI);
    return throughAir(glow ? lit.add(glow) : lit, point);
  })();
  return m;
}

/**
 * Something each thing has of its own though it shares its material with others: read from its mesh's userData.
 * Every material that differs in any other way is a program of its own, which the graphics card takes seconds to make on a first visit.
 */
export const ofThing = (key, otherwise) => uniform(otherwise).onObjectUpdate(({ object }) => object.userData[key] ?? otherwise);

/** One of something for each scene, made when first asked for. */
export function onePerScene(make) {
  const made = new WeakMap();
  return (light) => {
    if (!made.has(light)) made.set(light, make(light));
    return made.get(light);
  };
}

/**
 * The material of everything solid that keeps its shape. In a mesh's userData, all optional: pose, a matrix that stands it in
 * the scene; clear and settles, as for painted(); lamps, how bright corners painted with tag 1 and with tag 2 shine at night.
 */
const solid = onePerScene((light) => {
  const [pose, lamps] = [ofThing('pose', new THREE.Matrix4()), ofThing('lamps', new THREE.Vector2())];
  const paint = varying(attribute('paint', 'vec4'), 'vSolidPaint');
  const shines = select(paint.w.lessThan(0.5), float(0), select(paint.w.lessThan(1.5), lamps.x, lamps.y));
  return painted('Solid', {
    place: pose.mul(vec4(positionGeometry, 1)).xyz, facing: pose.mul(vec4(normalLocal, 0)).xyz, colour: paint.rgb,
    clear: ofThing('clear', 0), settles: ofThing('settles', 1), glow: paint.rgb.mul(shines).mul(light.night.bulbs),
  }, light);
});

/** Something solid, ready for the scene. own: what goes in its userData, as for solid(). */
export function solidThing(shape, own, light) {
  const mesh = new THREE.Mesh(shape.geometry(THREE.BufferGeometry), solid(light));
  Object.assign(mesh.userData, own);
  mesh.frustumCulled = false;
  return mesh;
}

/** A list with one entry for each of up to `most` things. Send what changed with sent(). Not marked dynamic, or Three.js would send all of it every picture, changed or not. */
export const listOf = (most, size) => new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, most) * size), size);

/** Have the first `used` entries of a list sent to the graphics card, and no more. */
export function sent(list, used) {
  list.clearUpdateRanges();
  if (!used) return;
  list.addUpdateRange(0, used * list.itemSize);
  list.needsUpdate = true;
}
