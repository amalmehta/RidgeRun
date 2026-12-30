// Works out the colour of a clear mountain sky from the physics of light scattering, ahead of time
// (tools/bake_sky.js), once for each time of day on offer.
// Single scattering is marched directly; light that bounces more than once uses Sebastien Hillaire's
// 2020 approximation. Coefficients are the standard Earth values from Bruneton and Neyret (2008).
// Colours are linear RGB; the sun above the atmosphere is 1.
import { fetched } from './fetched.js';

const GROUND = 6360e3;
const TOP = 6460e3;
const RAYLEIGH = [5.802e-6, 13.558e-6, 33.1e-6];
const OZONE = [0.65e-6, 1.881e-6, 0.085e-6];
// A choice: a third of the standard haze, for the dry, clean air of a winter bluebird day.
const HAZE = 3.996e-6 / 3;
const HAZE_ABSORBED = 0.444e-6 / 3;
const HAZE_FORWARD = 0.8;
const GROUND_ALBEDO = 0.45; // rough average of snow, forest and lake
export const RAYLEIGH_HEIGHT = 8000;
export const HAZE_HEIGHT = 1200;
export const EXTINCTION = { rayleigh: RAYLEIGH, haze: HAZE + HAZE_ABSORBED };

export const SKY_WIDTH = 64; // across: angle from the sun, 0 to 180 degrees
export const SKY_HEIGHT = 96; // up: elevation, squeezed so the horizon gets most of the rows

/** Row position 0..1 to elevation in radians, and back. The shader mirrors elevationToRow. */
export const rowToElevation = (v) => (v * v * Math.PI) / 2;
export const elevationToRow = (e) => Math.sqrt(Math.max(0, e) / (Math.PI / 2));

function medium(altitude) {
  const h = Math.max(0, altitude);
  const r = Math.exp(-h / RAYLEIGH_HEIGHT);
  const m = Math.exp(-h / HAZE_HEIGHT);
  const o = Math.max(0, 1 - Math.abs(h - 25000) / 15000);
  return { r, m, extinction: [0, 1, 2].map((c) => RAYLEIGH[c] * r + (HAZE + HAZE_ABSORBED) * m + OZONE[c] * o) };
}

const toEdge = (radius, up, sphere) => {
  const d = radius * radius * (up * up - 1) + sphere * sphere;
  return d < 0 ? -1 : -radius * up + Math.sqrt(d);
};
const hitsGround = (radius, up) => up < 0 && radius * radius * (up * up - 1) + GROUND * GROUND > 0;

/** Fraction of sunlight that survives from space down to `altitude`. */
export function sunlightAt(altitude, sunUp) {
  const radius = GROUND + altitude;
  if (hitsGround(radius, sunUp)) return [0, 0, 0];
  const steps = 32;
  const ds = toEdge(radius, sunUp, TOP) / steps;
  const depth = [0, 0, 0];
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * ds;
    const h = Math.sqrt(radius * radius + t * t + 2 * radius * t * sunUp) - GROUND;
    const { extinction } = medium(h);
    for (let c = 0; c < 3; c++) depth[c] += extinction[c] * ds;
  }
  return depth.map((d) => Math.exp(-d));
}

const lookup = (table, altitude) => {
  const u = Math.min(1, Math.max(0, altitude / (TOP - GROUND))) ** 0.5 * (table.length - 1);
  const i = Math.min(table.length - 2, Math.floor(u));
  return [0, 1, 2].map((c) => table[i][c] + (table[i + 1][c] - table[i][c]) * (u - i));
};
const tableAltitude = (i, n) => (i / (n - 1)) ** 2 * (TOP - GROUND);

