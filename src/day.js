// A day that passes: where the sun stands from morning until after dark, and what the light is like at any minute between. The sun moves
// as it did on 10 February 2027 and the skies are baked for its height. Shadows of hills are known for a few times only and blend between those.
import { SKY_HEIGHT, SKY_WIDTH } from './sky.js';

export const STARTS = 8.5 * 60; // minutes after midnight, Pacific Standard Time
export const ENDS = 18.25 * 60;
const LASTS = 12 * 60; // seconds of riding from one to the other
export const PACE = (ENDS - STARTS) / LASTS; // minutes that pass each second
/** How high the sun stands, in degrees, in each of the skies in day.sky.bin. */
export const HEIGHTS = [-6, -4.5, -3, -1.5, 0, 2, 4, 7, 11, 16, 23, 30, 37];
const HIDDEN = 2.5; // degrees: below this the mountains across the lake hide the sun
const GONE = -1.8; // from here on the moon casts the shadows. No sunlight reaches the ridge any more.
const DARK = -6;
const [LAMPS_ON, LAMPS_FULL] = [3, -1.5];
const rad = Math.PI / 180;
const share = (from, to, v) => Math.min(1, Math.max(0, (v - from) / (to - from)));
const mixed = (a, b, t) => a + (b - a) * t;

/** NOAA's solar position formulas, as in tools/build_terrain.py. when: a Date. Radians; azimuth clockwise from true north. */
export function sunPosition(when, lon, lat) {
  const day = (when - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const t = day / 36525;
  const M = (357.52911 + 35999.05029 * t) * rad;
  const long = (280.46646 + 36000.76983 * t + (1.914602 - 0.004817 * t) * Math.sin(M) + 0.019993 * Math.sin(2 * M)) * rad;
  const tilt = (23.439291 - 0.0130042 * t) * rad;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(long));
  const hour = (280.46061837 + 360.98564736629 * day + lon) * rad - Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long));
  const phi = lat * rad;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hour));
  const azimuth = Math.atan2(-Math.sin(hour), Math.tan(declination) * Math.cos(phi) - Math.sin(phi) * Math.cos(hour));
  return { altitude, azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI) };
}

/** day.sky.bin, unzipped, to a sky per height: 32-bit floats, for each the sun's red, green and blue and then the table's. */
export function unpackSkies(bytes, balance) {
  const each = 3 + SKY_WIDTH * SKY_HEIGHT * 3;
  if (bytes.length !== HEIGHTS.length * each * 4) throw new Error('Sky file is the wrong size');
  const all = new Float32Array(bytes.buffer, bytes.byteOffset, HEIGHTS.length * each);
  return HEIGHTS.map((degrees, k) => {
    const v = all.subarray(k * each, (k + 1) * each);
    const pixels = new Float32Array(SKY_WIDTH * SKY_HEIGHT * 4).fill(1);
    for (let i = 3; i < each; i++) pixels[Math.floor((i - 3) / 3) * 4 + (i % 3)] = v[i] * balance[i % 3];
    return { altitude: degrees * rad, balance, sun: [0, 1, 2].map((c) => v[c] * balance[c]), pixels };
  });
}

export class Day {
  /** meta: terrain.json. skies: from unpackSkies(). planes: how much of the sun each spot sees, per tier, at each time known. moon: the light of a full night, from scene.js. */
  constructor({ meta, skies, planes: { morning, midday, sunset }, moon, bright }) {
    this.skies = skies;
    this.moon = moon;
    this.midnight = Date.parse(meta.sun.time.slice(0, 10)) + 8 * 36e5;
    const { lon, lat } = meta.origin;
    this.place = [lon, lat];
    // The map's north is a little off true north.
    this.off = sunPosition(new Date(meta.sun.time), lon, lat).azimuth - meta.sun.azimuth;
    const low = (degrees) => { // the minute of the afternoon at which the sun is down to that height
      let [a, b] = [13 * 60, 20 * 60];
      while (b - a > 0.01) if (this.sunAt((a + b) / 2).altitude > degrees * rad) a = (a + b) / 2; else b = (a + b) / 2;
      return a;
    };
    const at = ({ time }) => (Date.parse(time) - this.midnight) / 6e4;
    // By the morning's, as midday's finest may still be on its way.
    const none = morning.map((p) => new Uint8Array(p.length));
    const { times, sun } = meta;
    this.keys = [
      { minute: at(times.morning), planes: morning, sun: times.morning, brighter: bright },
      { minute: at(sun), planes: midday, sun, brighter: 1 },
      { minute: at(times.sunset), planes: sunset, sun: times.sunset, brighter: 1 },
      { minute: low(HIDDEN), planes: none, brighter: 1 },
      { minute: low(GONE), planes: none, brighter: 1 },
      { minute: low(DARK), planes: midday, sun, brighter: moon.brighter },
    ];
    this.moonrise = this.keys[4].minute;
  }

  sunAt(minute) {
    const { altitude, azimuth } = sunPosition(new Date(this.midnight + minute * 6e4), ...this.place);
    return { altitude, azimuth: azimuth - (this.off ?? 0) };
  }

  /**
   * What the light is like at a minute of the day. sun: where the sun is. byMoon: whether the moon casts the shadows. moon: how much of its light
   * there is. skies: two to mix, `part` of the second. keys: two to mix the hills' shadows from, `turning` of the second. lit: how far the lamps are
   * on. dark: how well stars show.
   */
  light(minute) {
    const { keys, skies } = this;
    const sun = this.sunAt(minute);
    const degrees = sun.altitude / rad;
    let k = 0;
    while (k < keys.length - 2 && minute >= keys[k + 1].minute) k++;
    const turning = share(keys[k].minute, keys[k + 1].minute, minute);
    let s = 0;
    while (s < skies.length - 2 && degrees >= HEIGHTS[s + 1]) s++;
    return {
      sun, byMoon: minute >= this.moonrise, moon: share(GONE, DARK, degrees), skies: [skies[s], skies[s + 1]], part: share(HEIGHTS[s], HEIGHTS[s + 1], degrees),
      left: share(DARK - 1.5, DARK, degrees), keys: [keys[k], keys[k + 1]], turning, brighter: mixed(keys[k].brighter, keys[k + 1].brighter, turning),
      lit: share(LAMPS_ON, LAMPS_FULL, degrees), dark: share(-2.5, DARK, degrees),
    };
  }
}

/** Minutes after midnight as a clock shows them. */
export const clockTime = (minute) => `${Math.floor(minute / 60)}:${String(Math.floor(minute % 60)).padStart(2, '0')}`;
