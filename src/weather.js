// Snowy weather: an even grey sky in place of the clear one, thick air, and falling flakes. All of it is invented.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cross, float, fract, max, min, mix, normalize, positionGeometry, screenSize, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';
import { SKY_HEIGHT, SKY_WIDTH, rowToElevation } from './sky.js';

export const BRIGHTER = 1.32; // extra exposure, set by eye: a camera opens up for a white scene
export const VIEW = 700; // metres at which snowfall hides nearly everything
export const THICK = 3.9 / VIEW; // the share of light lost per metre (Koschmieder's rule for how far one can see)
const THROUGH = 0.42; // share of the daylight that gets through the cloud
const GREY = 0.55; // how far the cloud evens out the colour of the light
const SUN_LEFT = 0.045; // share of the sun that still comes from one side, so the snow keeps a hint of its shape
const BOX = 26; // metres; flakes fill a box this size round the eye, over and over
const FALL = [1.1, -1.5, -0.75]; // metres per second: south-westerly wind, and down
const SHUTTER = 1 / 70; // seconds; a moving flake is drawn as the streak it leaves in this time

/** The sky under cloud: the same light from every side, a little brighter overhead. */
export function overcast({ sun, pixels, balance }, altitude) {
  // How much light falls on level ground under the clear sky.
  const total = sun.map((s) => s * Math.sin(altitude));
  for (let j = 0; j < SKY_HEIGHT - 1; j++) {
    const [low, high] = [rowToElevation(j / (SKY_HEIGHT - 1)), rowToElevation((j + 1) / (SKY_HEIGHT - 1))];
    const weight = (Math.PI * (Math.sin(high) ** 2 - Math.sin(low) ** 2)) / SKY_WIDTH;
    for (let i = 0; i < SKY_WIDTH; i++) for (let c = 0; c < 3; c++) total[c] += ((pixels[(j * SKY_WIDTH + i) * 4 + c] + pixels[((j + 1) * SKY_WIDTH + i) * 4 + c]) / 2) * weight;
  }
  const even = (total[0] + total[1] + total[2]) / 3;
  const colour = total.map((t) => (THROUGH * (t + (even - t) * GREY)) / Math.PI);
  const out = new Float32Array(pixels.length).fill(1);
  for (let j = 0; j < SKY_HEIGHT; j++) {
    // Averages out to `colour` over the sky, as light on level ground.
    const share = 0.88 + 0.18 * Math.sin(rowToElevation(j / (SKY_HEIGHT - 1)));
    for (let i = 0; i < SKY_WIDTH; i++) for (let c = 0; c < 3; c++) out[(j * SKY_WIDTH + i) * 4 + c] = colour[c] * share;
  }
  return { sun: sun.map((s) => s * SUN_LEFT), pixels: out, balance };
}

export class Snowfall {
  constructor(count) {
    this.count = count;
    this.drift = uniform(new THREE.Vector3()); // how far the flakes have come, wrapped to the box
    this.streak = uniform(new THREE.Vector3()); // how far one moves past the eye while the shutter is open
    this.was = null;
    this.moves = FALL;
    this.low = uniform(0); // 1 for snow blown along the ground in place of falling
    this.thick = uniform(1); // how much of it shows
  }

  build({ around, night, groundHeight, sunlight }) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    let seed = 99;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    g.setAttribute('start', new THREE.InstancedBufferAttribute(Float32Array.from({ length: this.count * 4 }, random), 4));
    g.instanceCount = this.count;
    const start = attribute('start', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    // Each flake keeps its own place in a box that repeats in every direction; the eye sees the copy round it.
    const sway = vec3(start.w.mul(40).add(this.drift.y.mul(0.9)).sin(), 0, start.w.mul(70).add(this.drift.y.mul(0.7)).cos()).mul(0.12);
    const middle = fract(start.xyz.add(this.drift.add(sway).sub(cameraPosition).div(BOX))).sub(0.5).mul(BOX);
    const away = middle.length();
    const size = mix(float(0.008), float(0.019), start.w);
    const least = away.div(screenSize.y).mul(0.8); // never thinner than about a pixel, only fainter
    const wide = max(size, least);
    const along = this.streak.add(vec3(0, 1e-4, 0));
    const way = normalize(along);
    const side = normalize(cross(way, middle));
    // Square to the line of sight, so a flake flying straight at the eye still has a face.
    const up = normalize(cross(middle, side));
    const stretch = min(along.dot(up).abs().mul(0.5), 0.4);
    m.positionNode = cameraPosition.add(middle).add(side.mul(positionGeometry.x).mul(wide)).add(up.mul(positionGeometry.y).mul(wide.add(stretch)));
    const spot = varying(positionGeometry.xy, 'vFlake');
    // Spread over its streak, a flake is fainter; near the eye and at the edge of the box it fades away.
    const strength = varying(size.div(wide).mul(wide.div(wide.add(stretch)).sqrt()).mul(smoothstep(0.5, 1.6, away)).mul(smoothstep(BOX * 0.5, BOX * 0.36, away)).mul(mix(float(1), this.hugs(cameraPosition.add(middle), groundHeight), this.low)).mul(this.thick), 'vFlakeStrength');
    const lamps = varying(night.lampsOn(cameraPosition.add(middle), normalize(middle).negate()), 'vFlakeLamps');
    m.colorNode = Fn(() => vec4(around(vec3(0, 1, 0)).max(0).mul(1.3).add(sunlight.mul(this.low).mul(0.6)).add(lamps).div(Math.PI), smoothstep(1, 0.2, spot.length()).mul(strength)))();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    return this.mesh;
  }

  /** How much of the snow blown along the ground there is at a point: most just over it. */
  hugs(at, groundHeight) {
    const over = at.y.sub(groundHeight(at.xz));
    return smoothstep(-0.05, 0.1, over).mul(over.max(0).mul(-0.9).exp());
  }

  /** From falling flakes to snow blown along the ground, or back. */
  blown(on) {
    this.low.value = on ? 1 : 0;
    this.thick.value = 1;
    this.moves = FALL;
  }

  /** clouds: from clouds.js, for how hard it blows and which way. */
  carry(clouds) {
    this.moves = clouds.carries;
    this.thick.value = Math.min(1, Math.max(0, (clouds.blow - 0.2) / 0.5));
    this.mesh.visible = this.thick.value > 0;
  }

  /** Draw only a share of the flakes, 0 to 1. */
  thin(share) {
    this.mesh.geometry.instanceCount = Math.round(this.count * share);
  }

  /** eye: the camera's place, to work out how fast the flakes seem to move. */
  step(dt, eye) {
    if (!this.mesh.visible) return;
    const { drift, streak } = this;
    const wrapped = (v) => ((v % (BOX * 1000)) + BOX * 1000) % (BOX * 1000);
    drift.value.set(...this.moves.map((v, k) => wrapped(drift.value.getComponent(k) + v * dt)));
    const moved = this.was && dt > 0 ? [eye.x, eye.y, eye.z].map((v, k) => (v - this.was[k]) / dt) : [0, 0, 0];
    const jumped = Math.hypot(...moved) > 60; // the ride was moved, not ridden
    streak.value.set(...this.moves.map((v, k) => (v - (jumped ? 0 : moved[k])) * SHUTTER));
    this.was = [eye.x, eye.y, eye.z];
  }
}
