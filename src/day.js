// A day that passes: where the sun stands from morning until after dark, and what the light is like at any minute between. The sun moves
// as it did on 10 February 2027 and the skies are baked for its height. The hills' shadows follow from horizon.js, toward a few dozen bearings.
import { SKY_HEIGHT, SKY_WIDTH } from './sky.js';

export const STARTS = 8.5 * 60; // minutes after midnight, Pacific Standard Time
export const ENDS = 18.25 * 60;
const LASTS = 12 * 60; // seconds of riding from one to the other
export const PACE = (ENDS - STARTS) / LASTS; // minutes that pass each second
/** How high the sun stands, in degrees, in each of the skies in day.sky.bin. */
export const HEIGHTS = [-6, -4.5, -3, -1.5, 0, 2, 4, 7, 11, 16, 23, 30, 37];
const HIDDEN = 2.5; // degrees: below this the mountains across the lake hide the sun from the run
const APART = 20; // minutes between the bearings at which the horizon is worked out; the sun goes round by 3 to 6 degrees meanwhile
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
  /** meta: terrain.json. skies: from unpackSkies(). moon: the light of a full night, from scene.js. bright: extra exposure in the morning. */
  constructor({ meta, skies, moon, bright }) {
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
    const { times, sun } = meta;
    this.exposures = [[at(times.morning), bright], [at(sun), 1], [low(HIDDEN), 1], [low(GONE), 1], [low(DARK), moon.brighter]];
    this.moonrise = low(GONE);
    const sunny = this.moonrise - STARTS;
    const gaps = Math.ceil(sunny / APART);
    /** When the horizon is needed toward where the sun is then. Last, the moon, which stays where it is. */
    this.keys = Array.from({ length: gaps + 1 }, (_, k) => STARTS + (sunny * k) / gaps).map((minute) => ({ minute, azimuth: this.sunAt(minute).azimuth }));
    this.moonKey = { minute: this.moonrise, azimuth: moon.sun.azimuth };
  }

  sunAt(minute) {
    const { altitude, azimuth } = sunPosition(new Date(this.midnight + minute * 6e4), ...this.place);
    return { altitude, azimuth: azimuth - (this.off ?? 0) };
  }

  /**
   * What the light is like at a minute of the day. sun: where the sun is. byMoon: whether the moon casts the shadows. moon: how much of its light
   * there is. skies: two to mix, `part` of the second. keys: two to mix the horizon
   * from, `turning` of the second. next: the one to have ready. height: how high the sun or moon that casts shadows is. lit: how far the lamps are
   * on. dark: how well stars show.
   */
  light(minute) {
    const { keys, skies, exposures, moonKey } = this;
    const sun = this.sunAt(minute);
    const degrees = sun.altitude / rad;
    let k = 0;
    while (k < keys.length - 2 && minute >= keys[k + 1].minute) k++;
    const byMoon = minute >= this.moonrise;
    let e = 0;
    while (e < exposures.length - 2 && minute >= exposures[e + 1][0]) e++;
    const [[from, one], [to, other]] = [exposures[e], exposures[e + 1]];
    let s = 0;
    while (s < skies.length - 2 && degrees >= HEIGHTS[s + 1]) s++;
    return {
      sun, byMoon, height: byMoon ? this.moon.sun.altitude : sun.altitude, moon: share(GONE, DARK, degrees), skies: [skies[s], skies[s + 1]], part: share(HEIGHTS[s], HEIGHTS[s + 1], degrees),
      left: share(DARK - 1.5, DARK, degrees), keys: byMoon ? [moonKey, moonKey] : [keys[k], keys[k + 1]], turning: byMoon ? 0 : share(keys[k].minute, keys[k + 1].minute, minute),
      next: byMoon ? null : keys[k + 2] ?? moonKey, brighter: mixed(one, other, share(from, to, minute)),
      lit: share(LAMPS_ON, LAMPS_FULL, degrees), dark: share(-2.5, DARK, degrees),
    };
  }
}

/** Minutes after midnight as a clock shows them. */
export const clockTime = (minute) => `${Math.floor(minute / 60)}:${String(Math.floor(minute % 60)).padStart(2, '0')}`;
