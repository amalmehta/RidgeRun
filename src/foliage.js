// What a tree is made of: a picture of one spray of needles, and the shape of a whole tree built out of such sprays.
// All of it is invented; each tree's real height, width and place come from the lidar.
import * as THREE from 'three/webgpu';

const [ACROSS, ALONG] = [256, 512]; // pixels of the spray's picture
const FLAT = 0.22; // a tree's radius against its height, as most are; for angles only
const [W, H] = [128, 256]; // and the units it is drawn in
export const SEGMENTS = 2; // pieces along one spray
const SHORT = 0.2; // of the crown's radius: a limb shorter than this is a single spray
// base: share of the height that is bare trunk. width: crown radius from its foot (0) to the top (1). branches: how
// many. ragged: how much they differ in length. broad: a branch's width against its length. lift: how far a branch
// climbs along its length, at the crown's foot and at its top. droop: how far its tip then hangs. bare: share of a branch without needles. twigs: sprays to the sides of each limb.
export const KINDS = [
  { base: 0.05, width: (f) => (1 - f) ** 0.8, branches: 210, ragged: 0.3, broad: 0.62, lift: [-0.35, 0.35], droop: 0.4, bare: 0.1, twigs: 3 }, // fir: an even cone
  { base: 0.2, width: (f) => Math.sqrt(1 - f * f) * Math.min(1, 0.5 + f * 1.7), branches: 170, ragged: 0.55, broad: 0.72, lift: [-0.2, 0.6], droop: 0.25, bare: 0.32, twigs: 4 }, // pine: a high, round, open crown
  { base: 0.02, width: (f) => (1 - f) ** 0.55 * (1 - 0.22 * f), branches: 230, ragged: 0.36, broad: 0.8, lift: [-0.6, 0.1], droop: 0.5, bare: 0.05, twigs: 3 }, // spire: a column with a pointed top
  { dead: true }, // bare trunk and broken branches
];

const numbers = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Blur the red of a picture that size a little, in place. A canvas's own blur doesn't work in Safari. */
function soften(data) {
  const reach = 4;
  const share = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / 8)); // 2 pixels wide
  const all = share.reduce((a, b) => a + b);
  const was = new Float32Array(ACROSS * ALONG);
  for (const [step, long, lines, next] of [[1, ACROSS, ALONG, ACROSS], [ACROSS, ALONG, ACROSS, 1]]) {
    for (let k = 0; k < was.length; k++) was[k] = data[k * 4];
    for (let n = 0; n < lines; n++)
      for (let i = 0; i < long; i++) {
        let sum = 0;
        for (let o = Math.max(-reach, -i); o <= Math.min(reach, long - 1 - i); o++) sum += was[n * next + (i + o) * step] * share[o + reach];
        data[(n * next + i * step) * 4] = sum / all;
      }
  }
}