/** March one sight line. `bounced` adds light that has already scattered more than once. */
function march(altitude, up, cosSun, sunUp, sun, bounced, steps) {
  const radius = GROUND + altitude;
  const ground = hitsGround(radius, up);
  const end = ground ? -radius * up - Math.sqrt(radius * radius * (up * up - 1) + GROUND * GROUND) : toEdge(radius, up, TOP);
  const light = [0, 0, 0];
  const through = [1, 1, 1];
  const fraction = [0, 0, 0]; // for the multiple-scattering estimate
  const phaseR = (3 / (16 * Math.PI)) * (1 + cosSun * cosSun);
  const g = HAZE_FORWARD;
  const phaseM = (1 - g * g) / (4 * Math.PI * (1 + g * g - 2 * g * cosSun) ** 1.5);
  let last = 0;
  for (let i = 0; i < steps; i++) {
    const next = end * ((i + 1) / steps) ** 2; // short steps near the eye, where the air is thickest
    const ds = next - last;
    const t = last + ds / 2;
    last = next;
    const r = Math.sqrt(radius * radius + t * t + 2 * radius * t * up);
    const h = r - GROUND;
    const { r: dr, m: dm, extinction } = medium(h);
    const s = lookup(sun, h);
    const b = bounced ? lookup(bounced, h) : [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const scatter = RAYLEIGH[c] * dr + HAZE * dm;
      const source = bounced
        ? s[c] * (RAYLEIGH[c] * dr * phaseR + HAZE * dm * phaseM) + scatter * b[c]
        : (scatter * s[c]) / (4 * Math.PI);
      const pass = Math.exp(-extinction[c] * ds);
      const gained = (1 - pass) / Math.max(extinction[c], 1e-12);
      light[c] += through[c] * source * gained;
      fraction[c] += through[c] * scatter * gained;
      through[c] *= pass;
    }
  }
  if (ground) {
    const s = lookup(sun, 0);
    for (let c = 0; c < 3; c++) light[c] += (through[c] * s[c] * Math.max(0, sunUp) * GROUND_ALBEDO) / Math.PI;
  }
  return { light, fraction };
}

/** Bake the sky seen from `altitude` metres with the sun `sunAltitude` radians high. */
export function bakeSky(altitude, sunAltitude) {
  const sunUp = Math.sin(sunAltitude);
  const n = 24;
  const sun = Array.from({ length: n }, (_, i) => sunlightAt(tableAltitude(i, n), sunUp));
  const bounced = Array.from({ length: n }, (_, i) => {
    const h = Math.min(tableAltitude(i, n), TOP - GROUND - 10);
    const total = [0, 0, 0];
    const kept = [0, 0, 0];
    const directions = 32;
    for (let k = 0; k < directions; k++) {
      const up = 1 - (2 * (k + 0.5)) / directions;
      const { light, fraction } = march(h, up, 0, sunUp, sun, null, 20);
      for (let c = 0; c < 3; c++) {
        total[c] += light[c] / directions;
        kept[c] += fraction[c] / directions;
      }
    }
    return total.map((v, c) => v / (1 - kept[c]));
  });
  const pixels = new Float32Array(SKY_WIDTH * SKY_HEIGHT * 4);
  for (let j = 0; j < SKY_HEIGHT; j++) {
    const e = rowToElevation(j / (SKY_HEIGHT - 1));
    for (let i = 0; i < SKY_WIDTH; i++) {
      const away = (i / (SKY_WIDTH - 1)) * Math.PI;
      const cosSun = Math.sin(e) * sunUp + Math.cos(e) * Math.cos(sunAltitude) * Math.cos(away);
      const { light } = march(altitude, Math.sin(e), cosSun, sunUp, sun, bounced, 28);
      pixels.set([...light, 1], (j * SKY_WIDTH + i) * 4);
    }
  }
  return { pixels, sun: sunlightAt(altitude, sunUp) };
}

/** File layout: sun red, green, blue, then red, green, blue for every table entry, as 32-bit floats. */
export const packSky = ({ pixels, sun }) => Float32Array.from([...sun, ...pixels.filter((_, i) => i % 4 !== 3)]);

