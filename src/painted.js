// Small solid things made on the fly: boxes and round bars joined into one shape, and the paint they share.
import * as THREE from 'three/webgpu';
import { Fn, cameraPosition, dot, float, max, mix, normalize, smoothstep, varying, vec3 } from 'three/tsl';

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

  ball(middle, radius, colour, squash = [1, 1, 1]) {
    return this.add(new THREE.SphereGeometry(radius, 8, 6).toNonIndexed().scale(...squash).translate(...middle), colour);
  }

  add(g, colour) {
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let i = 0; i < p.count; i++) this.corner([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], colour);
    return this;
  }

  geometry(Kind = THREE.InstancedBufferGeometry) {
    const g = new Kind();
    for (const [name, size] of [['position', 3], ['normal', 3], ['paint', 4]]) g.setAttribute(name, new THREE.Float32BufferAttribute(this[name], size));
    return g;
  }
}

/**
 * A material lit like the rest of the scene, with the trees' shadows on it. place: where each corner is in scene
 * metres; facing: which way it looks; colour: worked out per pixel. clear: for things that cast into the shadow map
 * themselves, how many metres in front of a wall to read it, so the wall isn't in its own shade. settles: how
 * white falling snow can turn its upper sides, 0 to 1. glow, optional: light it gives off itself. light: the scene's shared shading pieces.
 */
export function painted(name, { place, facing, colour, clear = 0, settles = 1, glow = null }, { toSun, sunlight, around, throughAir, lightAt, groundHeight, shade, curve, snow, settled }) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const away = place.xz.sub(cameraPosition.xz);
  m.positionNode = vec3(place.x, place.y.sub(dot(away, away).mul(curve)), place.z);
  const point = varying(m.positionNode, `v${name}`);
  const front = place.xz.add(facing.xz.mul(clear));
  const spot = varying(front, `v${name}Place`);
  const way = varying(facing, `v${name}Facing`);
  const flatLight = varying(lightAt(place.xz), `v${name}Light`);
  const above = varying(place.y.sub(groundHeight(front)), `v${name}Above`);
  m.colorNode = Fn(() => {
    const n = normalize(way);
    const reach = shade.shadeHeight(shade.shadeUv(spot));
    const sun = smoothstep(0.4, 1.6, reach.sub(above)).mul(0.94).oneMinus();
    const covered = settles ? mix(colour, vec3(...snow), smoothstep(0.45, 0.85, n.y).mul(settled).mul(settles)) : colour;
    const lit = covered.mul(sunlight.mul(max(dot(n, toSun), 0)).mul(flatLight.x).mul(sun).add(max(around(n), float(0)).mul(flatLight.y))).div(Math.PI);
    return throughAir(glow ? lit.add(glow) : lit, point);
  })();
  return m;
}