/** One spray of needles from above, stem at the bottom. Red: how light the needles are. Green: how readily snow lies there. All times alpha, so that smaller copies come out right. */
export function sprayTexture() {
  const random = numbers(29);
  const layer = () => {
    const c = new OffscreenCanvas(ACROSS, ALONG).getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#000';
    c.fillRect(0, 0, ACROSS, ALONG);
    c.lineCap = 'round';
    c.scale(ACROSS / W, ALONG / H);
    return c;
  };
  const [cover, light, snow] = [layer(), layer(), layer()];
  const line = (c, [x, y], [u, v], wide, grey) => {
    c.strokeStyle = `rgb(${grey},${grey},${grey})`;
    c.lineWidth = wide;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.stroke();
  };
  const middle = W / 2;
  /** A twig with needles down both sides. */
  const twig = (from, angle, long, shade) => {
    const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
    const at = (t) => [from[0] + dx * long * t, from[1] + dy * long * t];
    line(cover, from, at(1), 2.4, 255);
    line(light, from, at(1), 3, shade * 0.6);
    for (let s = 0; s < long; s += 1.35)
      for (const side of [-1, 1]) {
        const a = angle + side * (0.75 + random() * 0.35);
        const n = (5.5 + random() * 3.5) * (1 - 0.45 * (s / long));
        const root = at(s / long);
        const tip = [root[0] + Math.sin(a) * n, root[1] - Math.cos(a) * n];
        line(cover, root, tip, 1, 255);
        line(light, root, tip, 2, shade * (0.75 + random() * 0.5));
      }
    const luck = random();
    // Snow heaps along the twig, in lumps.
    for (let s = 0; s < long * 0.92; s += 2) {
      const [x, y] = at(s / long);
      const heap = 70 + 120 * luck + random() * 65;
      snow.fillStyle = `rgb(${heap},${heap},${heap})`;
      snow.beginPath();
      snow.arc(x + random() * 1.6 - 0.8, y, (3.1 + random() * 1.5 + 1.2 * Math.sin(s * 0.5 + luck * 9)) * (1 - 0.3 * (s / long)), 0, 7);
      snow.fill();
    }
  };
  for (let y = H - 22, k = 0; y > 26; y -= 13, k++) {
    const up = (H - y) / H; // 0 at the trunk
    const long = (middle - 9) * Math.min(1, 0.45 + up * 2.2) * Math.min(1, (1 - up) * 1.55 + 0.12);
    for (const side of [-1, 1]) twig([middle, y + (side * 3)], side * (0.95 - up * 0.3 + (random() - 0.5) * 0.24), long * (0.82 + random() * 0.25), 120 + random() * 70 + up * 40);
  }
  twig([middle, H - 2], 0, H - 14, 150);
  const [a, l, s] = [cover, light, snow].map((c) => c.getImageData(0, 0, ACROSS, ALONG).data);
  soften(s);
  const data = new Uint8Array(ACROSS * ALONG * 4);
  for (let y = 0; y < ALONG; y++)
    for (let x = 0; x < ACROSS; x++) {
      const [from, to] = [(y * ACROSS + x) * 4, ((ALONG - 1 - y) * ACROSS + x) * 4];
      const there = a[from] / 255;
      data.set([l[from] * there, s[from] * there, 0, a[from]], to);
    }
  const t = new THREE.DataTexture(data, ACROSS, ALONG, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * One tree, 1 unit tall and 1 unit in radius. pieces: how many each spray bends in; 0 for flat ones, seen from further off. fewer: sprays left out of each limb. Besides position and normal, each corner has `topside`: which way the
 * branch's own upper side looks; `part`: where on the spray's
 * picture it is (across, along), a number of the branch's own, and 1 for bark; and `deep`: how open to the sky it is.
 */
export function treeShape(kind, pieces = SEGMENTS, fewer = 0, seed = 11) {
  const twigs = kind.twigs - fewer;
  const sides = pieces ? [-1, 0, 1] : [-1, 1];
  const random = numbers(seed);
  const [position, normal, flat, part, deep, index] = [[], [], [], [], [], []];
  const add = (p, n, of, open, top = n) => {
    position.push(...p);
    normal.push(...n);
    flat.push(...top);
    part.push(...of);
    deep.push(open);
    return deep.length - 1;
  };
  /** A spray of needles from a spot, pointing along angle a. opens: how open to the sky it is at its root and at its tip. turned: how far it is rolled to one side. */
  const spray = ([x, y, z], a, long, wide, lift, droop, opens, turned = 0) => {
    const [ox, oz] = [Math.sin(a), Math.cos(a)];
    const own = random();
    const rows = [];
    const bends = Math.max(1, pieces);
    for (let j = 0; j <= bends; j++) {
      const t = j / bends;
      const out = long * t * (1 - 0.12 * t * Math.abs(lift));
      const high = y + FLAT * long * (lift * t - droop * t * t);
      const half = (long * wide) / 2;
      const fold = FLAT * half * 0.55; // both sides hang a little from the stem
      const climb = FLAT * (lift - 2 * droop * t);
      const row = [];
      for (const side of sides) {
        const [px, pz] = [x + ox * out + oz * side * half, z + oz * out - ox * side * half];
        // Half the spray's own upward look, half the crown's outward one, so the whole tree is shaded as one soft body.
        const off = Math.hypot(px, pz) || 1;
        const n = new THREE.Vector3((px / off) * 0.62 + oz * side * 0.3, 0.62 - 0.3 * lift * 0.5, (pz / off) * 0.62 - ox * side * 0.3).normalize();
        const top = [-ox * climb + oz * (side * 0.12 - turned), FLAT * 2, -oz * climb - ox * (side * 0.12 - turned)];
        row.push(add([px, high - Math.abs(side) * fold + side * half * turned * FLAT, pz], n.toArray(), [(side + 1) / 2, t, own, 0], opens[0] + (opens[1] - opens[0]) * t, top));
      }
      rows.push(row);
    }
    for (let j = 0; j < bends; j++)
      for (let k = 0; k < sides.length - 1; k++) {
        const [p, q, r, s] = [rows[j][k], rows[j][k + 1], rows[j + 1][k], rows[j + 1][k + 1]];
        index.push(p, q, r, q, s, r);
      }
  };
  /** A limb from the trunk at height y, pointing along angle a: a bare stem that carries sprays to both sides and one at its end. */
  const branch = (y, a, long, wide, lift, droop, open) => {
    const shade = (t) => open * (0.35 + 0.65 * t);
    if (long < SHORT) return spray([0, y, 0], a, long, wide, lift, droop, [shade(0), shade(1)]);
    const [ox, oz] = [Math.sin(a), Math.cos(a)];
    const at = (t) => [ox * long * t, y + FLAT * long * (lift * t - droop * t * t), oz * long * t];
    if (pieces || kind.twigs > 3) { // in a thick crown nobody sees it from far off
      const n = [ox * 0.5, 0.8, oz * 0.5];
      const thick = 0.011 + 0.012 * long;
      const stem = [0, 0.5, 0.9].map((t) => {
        const [x, h, z] = at(t);
        const half = thick * (1 - t * 0.85);
        return [[oz * half, 0, -ox * half], [-oz * half, 0, ox * half], [0, half * FLAT * 2, 0]].map(([dx, dy, dz]) => add([x + dx, h + dy - 0.002, z + dz], n, [0, 0, 0, 1], shade(t) * 0.7));
      });
      for (let j = 1; j < stem.length; j++) for (const [p, q] of [[0, 2], [2, 1]]) index.push(stem[j - 1][p], stem[j - 1][q], stem[j][p], stem[j - 1][q], stem[j][q], stem[j][p]);
    }
    const first = Math.max(0.12, kind.bare);
    let way = random() < 0.5 ? 1 : -1;
    for (let k = 0; k < twigs; k++, way = -way) {
      const t = first + (0.86 - first) * ((k + random() * 0.5) / twigs);
      const size = long * (0.66 - 0.34 * t) * (0.8 + random() * 0.4);
      spray(at(t), a + way * (1 - 0.4 * t + random() * 0.25), size, wide, lift - 2 * droop * t + (random() - 0.5) * 0.5, droop * 0.9, [shade(t), shade(Math.min(1, t + 0.4))], (random() - 0.5) * 0.7);
    }
    spray(at(0.6), a, long * 0.44, wide * 1.05, lift - 1.2 * droop, droop, [shade(0.6), shade(1)]);
  };
  if (kind.dead) {
    const branches = 44;
    for (let k = 0; k < branches; k++) {
      const a = k * 2.4 + random();
      const up = 0.2 + (0.75 * k) / branches;
      const long = (1 - up * 0.75) * (0.35 + random() * 0.55);
      const [x, z] = [Math.sin(a), Math.cos(a)];
      const n = [x * 0.4, 0.9, z * 0.4];
      const at = (out, side, rise) => add([x * out + z * side, up + rise, z * out - x * side], n, [0, 0, 0, 1], 0.9);
      index.push(at(0, -0.045, 0), at(0, 0.045, 0), at(long, 0, random() * 0.08 - 0.03));
      index.push(at(0, 0, -0.006), at(0, 0, 0.008), at(long, 0, 0.02));
    }
  } else {
    const crown = 1 - kind.base;
    for (let k = 0; k < kind.branches; k++) {
      // More of them lower down, where the crown is wider.
      const f = 1 - (1 - (k + random() * 0.8) / kind.branches) ** 0.8;
      const long = Math.max(0.1, kind.width(f)) * (1 - random() * kind.ragged);
      const lift = kind.lift[0] + (kind.lift[1] - kind.lift[0]) * f + (random() - 0.5) * 0.25;
      branch(kind.base + crown * f * 0.97, k * 2.39996 + random() * 0.5, long, kind.broad * (0.85 + random() * 0.3), lift, kind.droop, 0.55 + 0.45 * f);
    }
    // The leader: a few sprays standing up round the tip.
    for (let k = 0; k < 9; k++) branch(0.9 + k * 0.009, k * 2.4, 0.1 - k * 0.006, 0.7, 1 + k * 0.22, 0.3, 1);
  }
  const round = kind.dead ? 6 : 7;
  for (let k = 0; k < round; k++) {
    const a = (2 * Math.PI * k) / round;
    const n = [Math.sin(a), 0, Math.cos(a)];
    const foot = add([n[0] * 0.085, -0.06, n[2] * 0.085], n, [0, 0, 0, 1], 0.6); // starts below the snow, for steep ground
    add(kind.dead ? [n[0] * 0.012, 1, n[2] * 0.012] : [n[0] * 0.006, 0.985, n[2] * 0.006], n, [0, 0, 0, 1], kind.dead ? 1 : 0.35);
    const next = foot - 2 * k + 2 * ((k + 1) % round);
    index.push(foot, next, foot + 1, next, next + 1, foot + 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('topside', new THREE.Float32BufferAttribute(flat, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  g.setAttribute('deep', new THREE.Float32BufferAttribute(deep, 1));
  g.setIndex(index);
  return g;
}