/** balance: the camera's colour correction from another sky, or none to correct for this one. */
export async function loadSky(url, balance) {
  const response = await fetched(url);
  if (!response.ok) throw new Error('Could not load the sky');
  const v = new Float32Array(await response.arrayBuffer());
  const pixels = new Float32Array(SKY_WIDTH * SKY_HEIGHT * 4).fill(1);
  if (v.length !== 3 + SKY_WIDTH * SKY_HEIGHT * 3) throw new Error('Could not load the sky: wrong size');
  for (let i = 3; i < v.length; i++) pixels[Math.floor((i - 3) / 3) * 4 + (i % 3)] = v[i];
  return whiteBalance({ pixels, sun: [...v.subarray(0, 3)] }, balance);
}

/** What a camera does in daylight: scale the colours so a white thing in direct sun looks white. */
function whiteBalance({ pixels, sun }, gain = sun.map((c) => sun[1] / c)) {
  return { balance: gain, pixels: pixels.map((v, i) => (i % 4 < 3 ? v * gain[i % 4] : v)), sun: sun.map((c, i) => c * gain[i]) };
}

/** Sky colour from the baked table; `away` is the angle from the sun's bearing. */
export function skyAt(sky, elevation, away) {
  const u = (Math.min(Math.PI, Math.abs(away)) / Math.PI) * (SKY_WIDTH - 1);
  const v = elevationToRow(elevation) * (SKY_HEIGHT - 1);
  const i = Math.min(SKY_WIDTH - 2, Math.floor(u));
  const j = Math.min(SKY_HEIGHT - 2, Math.floor(v));
  return [0, 1, 2].map((c) => {
    const at = (a, b) => sky.pixels[((j + b) * SKY_WIDTH + i + a) * 4 + c];
    const x = u - i;
    const y = v - j;
    return (at(0, 0) * (1 - x) + at(1, 0) * x) * (1 - y) + (at(0, 1) * (1 - x) + at(1, 1) * x) * y;
  });
}

/**
 * Soft light arriving from everywhere but the sun, as nine colours per direction pattern
 * (Ramamoorthi and Hanrahan, 2001), so a slope facing the blue sky looks bluer than one facing snow.
 * Axes: x east, y up, z south. `bearing` is the sun's, clockwise from north.
 */
export function softLight(sky, sunAltitude, bearing, snow) {
  const flat = [0, 0, 0];
  const samples = [];
  const N = 24;
  for (let a = 0; a < N; a++)
    for (let b = 0; b < N * 2; b++) {
      const y = 1 - (2 * (a + 0.5)) / N;
      const angle = (Math.PI * (b + 0.5)) / N;
      const r = Math.sqrt(1 - y * y);
      samples.push([r * Math.sin(angle), y, -r * Math.cos(angle), angle]);
    }
  const weight = (4 * Math.PI) / samples.length;
  const colours = samples.map(([, y, , angle]) => {
    if (y <= 0) return null;
    const c = skyAt(sky, Math.asin(y), Math.acos(Math.cos(angle - bearing)));
    for (let k = 0; k < 3; k++) flat[k] += c[k] * y * weight;
    return c;
  });
  const bounce = flat.map((f, k) => (snow[k] * (f + sky.sun[k] * Math.sin(sunAltitude))) / Math.PI);
  const pattern = ([x, y, z]) => [
    0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y,
    1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y),
  ];
  const band = [Math.PI, ...Array(3).fill((2 * Math.PI) / 3), ...Array(5).fill(Math.PI / 4)];
  const out = Array.from({ length: 9 }, () => [0, 0, 0]);
  samples.forEach((s, i) => {
    const c = colours[i] ?? bounce;
    pattern(s).forEach((p, m) => {
      for (let k = 0; k < 3; k++) out[m][k] += c[k] * p * weight * band[m];
    });
  });
  return { coefficients: out, pattern, flat };
}
